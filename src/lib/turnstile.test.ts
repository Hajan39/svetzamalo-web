import { afterEach, describe, expect, it, vi } from "vitest";

async function load(env: Record<string, string>) {
	vi.resetModules();
	vi.unstubAllEnvs();
	for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
	return import("./turnstile");
}

const KEYS = { PUBLIC_TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };
const request = new Request("https://svetzamalo.cz/api/leads", {
	method: "POST",
	headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("isTurnstileEnabled", () => {
	it("stays off until the secret is set, so a deploy without it cannot lock the form", async () => {
		expect((await load(KEYS)).isTurnstileEnabled()).toBe(true);
		expect((await load({ PUBLIC_TURNSTILE_SITE_KEY: "site" })).isTurnstileEnabled()).toBe(false);
		expect((await load({})).isTurnstileEnabled()).toBe(false);
	});

	it("needs only the secret, because the production site key is built in", async () => {
		const turnstile = await load({ TURNSTILE_SECRET_KEY: "secret" });
		expect(turnstile.isTurnstileEnabled()).toBe(true);
		expect(turnstile.turnstileSiteKey()).toBe("0x4AAAAAAG4IJeHVlTDfhtx5");
	});

	it("lets the variable override the built-in site key", async () => {
		expect((await load(KEYS)).turnstileSiteKey()).toBe("site");
	});

	it("hands out no site key while it is off", async () => {
		expect((await load({ PUBLIC_TURNSTILE_SITE_KEY: "site" })).turnstileSiteKey()).toBe("");
	});
});

describe("verifyTurnstile", () => {
	it("accepts a token Cloudflare vouches for, and sends the client address", async () => {
		const fetchMock = vi.fn(async (_url: string, _init: { body: URLSearchParams }) =>
			Response.json({ success: true }),
		);
		vi.stubGlobal("fetch", fetchMock);
		const { verifyTurnstile } = await load(KEYS);

		expect(await verifyTurnstile("token", request)).toBe("ok");
		const sent = fetchMock.mock.calls[0][1].body;
		expect(sent.get("secret")).toBe("secret");
		expect(sent.get("response")).toBe("token");
		expect(sent.get("remoteip")).toBe("203.0.113.7");
	});

	it("refuses a token Cloudflare rejects", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false })));
		const { verifyTurnstile } = await load(KEYS);
		expect(await verifyTurnstile("replayed", request)).toBe("failed");
	});

	it("refuses a missing token without asking Cloudflare", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		const { verifyTurnstile } = await load(KEYS);

		expect(await verifyTurnstile(undefined, request)).toBe("failed");
		expect(await verifyTurnstile("  ", request)).toBe("failed");
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("reports an outage as unavailable rather than as a failed check", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));
		const { verifyTurnstile } = await load(KEYS);
		expect(await verifyTurnstile("token", request)).toBe("unavailable");

		vi.stubGlobal("fetch", vi.fn(async () => new Response("oops", { status: 500 })));
		expect(await verifyTurnstile("token", request)).toBe("unavailable");
	});
});
