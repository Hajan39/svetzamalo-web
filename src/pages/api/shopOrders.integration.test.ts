import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, downgradeToPreGuardSchema, type TestDb } from "@/test/pg";

/**
 * The checkout end to end, through the real route handler, the real pricing
 * and a real Postgres. Replaced: the catalogue (Sanity), the payment gateway,
 * the mail provider and Cloudflare.
 */
const state = vi.hoisted(() => ({
	current: null as unknown,
	mails: [] as { to: string; vs: string; lines: number }[],
	events: [] as { orderId: number; event: string }[],
	turnstile: { enabled: false, verdict: "ok" as "ok" | "failed" | "unavailable" },
	shopEnabled: true,
	transferLive: true,
	cardLive: true,
	pickupLive: true,
	gatewayFails: false,
	gatewayCalls: [] as { amountMinor: number; variableSymbol: string }[],
}));

vi.mock("@/lib/db", () => ({
	isDbConfigured: () => true,
	db: () => (state.current as TestDb).sql,
	logPaymentEvent: async (orderId: number, _provider: string, event: string) => {
		state.events.push({ orderId, event });
	},
}));

vi.mock("@/lib/mail", () => ({
	isMailConfigured: () => true,
	sendShopOrderEmail: async (
		order: { email: string; variable_symbol: string },
		lines: unknown[],
	) => {
		state.mails.push({ to: order.email, vs: order.variable_symbol, lines: lines.length });
		return true;
	},
}));

vi.mock("@/lib/turnstile", () => ({
	SHOP_ORDER_ACTION: "shop_order",
	isTurnstileEnabled: () => state.turnstile.enabled,
	verifyTurnstile: async () => state.turnstile.verdict,
}));

vi.mock("@/lib/content/api", () => ({
	fetchSiteConfig: async () => ({
		shopEnabled: state.shopEnabled,
		shippingFreeOverCzk: 2000,
		shippingMethods: [
			{ code: "packeta_pickup", label: "Zásilkovna, výdejní místo", priceCzk: 79 },
			{ code: "cpost_address", label: "Česká pošta", priceCzk: 129 },
			{ code: "packeta_address", label: "Vypnuto", priceCzk: 99, enabled: false },
		],
	}),
}));

vi.mock("@/lib/shopConfig", () => ({
	isShopBankTransferLive: () => state.transferLive,
	isShopCardPaymentLive: () => state.cardLive,
	isPickupPointAvailable: () => state.pickupLive,
}));

vi.mock("@/lib/sanity/products", () => ({
	fetchVariantsBySku: async (skus: string[]) => {
		const catalogue = new Map([
			[
				"print-a3",
				{
					product: { slug: "peru-machu-picchu", title: "Machu Picchu", available: true },
					variant: { sku: "print-a3", label: "A3", priceCzk: 690, available: true },
				},
			],
			[
				"mug-1",
				{
					product: { slug: "hrnek", title: "Hrnek", available: true },
					variant: { sku: "mug-1", label: "Bílý", priceCzk: 290, available: false },
				},
			],
		]);
		return new Map(
			skus.filter((sku) => catalogue.has(sku)).map((sku) => [sku, catalogue.get(sku)!]),
		);
	},
}));

vi.mock("@/lib/comgate", () => ({
	createComgatePayment: async (input: { amountMinor: number; variableSymbol: string }) => {
		state.gatewayCalls.push({
			amountMinor: input.amountMinor,
			variableSymbol: input.variableSymbol,
		});
		if (state.gatewayFails) throw new Error("gateway down");
		return { transId: "TRANS-1", redirectUrl: "https://payments.comgate.cz/client/x" };
	},
}));

const { POST } = await import("./shop/orders");
const { resetSchemaGuard } = await import("@/lib/schemaGuard");

let test: TestDb;
let ipCounter = 0;

const baseOrder = {
	email: "zakaznik@example.com",
	fullName: "Jana Nováková",
	phone: "+420 777 000 000",
	shippingMethod: "cpost_address",
	street: "Dlouhá 1",
	city: "Liberec",
	zip: "460 01",
	paymentMethod: "bank_transfer",
	items: [{ sku: "print-a3", quantity: 2 }],
};

