// Comgate REST API v1.0. Ported from the previous Strapi implementation, which
// was live against the real gateway, so the parameter names and the
// form-urlencoded (not JSON) request/response shape are as Comgate expects.
import { SHOP, isComgateLive } from "./shopConfig";

const API_BASE_URL = "https://payments.comgate.cz/v1.0";

export type ComgateStatus = "PENDING" | "PAID" | "CANCELLED" | "AUTHORIZED";

function parseFormResponse(text: string): Record<string, string> {
	return Object.fromEntries(new URLSearchParams(text));
}

async function post(
	path: "/create" | "/status",
	params: Record<string, string>,
): Promise<Record<string, string>> {
	const response = await fetch(`${API_BASE_URL}${path}`, {
		method: "POST",
		headers: {
			"Content-Type": "application/x-www-form-urlencoded",
			Accept: "application/x-www-form-urlencoded",
		},
		body: new URLSearchParams(params).toString(),
		signal: AbortSignal.timeout(8000),
	});
	const text = await response.text();
	const payload = parseFormResponse(text);

	if (!response.ok) {
		throw new Error(`Comgate ${path} failed: ${response.status} ${text}`);
	}
	if (payload.code && payload.code !== "0") {
		throw new Error(
			`Comgate ${path} rejected: ${payload.code} ${payload.message || ""}`.trim(),
		);
	}
	return payload;
}

export interface CreatePaymentInput {
	email: string;
	fullName: string;
	productCode: string;
	variableSymbol: string;
	amountMinor: number;
	currency: string;
	locale: string;
	/**
	 * Comgate wants to know whether a parcel is coming. The ebook defaults to
	 * electronic; the shop passes PHYSICAL_DELIVERY, which is what the gateway
	 * reports to the card schemes and uses in dispute handling.
	 */
	delivery?: "ELECTRONIC_DELIVERY" | "PHYSICAL_DELIVERY";
	/** Which set of result pages the payer comes back to. */
	returnPathBase?: string;
}

export async function createComgatePayment(input: CreatePaymentInput): Promise<{
	transId: string;
	redirectUrl: string;
}> {
	// Credentials only. Whether the book file is configured is the ebook
	// endpoint's question, asked there; a parcel order does not depend on it.
	if (!SHOP.comgateMerchant || !SHOP.comgateSecret) {
		throw new Error("Comgate is not configured");
	}

	// Each outcome gets its own page. Sending a cancelled payer to the success
	// page with a status parameter reads as "thanks for your purchase" for a
	// purchase that did not happen.
	const vs = encodeURIComponent(input.variableSymbol);
	const base = input.returnPathBase;
	const paidUrl = base
		? `${SHOP.siteUrl}${base}?payment=comgate&status=paid&vs=${vs}`
		: `${SHOP.siteUrl}/book/success?payment=comgate&status=paid&vs=${vs}`;
	const cancelledUrl = base
		? `${SHOP.siteUrl}${base}?status=cancelled&vs=${vs}`
		: `${SHOP.siteUrl}/book/cancelled?vs=${vs}`;
	const pendingUrl = base
		? `${SHOP.siteUrl}${base}?status=pending&vs=${vs}`
		: `${SHOP.siteUrl}/book/pending?vs=${vs}`;

	const payload = await post("/create", {
		merchant: SHOP.comgateMerchant,
		secret: SHOP.comgateSecret,
		test: SHOP.comgateTest ? "true" : "false",
		price: String(input.amountMinor),
		curr: input.currency || "CZK",
		// Comgate caps label at 16 characters.
		label: input.productCode === "Zbozi" ? "Zbozi" : "Ebook",
		refId: input.variableSymbol,
		method: "ALL",
		email: input.email,
		fullName: input.fullName,
		delivery: input.delivery || "ELECTRONIC_DELIVERY",
		category: "OTHER",
		name: input.productCode,
		lang: input.locale === "en" ? "en" : "cs",
		prepareOnly: "true",
		url_paid: paidUrl,
		url_cancelled: cancelledUrl,
		url_pending: pendingUrl,
		url_push: `${SHOP.siteUrl}/api/comgate/callback`,
	});

	if (!payload.transId || !payload.redirect) {
		throw new Error("Comgate create response is missing transId or redirect");
	}

	return { transId: payload.transId, redirectUrl: payload.redirect };
}

/**
 * Ask Comgate what really happened. The push callback body is never trusted on
 * its own -- anyone can POST to a public URL -- so the callback handler calls
 * this and acts only on the gateway's own answer.
 */
export async function fetchComgateStatus(
	transId: string,
	amountMinor: number,
): Promise<Record<string, string> & { status?: ComgateStatus }> {
	if (!isComgateLive()) {
		throw new Error("Comgate is not configured");
	}
	return post("/status", {
		merchant: SHOP.comgateMerchant,
		secret: SHOP.comgateSecret,
		transId,
		price: String(amountMinor),
	});
}

export function orderStatusFromComgate(status?: string): string {
	switch ((status || "").toUpperCase()) {
		case "PAID":
		case "AUTHORIZED":
			return "paid";
		case "CANCELLED":
			return "cancelled";
		default:
			return "pending";
	}
}

/**
 * Comgate's HTTP POST protocol posts the shop secret alongside the result, so a
 * callback carrying the right secret is already authenticated and can be
 * trusted without a second round trip to /status.
 *
 * That matters for reliability, not just speed: making the acknowledgement
 * depend on an outbound call means a slow gateway shows the payer "the shop did
 * not process your payment" for a payment that went through.
 */
export function isValidComgateSecret(candidate: string | undefined): boolean {
	const expected = SHOP.comgateSecret;
	if (!expected || !candidate) return false;

	const encoder = new TextEncoder();
	const a = encoder.encode(candidate);
	const b = encoder.encode(expected);
	let diff = a.length ^ b.length;
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
	}
	return diff === 0;
}
