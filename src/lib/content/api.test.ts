import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ sanity: null as Record<string, unknown> | null }));

// Only the site config is under test; the article queries are re-exported as is.
vi.mock("@/lib/sanity/api", () => ({
	fetchLatestArticles: async () => null,
	fetchGuides: async () => null,
	fetchArticles: async () => null,
	fetchArticlesPage: async () => null,
	fetchAllArticles: async () => null,
	fetchArticleCount: async () => null,
	fetchArticleFilterMeta: async () => null,
	fetchArticleBySlug: async () => null,
	fetchDestinations: async () => null,
	fetchDestinationBySlug: async () => null,
	fetchDestinationsByContinent: async () => null,
	fetchAffiliateLinkBySlug: async () => null,
}));
vi.mock("@/lib/sanity/siteConfig", () => ({
	fetchSiteConfig: async () => state.sanity,
}));

const { fetchSiteConfig } = await import("./api");
const { envSiteConfig } = await import("@/lib/envSiteConfig");

beforeEach(() => {
	state.sanity = null;
});

describe("fetchSiteConfig", () => {
	it("runs off the environment when Sanity has no Site config", async () => {
		expect(await fetchSiteConfig()).toEqual(envSiteConfig());
	});

	it("takes the shop settings from Sanity", async () => {
		const methods = [{ code: "cpost_address", label: "Česká pošta", priceCzk: 129 }];
		state.sanity = { shopEnabled: true, shippingFreeOverCzk: 2000, shippingMethods: methods };

		expect(await fetchSiteConfig()).toMatchObject({
			shopEnabled: true,
			shippingFreeOverCzk: 2000,
			shippingMethods: methods,
		});
	});

	it("keeps the book on sale when the Sanity document has no book fields", async () => {
		// What a document created only to set up shipping looks like.
		state.sanity = {
			shopEnabled: true,
			shippingMethods: [],
			bookAvailable: undefined,
			freeEbookAvailable: undefined,
			bookPrice: undefined,
		};
		const base = envSiteConfig();
		const config = await fetchSiteConfig();

		expect(config.bookAvailable).toBe(true);
		expect(config.bookPrice).toBe(base.bookPrice);
		expect(config.freeEbookAvailable).toBe(base.freeEbookAvailable);
		expect(config.bookBankTransferEnabled).toBe(base.bookBankTransferEnabled);
		expect(config.bookGatewayEnabled).toBe(base.bookGatewayEnabled);
	});

	it("does not let the Sanity document switch the book off", async () => {
		state.sanity = { bookAvailable: false, freeEbookAvailable: false, bookPrice: "1 Kč" };
		const config = await fetchSiteConfig();

		expect(config.bookAvailable).toBe(true);
		expect(config.bookPrice).toBe(envSiteConfig().bookPrice);
	});
});
