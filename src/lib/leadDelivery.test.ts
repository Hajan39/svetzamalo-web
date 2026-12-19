import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The real guard lives in one SQL statement, so these exercise the decision
 * against a fake database that models the two things that statement relies on:
 * the conflict target, and DO UPDATE ... WHERE returning nothing when the
 * existing row is out of budget.
 */
const state = vi.hoisted(() => ({
	rows: [] as {
		email: string;
		lead_type: string;
		send_count: number;
		last_send_at: number | null;
	}[],
	now: Date.now(),
	cooldownMs: 15 * 60 * 1000,
	maxSends: 3,
}));

vi.mock("./db", () => ({
	isDbConfigured: () => true,
	db: () => (strings: TemplateStringsArray, ...values: unknown[]) => {
		const text = strings.join(" ");

		if (text.includes("count(*)")) {
			const sentToday = state.rows.filter(
				(r) => r.last_send_at !== null && state.now - r.last_send_at < 86400000,
			).length;
			return Promise.resolve([{ sent_today: sentToday }]);
		}

		const email = values[0] as string;
		const leadType = values[1] as string;
		const existing = state.rows.find(
			(r) => r.email.toLowerCase() === email.toLowerCase() && r.lead_type === leadType,
		);

		// INSERT ... DO NOTHING: store only, never claims a send.
		if (text.includes("DO NOTHING")) {
			if (!existing) {
				state.rows.push({ email, lead_type: leadType, send_count: 0, last_send_at: null });
			}
			return Promise.resolve([]);
		}

		// INSERT ... DO UPDATE ... WHERE ... RETURNING send_count
		if (!existing) {
			const row = { email, lead_type: leadType, send_count: 1, last_send_at: state.now };
			state.rows.push(row);
			return Promise.resolve([{ send_count: 1, unsubscribe_token: "tok" }]);
		}

		const withinBudget = existing.send_count < state.maxSends;
		const cooledDown =
			existing.last_send_at === null ||
			existing.last_send_at < state.now - state.cooldownMs;

		if (!withinBudget || !cooledDown) return Promise.resolve([]);

		existing.send_count += 1;
		existing.last_send_at = state.now;
		return Promise.resolve([{ send_count: existing.send_count, unsubscribe_token: "tok" }]);
	},
}));

const { recordLeadAndClaimSend, MAX_SENDS_PER_ADDRESS } = await import("./leadDelivery");

function submit(email = "bot@example.com", leadType = "ebook") {
	return recordLeadAndClaimSend({
		email,
		leadType,
		source: "home_hero",
		locale: "cs",
		wantsMail: true,
	});
}

beforeEach(() => {
	state.rows = [];
	state.now = Date.now();
});

describe("recordLeadAndClaimSend", () => {
	it("sends on a genuinely new address", async () => {
		const result = await submit();
		expect(result).toEqual({ stored: true, send: true, firstTime: true, token: "tok" });
	});

	it("does not send again while the address is cooling down", async () => {
		await submit();
		const second = await submit();
		expect(second).toEqual({ stored: true, send: false, reason: "address_quota" });
	});

	it("is the fix for the quota drain: one address cannot send in a burst", async () => {
		// The old code deduplicated the row but sent on every submission, so a
		// bot hammering one address sent once per request.
		const results = [];
		for (let i = 0; i < 50; i++) results.push(await submit());

		const sent = results.filter((r) => r.send).length;
		expect(sent).toBe(1);
		expect(state.rows).toHaveLength(1);
	});

	it("lets someone who lost the mail ask again after the cooldown", async () => {
		await submit();
		state.now += 20 * 60 * 1000;
		const second = await submit();
		expect(second.send).toBe(true);
		expect(second).toMatchObject({ firstTime: false });
	});

	it("stops at the per-address ceiling however long you wait", async () => {
		for (let i = 0; i < MAX_SENDS_PER_ADDRESS; i++) {
			state.now += 20 * 60 * 1000;
			expect((await submit()).send).toBe(true);
		}
		state.now += 365 * 86400000;
		expect((await submit())).toEqual({
			stored: true,
			send: false,
			reason: "address_quota",
		});
	});

	it("treats the same address in different case as one address", async () => {
		await submit("Bot@Example.com");
		const second = await submit("bot@example.com");
		expect(second.send).toBe(false);
	});

	it("keeps the ebook and the sample on separate budgets", async () => {
		await submit("ctenar@example.com", "ebook");
		const sample = await submit("ctenar@example.com", "sample");
		expect(sample.send).toBe(true);
	});

	it("still stores a lead that wants no mail, and claims no send", async () => {
		const result = await recordLeadAndClaimSend({
			email: "ctenar@example.com",
			leadType: "newsletter",
			source: null,
			locale: "cs",
			wantsMail: false,
		});
		expect(result.send).toBe(false);
		expect(state.rows).toHaveLength(1);
	});

	it("stores the lead but sends nothing once the day's ceiling is reached", async () => {
		// Fill the day with addresses that have each been sent to.
		for (let i = 0; i < 200; i++) {
			state.rows.push({
				email: `f${i}@example.com`,
				lead_type: "ebook",
				send_count: 1,
				last_send_at: state.now,
			});
		}

		const result = await submit("novy@example.com");
		expect(result).toEqual({ stored: true, send: false, reason: "daily_quota" });
		expect(state.rows.some((r) => r.email === "novy@example.com")).toBe(true);
	});
});
