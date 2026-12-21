import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, downgradeToPreGuardSchema, type TestDb } from "@/test/pg";
import { signWebhook } from "@/lib/webhookSignature";

/**
 * Inbound mail forwarding through the real route handler and a real Postgres.
 * Replaced: Resend's API (reading the message) and the outgoing mail.
 */
const SECRET = `whsec_${Buffer.from("inbound-test-signing-key").toString("base64")}`;

const state = vi.hoisted(() => ({
	current: null as unknown,
	sent: [] as { to: string[]; subject: string; text: string; html: string; replyTo: string }[],
	sendOk: true,
	messages: {} as Record<string, unknown>,
	fetched: [] as string[],
}));

vi.mock("@/lib/db", () => ({
	isDbConfigured: () => true,
	db: () => (state.current as TestDb).sql,
}));

vi.mock("@/lib/mail", () => ({
	isMailConfigured: () => true,
	sendForwardedEmail: async (to: string[], forward: (typeof state.sent)[number]) => {
		if (!state.sendOk) return false;
		state.sent.push({ ...forward, to });
		return true;
	},
}));

vi.stubEnv("RESEND_WEBHOOK_SECRET", SECRET);
vi.stubEnv("RESEND_API_KEY", "re_test");
vi.stubEnv("ADMIN_EMAILS", "majitel@example.com");

vi.stubGlobal(
	"fetch",
	vi.fn(async (url: string) => {
		const id = decodeURIComponent(String(url).split("/").pop() || "");
		state.fetched.push(id);
		const message = state.messages[id];
		return message ? Response.json(message) : new Response("{}", { status: 404 });
	}),
);

const { POST } = await import("./resend/inbound");
const { resetSchemaGuard } = await import("@/lib/schemaGuard");

let test: TestDb;

function message(id: string, overrides: Record<string, unknown> = {}) {
	return {
		id,
		from: "Zákazník Novák <zakaznik@example.org>",
		to: ["info@svetzamalo.cz"],
		subject: "Dotaz ke knížce",
		html: "<p>Dobrý den, kniha mi nepřišla.</p>",
		text: "Dobrý den, kniha mi nepřišla.",
		headers: { from: "zakaznik@example.org" },
		attachments: [],
		...overrides,
	};
}

async function deliver(
	event: unknown,
	options: { secret?: string; timestamp?: number; tamper?: boolean } = {},
) {
	const body = JSON.stringify(event);
	const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
	const signature = await signWebhook(options.secret ?? SECRET, "msg_1", timestamp, body);
	const request = new Request("https://svetzamalo.cz/api/resend/inbound", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"svix-id": "msg_1",
			"svix-timestamp": timestamp,
			"svix-signature": `v1,${signature}`,
		},
		body: options.tamper ? body.replace("email.received", "email.received ") : body,
	});
	const response = await POST({ request } as never);
	return { status: response.status, body: await response.json() };
}

const received = (emailId: string) => ({ type: "email.received", data: { email_id: emailId } });

beforeEach(async () => {
	test = await createTestDb();
	state.current = test;
	state.sent = [];
	state.sendOk = true;
	state.messages = {};
	state.fetched = [];
	resetSchemaGuard();
});

