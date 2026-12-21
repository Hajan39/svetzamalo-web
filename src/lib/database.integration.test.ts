import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	columnsOf,
	createTestDb,
	downgradeToPreGuardSchema,
	type TestDb,
} from "@/test/pg";

/**
 * The lead guards against a real Postgres. Everything here runs the same SQL
 * production runs; nothing about the database is faked.
 */
const state = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("./db", () => ({
	isDbConfigured: () => true,
	db: () => (state.current as TestDb).sql,
	recordDownload: async () => {},
	logPaymentEvent: async () => {},
}));

const { recordLeadAndClaimSend, MAX_SENDS_PER_ADDRESS } = await import("./leadDelivery");
const { isOverBudget, isRateLimitedDurable, pruneRateLimits } = await import("./durableRateLimit");
const { ensureSchema, resetSchemaGuard } = await import("./schemaGuard");
const { loadShopStats } = await import("./stats");

let test: TestDb;

function lead(email: string, leadType = "ebook") {
	return recordLeadAndClaimSend({
		email,
		leadType,
		source: "test",
		locale: "cs",
		wantsMail: true,
	});
}

function requestFrom(ip: string) {
	return new Request("https://svetzamalo.cz/api/leads", {
		method: "POST",
		headers: { "x-forwarded-for": ip },
	});
}

beforeEach(async () => {
	test = await createTestDb();
	state.current = test;
	resetSchemaGuard();
});

describe("recordLeadAndClaimSend on Postgres", () => {
	it("sends once for a new address and hands back its token", async () => {
		const outcome = await lead("ctenar@example.com");
		expect(outcome.send).toBe(true);
		if (!outcome.send) return;
		expect(outcome.firstTime).toBe(true);
		expect(outcome.token).toMatch(/^[0-9a-f-]{36}$/);
	});

	it("is the fix for the incident: fifty submissions, one mail, one row", async () => {
		let sent = 0;
		for (let i = 0; i < 50; i++) {
			if ((await lead("bot@example.com")).send) sent++;
		}
		const rows = await test.pg.query("SELECT send_count FROM shop_leads");

		expect(sent).toBe(1);
		expect(rows.rows).toEqual([{ send_count: 1 }]);
	});

	it("holds when the submissions arrive at the same moment", async () => {
		// The window a read-then-write version leaves open, and what a burst hits.
		const outcomes = await Promise.all(
			Array.from({ length: 20 }, () => lead("burst@example.com")),
		);
		expect(outcomes.filter((outcome) => outcome.send)).toHaveLength(1);
	});

	it("treats a different case of the same address as the same address", async () => {
		await lead("Ctenar@Example.com");
		expect((await lead("ctenar@example.com")).send).toBe(false);
	});

	it("allows a resend after the cooldown, up to the ceiling and no further", async () => {
		await lead("ztraceny@example.com");
		for (let i = 1; i < MAX_SENDS_PER_ADDRESS; i++) {
			await test.pg.exec(
				"UPDATE shop_leads SET last_send_at = now() - interval '1 hour'",
			);
			expect((await lead("ztraceny@example.com")).send).toBe(true);
		}
		await test.pg.exec("UPDATE shop_leads SET last_send_at = now() - interval '1 year'");
		expect(await lead("ztraceny@example.com")).toEqual({
			stored: true,
			send: false,
			reason: "address_quota",
		});
	});

	it("keeps the ebook and the sample on separate budgets", async () => {
		await lead("oboji@example.com", "ebook");
		expect((await lead("oboji@example.com", "sample")).send).toBe(true);
	});

	it("stores the lead without a mail once the day is at its ceiling", async () => {
		await test.pg.exec(`
			INSERT INTO shop_leads (email, lead_type, send_count, last_send_at)
			SELECT 'f' || n || '@example.com', 'ebook', 1, now() FROM generate_series(1, 200) n
		`);
		expect(await lead("novy@example.com")).toEqual({
			stored: true,
			send: false,
			reason: "daily_quota",
		});
		const stored = await test.pg.query(
			"SELECT send_count FROM shop_leads WHERE email = 'novy@example.com'",
		);
		expect(stored.rows).toEqual([{ send_count: 0 }]);
	});

	it("schedules the follow-up sequence but leaves the lead unconfirmed", async () => {
		await lead("ctenar@example.com");
		const rows = await test.pg.query<{ scheduled: boolean; confirmed: boolean }>(
			"SELECT next_send_at IS NOT NULL AS scheduled, confirmed_at IS NOT NULL AS confirmed FROM shop_leads",
		);
		expect(rows.rows).toEqual([{ scheduled: true, confirmed: false }]);
	});
});

