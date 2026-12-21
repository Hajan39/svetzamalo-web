import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isValidWebhook, signWebhook } from "./webhookSignature";

const SECRET = `whsec_${Buffer.from("a-test-signing-key-of-some-length").toString("base64")}`;
const BODY = '{"type":"email.received","data":{"email_id":"abc"}}';
const NOW = 1_800_000_000_000;
const TIMESTAMP = String(NOW / 1000);

/** The signature computed independently with Node's own HMAC, not our code. */
function reference(body = BODY, timestamp = TIMESTAMP, id = "msg_1") {
	return createHmac("sha256", Buffer.from(SECRET.slice(6), "base64"))
		.update(`${id}.${timestamp}.${body}`)
		.digest("base64");
}

function headers(signature: string, timestamp = TIMESTAMP, id = "msg_1") {
	return new Headers({
		"svix-id": id,
		"svix-timestamp": timestamp,
		"svix-signature": signature,
	});
}

describe("isValidWebhook", () => {
	it("agrees with an independent HMAC implementation", async () => {
		expect(await signWebhook(SECRET, "msg_1", TIMESTAMP, BODY)).toBe(reference());
	});

	it("accepts a correctly signed request", async () => {
		expect(await isValidWebhook(SECRET, headers(`v1,${reference()}`), BODY, NOW)).toBe(true);
	});

	it("accepts when any of several signatures matches, as during a secret rotation", async () => {
		const value = `v1,${Buffer.from("old").toString("base64")} v1,${reference()}`;
		expect(await isValidWebhook(SECRET, headers(value), BODY, NOW)).toBe(true);
	});

	it("rejects a body changed after signing", async () => {
		const tampered = BODY.replace("abc", "xyz");
		expect(await isValidWebhook(SECRET, headers(`v1,${reference()}`), tampered, NOW)).toBe(false);
	});

	it("rejects a signature made with a different secret", async () => {
		const other = createHmac("sha256", Buffer.from("another key"))
			.update(`msg_1.${TIMESTAMP}.${BODY}`)
			.digest("base64");
		expect(await isValidWebhook(SECRET, headers(`v1,${other}`), BODY, NOW)).toBe(false);
	});

	it("rejects a replay outside the tolerance, old or from the future", async () => {
		for (const offset of [-6 * 60, 6 * 60]) {
			const timestamp = String(NOW / 1000 + offset);
			const value = `v1,${reference(BODY, timestamp)}`;
			expect(await isValidWebhook(SECRET, headers(value, timestamp), BODY, NOW)).toBe(false);
		}
	});

	it("rejects a signature that covers a different message id", async () => {
		const value = `v1,${reference(BODY, TIMESTAMP, "msg_other")}`;
		expect(await isValidWebhook(SECRET, headers(value), BODY, NOW)).toBe(false);
	});

	it("rejects when a header or the secret is missing", async () => {
		expect(await isValidWebhook(SECRET, new Headers(), BODY, NOW)).toBe(false);
		expect(await isValidWebhook("", headers(`v1,${reference()}`), BODY, NOW)).toBe(false);
	});

	it("rejects an unknown signature version", async () => {
		expect(await isValidWebhook(SECRET, headers(`v2,${reference()}`), BODY, NOW)).toBe(false);
	});

	it("rejects rather than throws on a malformed secret or timestamp", async () => {
		expect(await isValidWebhook("whsec_!!!", headers(`v1,${reference()}`), BODY, NOW)).toBe(false);
		expect(await isValidWebhook(SECRET, headers(`v1,${reference()}`, "soon"), BODY, NOW)).toBe(false);
	});
});
