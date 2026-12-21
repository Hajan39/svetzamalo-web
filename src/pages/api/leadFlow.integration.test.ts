import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, downgradeToPreGuardSchema, type TestDb } from "@/test/pg";

/**
 * The lead form end to end, through the real route handlers and a real
 * Postgres. Only the outside world is replaced: the mail provider and
 * Cloudflare.
 */
const state = vi.hoisted(() => ({
	current: null as unknown,
	mails: [] as { kind: string; to: string; token?: string }[],
	sequence: [] as string[],
	turnstile: { enabled: false, verdict: "ok" as "ok" | "failed" | "unavailable" },
	mailOk: true,
}));

vi.mock("@/lib/db", () => ({
	isDbConfigured: () => true,
	db: () => (state.current as TestDb).sql,
	recordDownload: async () => {},
}));

vi.mock("@/lib/mail", () => ({
	SAMPLE_CHAPTER_URL: "https://svetzamalo.cz/downloads/ukazka.pdf",
	isMailConfigured: () => true,
	sendFreeEbookEmail: async (to: string, token?: string) => {
		if (!state.mailOk) return false;
		state.mails.push({ kind: "ebook", to, token });
		return true;
	},
	sendSampleChapterEmail: async (to: string, token?: string) => {
		state.mails.push({ kind: "sample", to, token });
		return true;
	},
	sendSequenceEmail: async (to: string) => {
		state.sequence.push(to);
		return true;
	},
}));

vi.mock("@/lib/turnstile", () => ({
	isTurnstileEnabled: () => state.turnstile.enabled,
	verifyTurnstile: async () => state.turnstile.verdict,
}));

vi.stubEnv("CRON_SECRET", "cron-secret");

const { POST: postLead } = await import("./leads");
const { GET: download } = await import("./ebook/free");
const { GET: runSequence } = await import("./cron/lead-sequence");
const { resetSchemaGuard } = await import("@/lib/schemaGuard");

let test: TestDb;
let ipCounter = 0;

/** A fresh address per call unless one is given, so the limits do not interfere. */
function submit(body: Record<string, unknown>, ip?: string) {
	const request = new Request("https://svetzamalo.cz/api/leads", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			origin: "https://svetzamalo.cz",
			"x-forwarded-for": ip ?? `198.51.100.${++ipCounter}`,
		},
		body: JSON.stringify(body),
	});
	return postLead({ request, redirect: () => new Response(null, { status: 303 }) } as never);
}

function openDownload(token: string | undefined, userAgent = "Mozilla/5.0 Firefox/130") {
	const url = new URL(`https://svetzamalo.cz/api/ebook/free${token ? `?l=${token}` : ""}`);
	const request = new Request(url, { headers: { "user-agent": userAgent } });
	return download({
		request,
		url,
		redirect: (location: string, status: number) =>
			new Response(null, { status, headers: { location } }),
	} as never);
}

function cron() {
	return runSequence({
		request: new Request("https://svetzamalo.cz/api/cron/lead-sequence", {
			headers: { authorization: "Bearer cron-secret" },
		}),
	} as never);
}

async function makeDue() {
	await test.pg.exec("UPDATE shop_leads SET next_send_at = now() - interval '1 minute'");
}

beforeEach(async () => {
	test = await createTestDb();
	state.current = test;
	state.mails = [];
	state.sequence = [];
	state.turnstile = { enabled: false, verdict: "ok" };
	state.mailOk = true;
	resetSchemaGuard();
});

describe("lead form", () => {
	it("stores the lead and mails the ebook with a link that identifies it", async () => {
		const response = await submit({ email: "ctenar@example.com", leadType: "ebook" });

		expect(response.status).toBe(200);
		expect(state.mails).toHaveLength(1);
		expect(state.mails[0]).toMatchObject({ kind: "ebook", to: "ctenar@example.com" });
		expect(state.mails[0].token).toBeTruthy();
	});

	it("mails one address once however many times it is submitted", async () => {
		for (let i = 0; i < 12; i++) {
			await submit({ email: "bot@example.com", leadType: "ebook" });
		}
		expect(state.mails).toHaveLength(1);
	});

	it("cuts off one client address that keeps submitting different e-mails", async () => {
		const statuses = [];
		for (let i = 0; i < 9; i++) {
			const response = await submit(
				{ email: `obet${i}@example.com`, leadType: "ebook" },
				"203.0.113.50",
			);
			statuses.push(response.status);
		}
		// Five get through, then the durable limit holds for the rest.
		expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
		expect(statuses.slice(5)).toEqual([429, 429, 429, 429]);
		expect(state.mails).toHaveLength(5);
	});

	it("still answers a tripped honeypot with a fake success and stores nothing", async () => {
		const response = await submit({ email: "bot@example.com", website: "spam" });
		expect(response.status).toBe(200);
		expect(state.mails).toHaveLength(0);
		expect((await test.pg.query("SELECT 1 FROM shop_leads")).rows).toHaveLength(0);
	});

	it("tells the reader when the mail did not go out, and lets them try again at once", async () => {
		state.mailOk = false;
		const failed = await submit({ email: "ctenar@example.com", leadType: "ebook" });
		expect(failed.status).toBe(502);

		// The failed attempt must not have cost the address a send or a cooldown.
		state.mailOk = true;
		const retried = await submit({ email: "ctenar@example.com", leadType: "ebook" });
		expect(retried.status).toBe(200);
		expect(state.mails).toHaveLength(1);
		const rows = await test.pg.query("SELECT send_count FROM shop_leads");
		expect(rows.rows).toEqual([{ send_count: 1 }]);
	});

	it("rejects an invalid address", async () => {
		expect((await submit({ email: "not-an-address" })).status).toBe(400);
	});

	it("works on a database that has not been migrated yet", async () => {
		await downgradeToPreGuardSchema(test.pg);
		const response = await submit({ email: "ctenar@example.com", leadType: "ebook" });
		expect(response.status).toBe(200);
		expect(state.mails).toHaveLength(1);
	});
});