describe("inbound mail webhook", () => {
	it("forwards a received message to the owner, with replies going to the sender", async () => {
		state.messages.m1 = message("m1");

		const result = await deliver(received("m1"));

		expect(result).toEqual({ status: 200, body: { status: "forwarded" } });
		expect(state.sent).toHaveLength(1);
		expect(state.sent[0].to).toEqual(["majitel@example.com"]);
		expect(state.sent[0].replyTo).toBe("zakaznik@example.org");
		expect(state.sent[0].subject).toBe("Fwd: Dotaz ke knížce");
		expect(state.sent[0].text).toContain("kniha mi nepřišla");
		expect(state.sent[0].text).toContain("Od: Zákazník Novák <zakaznik@example.org>");
	});

	it("forwards once when the webhook is retried", async () => {
		state.messages.m1 = message("m1");
		await deliver(received("m1"));
		const retry = await deliver(received("m1"));

		expect(retry.body).toEqual({ status: "duplicate" });
		expect(state.sent).toHaveLength(1);
	});

	it("forwards once when two deliveries of the same message race", async () => {
		state.messages.m1 = message("m1");
		const results = await Promise.all([deliver(received("m1")), deliver(received("m1"))]);

		expect(results.map((r) => r.body.status).sort()).toEqual(["duplicate", "forwarded"]);
		expect(state.sent).toHaveLength(1);
	});

	it("refuses an unsigned or wrongly signed request and reads nothing", async () => {
		state.messages.m1 = message("m1");
		const wrongSecret = `whsec_${Buffer.from("someone-elses-key").toString("base64")}`;

		expect((await deliver(received("m1"), { secret: wrongSecret })).status).toBe(401);
		expect((await deliver(received("m1"), { tamper: true })).status).toBe(401);
		expect(state.fetched).toEqual([]);
		expect(state.sent).toEqual([]);
	});

	it("refuses a correctly signed request replayed an hour later", async () => {
		state.messages.m1 = message("m1");
		const old = Math.floor(Date.now() / 1000) - 3600;
		expect((await deliver(received("m1"), { timestamp: old })).status).toBe(401);
		expect(state.sent).toEqual([]);
	});

	it("takes the content from Resend, not from the webhook body", async () => {
		state.messages.m1 = message("m1");
		await deliver({
			type: "email.received",
			data: { email_id: "m1", from: "podvodnik@evil.example", subject: "Podvržený předmět" },
		});

		expect(state.sent[0].subject).toBe("Fwd: Dotaz ke knížce");
		expect(state.sent[0].replyTo).toBe("zakaznik@example.org");
	});

	it("does not forward a message it already forwarded once", async () => {
		state.messages.m1 = message("m1", { headers: { "x-svetzamalo-forwarded": "1" } });
		expect((await deliver(received("m1"))).body).toEqual({ status: "skipped" });
		expect(state.sent).toEqual([]);
	});

	it("will not forward to an address on the domain the mail arrived on", async () => {
		// That address would deliver straight back here: a loop.
		vi.stubEnv("INBOUND_FORWARD_TO", "info@svetzamalo.cz");
		state.messages.m1 = message("m1");
		try {
			expect((await deliver(received("m1"))).body).toEqual({ status: "skipped" });
			expect(state.sent).toEqual([]);
		} finally {
			vi.stubEnv("INBOUND_FORWARD_TO", "");
		}
	});

	it("lets a retry through after a forward that did not go out", async () => {
		state.messages.m1 = message("m1");
		state.sendOk = false;
		expect((await deliver(received("m1"))).status).toBe(502);

		state.sendOk = true;
		expect((await deliver(received("m1"))).body).toEqual({ status: "forwarded" });
		expect(state.sent).toHaveLength(1);
	});

	it("asks for a retry when Resend cannot produce the message", async () => {
		expect((await deliver(received("missing"))).status).toBe(502);
		state.messages.missing = message("missing");
		expect((await deliver(received("missing"))).body).toEqual({ status: "forwarded" });
	});

	it("acknowledges other event types without acting", async () => {
		const result = await deliver({ type: "email.delivered", data: { email_id: "m1" } });
		expect(result).toEqual({ status: 200, body: { status: "ignored" } });
		expect(state.fetched).toEqual([]);
	});

	it("stops forwarding at the daily ceiling and leaves the rest in Resend", async () => {
		await test.pg.exec(`
			INSERT INTO shop_rate_limit (bucket, client, window_start, hits)
			VALUES ('inbound-forward', '*', now(), 100)
		`);
		state.messages.m1 = message("m1");

		expect((await deliver(received("m1"))).body).toEqual({ status: "over_budget" });
		expect(state.sent).toEqual([]);
	});

	it("names attachments it leaves behind", async () => {
		state.messages.m1 = message("m1", { attachments: [{ filename: "uctenka.pdf" }] });
		await deliver(received("m1"));
		expect(state.sent[0].text).toContain("uctenka.pdf");
	});

	it("falls back to the HTML when a message has no text part", async () => {
		state.messages.m1 = message("m1", { text: null, html: "<p>Jen <b>HTML</b></p>" });
		await deliver(received("m1"));
		expect(state.sent[0].text).toContain("Jen HTML");
		expect(state.sent[0].html).toContain("<b>HTML</b>");
	});

	it("works on a database that has not been migrated yet", async () => {
		await downgradeToPreGuardSchema(test.pg);
		state.messages.m1 = message("m1");
		expect((await deliver(received("m1"))).body).toEqual({ status: "forwarded" });
	});
});