describe("durable rate limit on Postgres", () => {
	it("counts across calls and trips past the limit", async () => {
		const results = [];
		for (let i = 0; i < 4; i++) results.push(await isOverBudget("t", "1.2.3.4", 3));
		expect(results).toEqual([false, false, false, true]);
	});

	it("keeps addresses and buckets apart", async () => {
		for (let i = 0; i < 5; i++) await isOverBudget("leads", "1.1.1.1", 3);
		expect(await isOverBudget("leads", "2.2.2.2", 3)).toBe(false);
		expect(await isOverBudget("orders", "1.1.1.1", 3)).toBe(false);
	});

	it("starts over once the window has passed", async () => {
		for (let i = 0; i < 5; i++) await isOverBudget("t", "1.2.3.4", 3);
		await test.pg.exec(
			"UPDATE shop_rate_limit SET window_start = now() - interval '11 minutes'",
		);
		expect(await isOverBudget("t", "1.2.3.4", 3)).toBe(false);
	});

	it("does not pool requests that carry no client address", async () => {
		const anonymous = new Request("https://svetzamalo.cz/api/leads", { method: "POST" });
		for (let i = 0; i < 10; i++) {
			expect(await isRateLimitedDurable(anonymous, "leads", 1)).toBe(false);
		}
	});

	it("limits by the first forwarded address", async () => {
		const request = requestFrom("9.9.9.9, 10.0.0.1");
		expect(await isRateLimitedDurable(request, "leads", 1)).toBe(false);
		expect(await isRateLimitedDurable(request, "leads", 1)).toBe(true);
	});

	it("prunes only windows that are long gone", async () => {
		await isOverBudget("t", "old", 3);
		await test.pg.exec("UPDATE shop_rate_limit SET window_start = now() - interval '2 days'");
		await isOverBudget("t", "fresh", 3);
		expect(await pruneRateLimits()).toBe(1);
	});
});

describe("a database from before the lead guards", () => {
	beforeEach(async () => {
		await test.pg.exec(`
			INSERT INTO shop_leads (email, lead_type) VALUES
				('stary@example.com', 'ebook'), ('odber@example.com', 'newsletter');
			INSERT INTO shop_orders (email, full_name, product_code, amount_minor, variable_symbol, payment_method, status)
			VALUES ('kupec@example.com', 'K', 'ebook-paid-v1', 49000, '1234567890', 'comgate', 'paid');
		`);
		await downgradeToPreGuardSchema(test.pg);
	});

	it("is upgraded by the first lead instead of failing it", async () => {
		expect(await columnsOf(test.pg, "shop_leads")).not.toContain("send_count");

		const outcome = await lead("novy@example.com");

		expect(outcome.send).toBe(true);
		expect(await columnsOf(test.pg, "shop_leads")).toEqual(
			expect.arrayContaining(["send_count", "last_send_at", "confirmed_at"]),
		);
	});

	it("marks older leads as already sent, and leaves orders alone", async () => {
		await lead("novy@example.com");

		const leads = await test.pg.query(
			"SELECT email, send_count FROM shop_leads ORDER BY email",
		);
		expect(leads.rows).toEqual([
			{ email: "novy@example.com", send_count: 1 },
			{ email: "odber@example.com", send_count: 0 },
			{ email: "stary@example.com", send_count: 1 },
		]);
		const orders = await test.pg.query("SELECT status, amount_minor FROM shop_orders");
		expect(orders.rows).toEqual([{ status: "paid", amount_minor: 49000 }]);
	});

	it("is upgraded by the rate limiter too, which then actually limits", async () => {
		expect(await isOverBudget("t", "1.2.3.4", 1)).toBe(false);
		expect(await isOverBudget("t", "1.2.3.4", 1)).toBe(true);
	});

	it("is upgraded by the admin statistics", async () => {
		const stats = await loadShopStats();
		expect(stats.leads.total).toBe(2);
		expect(stats.orders.paid).toBe(1);
	});

	it("ends up with exactly the columns db/schema.sql produces", async () => {
		// The guard repeats part of schema.sql in code. This is what stops the
		// two from drifting apart.
		await ensureSchema();
		const reference = await createTestDb();

		for (const table of [
			"shop_leads",
			"shop_rate_limit",
			"shop_downloads",
			"shop_inbound_forwards",
			"shop_orders",
			"shop_order_items",
		]) {
			expect(await columnsOf(test.pg, table)).toEqual(
				await columnsOf(reference.pg, table),
			);
		}
	});

	it("does nothing to a database that is already current", async () => {
		const current = await createTestDb();
		state.current = current;
		await lead("ctenar@example.com");
		await ensureSchema();
		await ensureSchema();

		const rows = await current.pg.query("SELECT send_count FROM shop_leads");
		expect(rows.rows).toEqual([{ send_count: 1 }]);
	});
});

describe("statistics on Postgres", () => {
	it("reports sends in the last day and the busiest address", async () => {
		await lead("a@example.com");
		await lead("b@example.com");
		await test.pg.exec("UPDATE shop_leads SET last_send_at = now() - interval '1 hour'");
		await lead("a@example.com");

		const stats = await loadShopStats();
		expect(stats.leads.sentLast24).toBe(2);
		expect(stats.leads.busiestAddressSends).toBe(2);
	});
});