function order(body: Record<string, unknown> = {}, ip?: string) {
	const request = new Request("https://svetzamalo.cz/api/shop/orders", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			origin: "https://svetzamalo.cz",
			"x-forwarded-for": ip ?? `203.0.113.${++ipCounter}`,
		},
		body: JSON.stringify({ ...baseOrder, ...body }),
	});
	return POST({ request } as never);
}

async function rows(table: string) {
	return (await test.pg.query(`SELECT * FROM ${table} ORDER BY id`)).rows as Record<
		string,
		unknown
	>[];
}

beforeEach(async () => {
	test = await createTestDb();
	state.current = test;
	state.mails = [];
	state.events = [];
	state.gatewayCalls = [];
	state.turnstile = { enabled: false, verdict: "ok" };
	state.shopEnabled = true;
	state.transferLive = true;
	state.cardLive = true;
	state.pickupLive = true;
	state.gatewayFails = false;
	resetSchemaGuard();
});

describe("shop checkout", () => {
	it("stores a bank transfer order priced from the catalogue and mails the payment details", async () => {
		const response = await order();
		const body = await response.json();

		expect(response.status).toBe(200);
		expect(body.status).toBe("pending_bank_transfer");
		expect(body.variableSymbol).toMatch(/^\d{10}$/);
		expect(body.redirectUrl).toBe(`/obchod/objednavka?vs=${body.variableSymbol}`);

		const orders = await rows("shop_orders");
		expect(orders).toHaveLength(1);
		expect(orders[0]).toMatchObject({
			email: "zakaznik@example.com",
			order_kind: "physical",
			status: "pending",
			payment_method: "bank_transfer",
			// 2 x 690 Kč plus 129 Kč postage, in haléře.
			amount_minor: 150900,
			shipping_minor: 12900,
			shipping_method: "cpost_address",
			address_city: "Liberec",
			download_token: null,
		});

		const items = await rows("shop_order_items");
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			order_id: orders[0].id,
			variant_sku: "print-a3",
			title: "Machu Picchu",
			unit_minor: 69000,
			quantity: 2,
		});

		expect(state.mails).toEqual([
			{ to: "zakaznik@example.com", vs: body.variableSymbol, lines: 1 },
		]);
	});

	it("ignores a price sent by the browser", async () => {
		const response = await order({
			items: [{ sku: "print-a3", quantity: 1, priceCzk: 1, unitMinor: 1 }],
			amountMinor: 1,
			totalMinor: 1,
		});

		expect(response.status).toBe(200);
		const orders = await rows("shop_orders");
		expect(orders[0].amount_minor).toBe(69000 + 12900);
	});

	it("drops postage once the goods reach the free shipping threshold", async () => {
		await order({ items: [{ sku: "print-a3", quantity: 3 }] });

		const orders = await rows("shop_orders");
		expect(orders[0]).toMatchObject({ amount_minor: 207000, shipping_minor: 0 });
	});

	it("upgrades a database that predates the shop on the first order", async () => {
		await downgradeToPreGuardSchema(test.pg);
		resetSchemaGuard();

		const response = await order();

		expect(response.status).toBe(200);
		expect(await rows("shop_orders")).toHaveLength(1);
		expect(await rows("shop_order_items")).toHaveLength(1);
	});

	it("hands a card order to the gateway with the stored total and sends no payment details", async () => {
		const response = await order({ paymentMethod: "comgate" });
		const body = await response.json();

		expect(response.status).toBe(200);
		expect(body).toMatchObject({
			status: "gateway_redirect",
			paymentUrl: "https://payments.comgate.cz/client/x",
		});
		expect(state.gatewayCalls).toEqual([
			{ amountMinor: 150900, variableSymbol: body.variableSymbol },
		]);

		const orders = await rows("shop_orders");
		expect(orders[0]).toMatchObject({ status: "pending", comgate_trans_id: "TRANS-1" });
		expect(state.mails).toHaveLength(0);
		expect(state.events).toEqual([{ orderId: orders[0].id, event: "created" }]);
	});

	it("reports a gateway failure and leaves the order unpaid", async () => {
		state.gatewayFails = true;

		const response = await order({ paymentMethod: "comgate" });

		expect(response.status).toBe(502);
		expect((await response.json()).error).toBe("gateway_unavailable");
		const orders = await rows("shop_orders");
		expect(orders[0]).toMatchObject({ status: "pending", paid_at: null });
		expect(state.events.at(-1)?.event).toBe("create_failed");
	});

	it("stores the chosen pickup point", async () => {
		const response = await order({
			shippingMethod: "packeta_pickup",
			pickupPointId: "1234",
			pickupPointName: "Z-BOX Liberec, Dlouhá 1",
			street: "",
			city: "",
			zip: "",
		});

		expect(response.status).toBe(200);
		const orders = await rows("shop_orders");
		expect(orders[0]).toMatchObject({
			shipping_point_id: "1234",
			shipping_point_name: "Z-BOX Liberec, Dlouhá 1",
			shipping_minor: 7900,
			address_street: null,
		});
	});
});

