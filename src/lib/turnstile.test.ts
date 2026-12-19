import { afterEach, describe, expect, it, vi } from "vitest";

async function load(env: Record<string, string>) {
	vi.resetModules();
	vi.unstubAllEnvs();
	for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
	return import("./turnstile");
}

const KEYS = {
	PUBLIC_TURNSTILE_SITE_KEY: "site",
	TURNSTILE_SECRET: "secret",
	SITE_URL: "https://svetzamalo.cz",
};
const request = new Request("https://svetzamalo.cz/api/leads", {
	method: "POST",
	headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
});

const GOOD = { success: true, action: "lead", hostname: "svetzamalo.cz" };

function answering(payload: unknown) {
	const mock = vi.fn(async (_url: string, _init: { body: URLSearchParams }) =>
		Response.json(payload),
	);
	vi.stubGlobal("fetch", mock);
	return mock;
}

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
		const turnstile = await load({ TURNSTILE_SECRET: "secret" });
		expect(turnstile.isTurnstileEnabled()).toBe(true);
		expect(turnstile.turnstileSiteKey()).toBe("0x4AAAAAAG4IJeHVlTDfhtx5");
	});

	it("still accepts the secret under its earlier name", async () => {
		expect((await load({ TURNSTILE_SECRET_KEY: "secret" })).isTurnstileEnabled()).toBe(true);
	});

	it("lets the variable override the built-in site key", async () => {
		expect((await load(KEYS)).turnstileSiteKey()).toBe("site");
	});
});

describe("verifyTurnstile", () => {
	it("accepts a token for this action on this site, and sends the client address", async () => {
		const fetchMock = answering(GOOD);
		const { verifyTurnstile } = await load(KEYS);

		expect(await verifyTurnstile("token", request)).toBe("ok");
		const sent = fetchMock.mock.calls[0][1].body;
		expect(sent.get("secret")).toBe("secret");
		expect(sent.get("response")).toBe("token");
		expect(sent.get("remoteip")).toBe("203.0.113.7");
	});

	it("accepts the www form of the site's own host", async () => {
		answering({ ...GOOD, hostname: "www.svetzamalo.cz" });
		const { verifyTurnstile } = await load(KEYS);
		expect(await verifyTurnstile("token", request)).toBe("ok");
	});

	it("refuses a token Cloudflare rejects", async () => {
		answering({ success: false, "error-codes": ["timeout-or-duplicate"] });
		const { verifyTurnstile } = await load(KEYS);
		expect(await verifyTurnstile("replayed", request)).toBe("failed");
	});

	it("refuses a genuine token solved on another site with the same key", async () => {
		answering({ ...GOOD, hostname: "evil.example" });
		const { verifyTurnstile } = await load(KEYS);
		expect(await verifyTurnstile("token", request)).toBe("failed");
	});

	it("refuses a genuine token issued for a different action", async () => {
		answering({ ...GOOD, action: "login" });
		const { verifyTurnstile } = await load(KEYS);
		expect(await verifyTurnstile("token", request)).toBe("failed");
	});

	it("honours TURNSTILE_HOSTNAMES over the default", async () => {
		answering({ ...GOOD, hostname: "shop.example.cz" });
		const { verifyTurnstile } = await load({ ...KEYS, TURNSTILE_HOSTNAMES: "shop.example.cz" });
		expect(await verifyTurnstile("token", request)).toBe("ok");

		answering(GOOD);
		expect(await verifyTurnstile("token", request)).toBe("failed");
	});

	it("refuses a missing token without asking Cloudflare", async () => {
		const fetchMock = answering(GOOD);
		const { verifyTurnstile } = await load(KEYS);

		expect(await verifyTurnstile(undefined, request)).toBe("failed");
		expect(await verifyTurnstile("  ", request)).toBe("failed");
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("reports an outage as unavailable, which the endpoint also refuses", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));
		const { verifyTurnstile } = await load(KEYS);
		expect(await verifyTurnstile("token", request)).toBe("unavailable");

		vi.stubGlobal("fetch", vi.fn(async () => new Response("oops", { status: 500 })));
		expect(await verifyTurnstile("token", request)).toBe("unavailable");
	});
});