describe("Turnstile on the lead form", () => {
	beforeEach(() => {
		state.turnstile.enabled = true;
	});

	it("lets a verified submission through", async () => {
		const response = await submit({ email: "ctenar@example.com", turnstileToken: "t" });
		expect(response.status).toBe(200);
		expect(state.mails).toHaveLength(1);
	});

	it("refuses a failed check and neither stores nor mails", async () => {
		state.turnstile.verdict = "failed";
		const response = await submit({ email: "bot@example.com", turnstileToken: "bad" });

		expect(response.status).toBe(403);
		expect(state.mails).toHaveLength(0);
		expect((await test.pg.query("SELECT 1 FROM shop_leads")).rows).toHaveLength(0);
	});

	it("refuses when Cloudflare cannot be reached", async () => {
		state.turnstile.verdict = "unavailable";
		const response = await submit({ email: "ctenar@example.com", turnstileToken: "t" });
		expect(response.status).toBe(503);
		expect(state.mails).toHaveLength(0);
	});
});

describe("download link and the follow-up sequence", () => {
	it("sends no follow-up to a lead that never opened the download", async () => {
		await submit({ email: "obet@example.com", leadType: "ebook" });
		await makeDue();

		const result = await (await cron()).json();

		expect(result.sent).toBe(0);
		expect(state.sequence).toEqual([]);
	});

	it("confirms the lead when the link is opened, and then the sequence runs", async () => {
		await submit({ email: "ctenar@example.com", leadType: "ebook" });
		const response = await openDownload(state.mails[0].token);
		expect(response.status).toBe(302);
		expect(response.headers.get("location")).toContain("10-nejdrazsich-cestovatelskych-chyb.pdf");

		await makeDue();
		await cron();

		expect(state.sequence).toEqual(["ctenar@example.com"]);
	});

	it("does not let a mail scanner confirm an address on its owner's behalf", async () => {
		await submit({ email: "obet@example.com", leadType: "ebook" });
		await openDownload(state.mails[0].token, "Mozilla/5.0 (compatible; LinkScanner bot)");
		await makeDue();
		await cron();

		expect(state.sequence).toEqual([]);
	});

	it("sends a sample lead to the sample chapter, not the ebook", async () => {
		await submit({ email: "ctenar@example.com", leadType: "sample" });
		const response = await openDownload(state.mails[0].token);
		expect(response.headers.get("location")).toBe("https://svetzamalo.cz/downloads/ukazka.pdf");
	});

	it("still serves the ebook for a link without a token or with an unknown one", async () => {
		expect((await openDownload(undefined)).status).toBe(302);
		expect((await openDownload("no-such-token")).status).toBe(302);
	});

	it("skips unsubscribed leads and people who already bought the book", async () => {
		await submit({ email: "odhlaseny@example.com" });
		await submit({ email: "kupec@example.com" });
		await submit({ email: "ctenar@example.com" });
		for (const mail of state.mails) await openDownload(mail.token);
		await test.pg.exec(`
			UPDATE shop_leads SET unsubscribed_at = now() WHERE email = 'odhlaseny@example.com';
			INSERT INTO shop_orders (email, full_name, product_code, amount_minor, variable_symbol, payment_method, status)
			VALUES ('kupec@example.com', 'K', 'ebook-paid-v1', 49000, '1234567890', 'comgate', 'paid');
		`);
		await makeDue();
		await cron();

		expect(state.sequence).toEqual(["ctenar@example.com"]);
	});

	it("refuses the cron without its secret", async () => {
		const response = await runSequence({
			request: new Request("https://svetzamalo.cz/api/cron/lead-sequence"),
		} as never);
		expect(response.status).toBe(401);
	});
});