describe("shop checkout refusals", () => {
	async function expectRefused(
		response: Response,
		status: number,
		error: string,
	) {
		expect(response.status).toBe(status);
		expect((await response.json()).error).toBe(error);
		expect(await rows("shop_orders")).toHaveLength(0);
		expect(state.mails).toHaveLength(0);
	}

	it("refuses when verification fails", async () => {
		state.turnstile = { enabled: true, verdict: "failed" };
		await expectRefused(await order(), 403, "verification_failed");
	});

	it("refuses when verification cannot be reached", async () => {
		state.turnstile = { enabled: true, verdict: "unavailable" };
		await expectRefused(await order(), 503, "verification_unavailable");
	});

	it("accepts a verified order", async () => {
		state.turnstile = { enabled: true, verdict: "ok" };
		expect((await order({ turnstileToken: "token" })).status).toBe(200);
	});

	it("refuses while the shop is closed", async () => {
		state.shopEnabled = false;
		await expectRefused(await order(), 503, "shop_closed");
	});

	it("refuses a payment method that is not set up", async () => {
		state.transferLive = false;
		await expectRefused(await order(), 503, "bank_transfer_not_configured");

		state.cardLive = false;
		await expectRefused(
			await order({ paymentMethod: "comgate" }),
			503,
			"gateway_not_configured",
		);
		expect(state.gatewayCalls).toHaveLength(0);
	});

	it("refuses a product that is not in the catalogue", async () => {
		await expectRefused(
			await order({ items: [{ sku: "nope-1", quantity: 1 }] }),
			409,
			"unknown_sku",
		);
	});

	it("refuses a sold out variant instead of dropping the line", async () => {
		await expectRefused(
			await order({
				items: [
					{ sku: "print-a3", quantity: 1 },
					{ sku: "mug-1", quantity: 1 },
				],
			}),
			409,
			"sold_out",
		);
	});

	it("refuses delivery without an address, a pickup point or a known method", async () => {
		await expectRefused(await order({ street: "" }), 400, "address_required");
		await expectRefused(
			await order({ shippingMethod: "packeta_pickup" }),
			400,
			"pickup_point_required",
		);
		await expectRefused(
			await order({ shippingMethod: "packeta_address" }),
			400,
			"unknown_shipping_method",
		);
	});

	it("refuses a pickup point when the widget is not configured", async () => {
		state.pickupLive = false;
		await expectRefused(
			await order({ shippingMethod: "packeta_pickup", pickupPointId: "1234" }),
			400,
			"pickup_point_required",
		);
	});

	it("refuses an empty cart and a malformed order", async () => {
		await expectRefused(await order({ items: [] }), 400, "empty_cart");
		await expectRefused(await order({ email: "not-an-email" }), 400, "invalid_order");
	});

	it("pretends to accept a bot that filled the hidden field", async () => {
		const response = await order({ website: "https://spam.example" });

		expect(response.status).toBe(200);
		expect(await rows("shop_orders")).toHaveLength(0);
		expect(state.mails).toHaveLength(0);
	});

	it("limits orders from one address across instances", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 8; i++) {
			statuses.push((await order({}, "203.0.113.250")).status);
		}

		expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(6);
		expect(statuses.at(-1)).toBe(429);
		expect((await rows("shop_orders")).length).toBeLessThanOrEqual(6);
	});
});
