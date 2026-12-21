import type { SupportedLocale } from "@/types";
import * as sanityApi from "@/lib/sanity/api";
import * as sanitySiteConfig from "@/lib/sanity/siteConfig";
import { envSiteConfig } from "@/lib/envSiteConfig";

export const fetchLatestArticles = sanityApi.fetchLatestArticles;
export const fetchGuides = sanityApi.fetchGuides;
export const fetchArticles = sanityApi.fetchArticles;
export const fetchArticlesPage = sanityApi.fetchArticlesPage;
export const fetchAllArticles = sanityApi.fetchAllArticles;
export const fetchArticleCount = sanityApi.fetchArticleCount;
export const fetchArticleFilterMeta = sanityApi.fetchArticleFilterMeta;
export const fetchArticleBySlug = sanityApi.fetchArticleBySlug;
export const fetchDestinations = sanityApi.fetchDestinations;
export const fetchDestinationBySlug = sanityApi.fetchDestinationBySlug;
export const fetchDestinationsByContinent =
	sanityApi.fetchDestinationsByContinent;
export const fetchAffiliateLinkBySlug = sanityApi.fetchAffiliateLinkBySlug;

/**
 * The book, the free ebook and the payment details run off environment
 * variables. The Site config document in Sanity adds only what the goods shop
 * needs: whether it is open, the shipping methods and the free shipping
 * threshold.
 *
 * It is an overlay on purpose. The document used to replace the whole
 * configuration, so creating it just to set up shipping would have switched
 * the book off, because none of the book fields in it were filled in.
 */
export async function fetchSiteConfig(locale: SupportedLocale = "cs") {
	const base = envSiteConfig();
	const fromSanity = await sanitySiteConfig.fetchSiteConfig(locale);
	if (!fromSanity) return base;

	return {
		...base,
		shopEnabled: fromSanity.shopEnabled,
		shippingFreeOverCzk: fromSanity.shippingFreeOverCzk,
		shippingMethods: fromSanity.shippingMethods,
	};
}
