import type {
	AffiliateLink,
	Article,
	Destination,
	SupportedLocale,
} from "@/types";
import { stegaClean } from "@sanity/client/stega";
import { cleanCmsCopy } from "@/lib/typography";
import { ARTICLE_COVER_FALLBACKS } from "../articleCoverFallbacks";
import {
	sanityPortableTextToHtml,
	replaceAffiliateKeywords,
	type AffiliateLinkForReplacement,
} from "./portableText";
import { loadQuery } from "./loadQuery";

export interface SanityFetchOptions {
	perspectiveCookie?: string;
}

interface SanityImage {
	asset?: {
		url?: string;
		metadata?: {
			dimensions?: {
				width?: number;
				height?: number;
			};
		};
	};
	alt?: string;
	caption?: string;
}

interface SanityContinent {
	name?: string;
	slug?: string;
}

interface SanityCountry {
	_id: string;
	_createdAt?: string;
	_updatedAt?: string;
	name: string;
	slug: string;
	locale?: SupportedLocale;
	cover?: SanityImage;
	intro?: unknown[];
	quickFacts?: {
		currency?: string;
		language?: string;
		timezone?: string;
		bestTime?: string;
		visa?: string;
		electricityPlug?: string;
		drivingSide?: string;
	};
	continent?: SanityContinent;
	seoTitle?: string;
	seoDescription?: string;
}

interface SanityArticle {
	_id: string;
	_createdAt?: string;
	_updatedAt?: string;
	title: string;
	slug: string;
	locale?: SupportedLocale;
	excerpt?: string;
	articleType?: string;
	cover?: SanityImage;
	content?: unknown[];
	relatedArticles?: SanityArticle[];
	country?: SanityCountry;
	seoTitle?: string;
	seoDescription?: string;
}

interface SanityAffiliateLink {
	_id: string;
	title: string;
	slug: string;
	destinationUrl: string;
	locale?: SupportedLocale;
	label?: string;
	description?: string;
	disclosureText?: string;
	relSponsored?: boolean;
	enabled?: boolean;
}

interface SanityAffiliateLinkForKeywords {
	slug: string;
	relSponsored?: boolean;
	replacementKeywords?: string[];
}

const ARTICLES_PAGE_SIZE = 12;
const ARTICLES_SEARCH_PAGE_SIZE = 100;
const contentProjection = `
  ...,
  _type == "articleImage" => {
    ...,
    asset->{url, metadata{dimensions}}
  },
  markDefs[]{
    ...,
    _type == "internalArticleLink" => {
      ...,
      "articleSlug": article->slug.current
    },
    _type == "affiliateLinkRef" => {
      ...,
      "affiliateSlug": affiliateLink->slug.current,
      "relSponsored": affiliateLink->relSponsored,
      "enabled": affiliateLink->enabled
    }
  }
`;

const imageProjection = `asset->{url, metadata{dimensions}}, alt, caption`;

const articleCardProjection = `
  _id,
  _createdAt,
  _updatedAt,
  title,
  "slug": slug.current,
  locale,
  excerpt,
  articleType,
  cover{${imageProjection}},
  country->{_id, name, "slug": slug.current, locale},
  seoTitle,
  seoDescription
`;

const countryProjection = `
  _id,
  _createdAt,
  _updatedAt,
  name,
  "slug": slug.current,
  locale,
  cover{${imageProjection}},
  quickFacts,
  continent->{name, "slug": slug.current},
  seoTitle,
  seoDescription
`;

// `intro` holds the whole destination guide (tens of thousands of characters and
// dozens of images), so only the guide page loads it, never lists or article pages.
const countryGuideProjection = `${countryProjection},
  intro[]{${contentProjection}}
`;

const articleProjection = `
  _id,
  _createdAt,
  _updatedAt,
  title,
  "slug": slug.current,
  locale,
  excerpt,
  articleType,
  cover{${imageProjection}},
  content[]{${contentProjection}},
  relatedArticles[]->{
    _id,
    _createdAt,
    _updatedAt,
    title,
    "slug": slug.current,
    locale,
    excerpt,
    articleType,
    cover{${imageProjection}},
    country->{_id, name, "slug": slug.current, locale}
  },
  country->{${countryProjection}},
  seoTitle,
  seoDescription
`;

function normalizeMedia(image?: SanityImage): Article["coverImage"] {
	const url = image?.asset?.url;
	if (!url) return undefined;

	return {
		src: url,
		alt: image.alt || "",
		width: image.asset?.metadata?.dimensions?.width,
		height: image.asset?.metadata?.dimensions?.height,
	};
}

function cleanString(value?: string): string | undefined {
	return value ? stegaClean(value) : value;
}

/**
 * For headlines, summaries and meta text: the same emoji and dash cleanup the
 * body copy gets in sanityPortableTextToHtml. Stega metadata is left in place,
 * so this is still safe to hand to the visual editing overlay.
 */
function cleanCopy(value?: string): string | undefined {
	return value ? cleanCmsCopy(value) : value;
}

function findFirstContentImage(content: unknown[] | undefined) {
	if (!Array.isArray(content)) return undefined;

	for (const block of content) {
		const item = block as { _type?: string } & SanityImage;
		if (item._type !== "articleImage") continue;

		const image = normalizeMedia(item);
		if (image) return image;
	}

	return undefined;
}

function shouldUseCoverFallback(cover: Article["coverImage"] | undefined) {
	return !cover;
}

function languagesFromQuickFacts(language?: string) {
	if (!language) return [];
	return language
		.split(/[,/]/)
		.map((item) => item.trim())
		.filter(Boolean);
}

function normalizeContinent(
	continent?: SanityContinent,
): Destination["continent"] {
	return (cleanString(continent?.slug) || "europe") as Destination["continent"];
}

function parseCurrencyFromQuickFacts(
	currency?: string,
): Destination["currency"] {
	if (!currency) return undefined;
	const line = currency.trim();
	if (!line) return undefined;

	const upper = line.toUpperCase();
	const isoFromParens = line.match(/\(([A-Z]{3})\)/)?.[1];
	const isoFromWord = line.match(/\b([A-Z]{3})\b/)?.[1];
	const inferredCode =
		isoFromParens ||
		isoFromWord ||
		(upper.includes("EURO") || line.includes("€") ? "EUR" : undefined) ||
		(upper.includes("DOLAR") || upper.includes("DOLLAR") || line.includes("$")
			? "USD"
			: undefined) ||
		(upper.includes("KORUNA") || upper.includes("CZK") || line.includes("Kč")
			? "CZK"
			: undefined) ||
		(upper.includes("LIBRA") || upper.includes("GBP") || line.includes("£")
			? "GBP"
			: undefined) ||
		(upper.includes("ZLOT") || upper.includes("PLN") || line.includes("zł")
			? "PLN"
			: undefined);

	if (!inferredCode) return undefined;

	const symbolFromParens = line.match(/\(([^)]+)\)/)?.[1];
	return {
		code: inferredCode,
		name: line,
		symbol: symbolFromParens || inferredCode,
		budgetPerDay: {
			budget: 50,
			midRange: 100,
			luxury: 200,
		},
	};
}

function normalizeDrivingSide(value?: string): string | undefined {
	if (!value) return undefined;
	const lower = value.toLowerCase();
	if (
		lower.includes("vlevo") ||
		lower.includes("left") ||
		lower.includes("levostr")
	)
		return "vlevo";
	if (
		lower.includes("vpravo") ||
		lower.includes("right") ||
		lower.includes("pravostr")
	)
		return "vpravo";
	return value;
}

function transformDestination(destination: SanityCountry): Destination {
	const heroImage = normalizeMedia(destination.cover);
	const introHtml = sanityPortableTextToHtml(destination.intro);
	const name = cleanCopy(cleanString(destination.name)) || destination.name;
	const metaDescription =
		cleanCopy(cleanString(destination.seoDescription)) ||
		introHtml
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 160) ||
		`${name} levně: rozpočet, doprava a praktické tipy z našich cest.`;

	return {
		id: destination._id,
		slug: cleanString(destination.slug) || destination.slug,
		name,
		continent: normalizeContinent(destination.continent),
		type: "country",
		languages: languagesFromQuickFacts(destination.quickFacts?.language),
		timezone: destination.quickFacts?.timezone,
		visaInfo: destination.quickFacts?.visa,
		bestTimeToVisit: destination.quickFacts?.bestTime,
		electricityPlug: destination.quickFacts?.electricityPlug,
		drivingSide: normalizeDrivingSide(destination.quickFacts?.drivingSide),
		heroImage: heroImage
			? { ...heroImage, alt: heroImage.alt || name }
			: undefined,
		introHtml: introHtml || undefined,
		updatedAt: destination._updatedAt,
		locale:
			(cleanString(destination.locale) as SupportedLocale | undefined) || "cs",
		currency: parseCurrencyFromQuickFacts(destination.quickFacts?.currency),
		seo: {
			metaTitle: cleanCopy(cleanString(destination.seoTitle)) || `${name} | Svět za málo`,
			metaDescription,
			keywords: [name, "levné cestování"],
		},
	};
}

function transformArticle(article: SanityArticle): Article {
	const intro = cleanCmsCopy(article.excerpt || "");
	const cover =
		normalizeMedia(article.cover) ?? findFirstContentImage(article.content);
	const slug = cleanString(article.slug) || article.slug;
	const title = cleanCmsCopy(article.title);
	const cleanTitle = cleanCopy(cleanString(article.title)) || title;
	const coverFallback = ARTICLE_COVER_FALLBACKS[slug];
	const resolvedCover = shouldUseCoverFallback(cover)
		? (coverFallback ?? cover)
		: cover;

	return {
		id: article._id,
		slug,
		title,
		intro,
		htmlContent: sanityPortableTextToHtml(article.content) || undefined,
		articleType: cleanString(article.articleType) || "destination-guide",
		destinationId: cleanString(article.country?.slug),
		countryName: article.country?.name,
		coverImage: resolvedCover
			? { ...resolvedCover, alt: resolvedCover.alt || title }
			: undefined,
		relatedArticles: article.relatedArticles
			?.map(transformArticle)
			.filter(Boolean),
		tags: [],
		publishedAt: article._createdAt,
		updatedAt: article._updatedAt,
		locale:
			(cleanString(article.locale) as SupportedLocale | undefined) || "cs",
		seo: {
			metaTitle:
				cleanCopy(cleanString(article.seoTitle)) || `${cleanTitle} | Svět za málo`,
			metaDescription:
				cleanCopy(cleanString(article.seoDescription)) ||
				cleanString(intro)?.slice(0, 160) ||
				"",
			keywords: [cleanTitle, "levné cestování"],
		},
	};
}

function transformAffiliateLink(link: SanityAffiliateLink): AffiliateLink {
	return {
		id: link._id,
		slug: cleanString(link.slug) || link.slug,
		title: cleanString(link.title) || link.title,
		destinationUrl: link.destinationUrl,
		locale: (cleanString(link.locale) as SupportedLocale | undefined) || "cs",
		label: cleanString(link.label),
		description: cleanString(link.description),
		disclosureText: cleanString(link.disclosureText),
		relSponsored: link.relSponsored ?? true,
		enabled: link.enabled ?? false,
	};
}

function mapSafely<TInput, TOutput>(
	items: TInput[],
	transform: (item: TInput) => TOutput,
	context: string,
): TOutput[] {
	const mapped: TOutput[] = [];
	for (const item of items) {
		try {
			mapped.push(transform(item));
		} catch (error) {
			console.warn(
				`Sanity transform failed (${context}), skipping record:`,
				error,
			);
		}
	}
	return mapped;
}

async function fetchEnabledAffiliateLinkKeywords(
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<AffiliateLinkForReplacement[]> {
	try {
		const { data } = await loadQuery<SanityAffiliateLinkForKeywords[]>({
			query: `*[_type == "affiliateLink" && enabled == true && count(replacementKeywords) > 0 && locale in [$locale, "cs"]]{
        "slug": slug.current,
        relSponsored,
        replacementKeywords
      }`,
			params: { locale },
			...options,
		});
		return (data ?? [])
			.filter((l) => l.slug && l.replacementKeywords?.length)
			.map((l) => ({
				slug: l.slug,
				keywords: (l.replacementKeywords ?? []).filter(Boolean),
				relSponsored: l.relSponsored ?? true,
			}));
	} catch {
		return [];
	}
}

function applyKeywordReplacement(
	articles: Article[],
	affiliateLinks: AffiliateLinkForReplacement[],
): Article[] {
	if (affiliateLinks.length === 0) return articles;
	for (const article of articles) {
		if (article.htmlContent) {
			article.htmlContent = replaceAffiliateKeywords(
				article.htmlContent,
				affiliateLinks,
			);
		}
	}
	return articles;
}

/** The evergreen how-to guides (articleType "Návod"), newest first. */
export async function fetchGuides(
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Article[]> {
	try {
		const { data } = await loadQuery<SanityArticle[]>({
			query: `*[_type == "article" && locale == $locale && articleType == "Návod"] | order(_createdAt desc){${articleCardProjection}}`,
			params: { locale },
			...options,
		});
		return mapSafely(data, transformArticle, "guides");
	} catch (error) {
		console.warn("Sanity fetch guides failed:", error);
		return [];
	}
}

export async function fetchLatestArticles(
	limit = 6,
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Article[]> {
	try {
		const { data } = await loadQuery<SanityArticle[]>({
			query: `*[_type == "article" && locale == $locale] | order(_createdAt desc)[0...$limit]{${articleCardProjection}}`,
			params: { locale, limit },
			...options,
		});
		return mapSafely(data, transformArticle, "latest articles");
	} catch (error) {
		console.warn("Sanity fetch latest articles failed:", error);
		return [];
	}
}

export async function fetchArticles(
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Article[]> {
	try {
		const [{ data }, affiliateLinks] = await Promise.all([
			loadQuery<SanityArticle[]>({
				query: `*[_type == "article" && locale == $locale] | order(_createdAt desc){${articleProjection}}`,
				params: { locale },
				...options,
			}),
			fetchEnabledAffiliateLinkKeywords(locale, options),
		]);
		const articles = mapSafely(data, transformArticle, "articles");
		return applyKeywordReplacement(articles, affiliateLinks);
	} catch (error) {
		console.warn("Sanity fetch articles failed:", error);
		return [];
	}
}

export async function fetchArticlesPage(
	page = 1,
	locale: SupportedLocale = "cs",
	pageSize = ARTICLES_PAGE_SIZE,
	options: SanityFetchOptions = {},
) {
	try {
		const start = Math.max(0, (page - 1) * pageSize);
		const end = start + pageSize;
		const { data: result } = await loadQuery<{
			articles: SanityArticle[];
			total: number;
		}>({
			query: `{
        "articles": *[_type == "article" && locale == $locale] | order(_createdAt desc)[$start...$end]{${articleCardProjection}},
        "total": count(*[_type == "article" && locale == $locale])
      }`,
			params: { locale, start, end },
			...options,
		});
		const articles = mapSafely(
			result.articles,
			transformArticle,
			"articles page",
		);
		const total = result.total ?? articles.length;
		return {
			articles,
			page,
			pageCount: Math.max(1, Math.ceil(total / pageSize)),
			total,
		};
	} catch (error) {
		console.warn("Sanity fetch articles page failed:", error);
		return { articles: [], page, pageCount: 1, total: 0 };
	}
}

export async function fetchArticleCount(
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<number> {
	try {
		const { data } = await loadQuery<number>({
			query: `count(*[_type == "article" && locale == $locale])`,
			params: { locale },
			...options,
		});
		return data ?? 0;
	} catch {
		return 0;
	}
}

export async function fetchArticleFilterMeta(
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<{ slug: string; articleType?: string; destinationId?: string }[]> {
	try {
		const { data } = await loadQuery<
			{ slug: string; articleType?: string; destinationId?: string }[]
		>({
			query: `*[_type == "article" && locale == $locale]{"slug": slug.current, articleType, "destinationId": country->slug.current}`,
			params: { locale },
			...options,
		});
		return data ?? [];
	} catch {
		return [];
	}
}

export async function fetchAllArticles(
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Article[]> {
	const total = await fetchArticleCount(locale, options);
	if (total === 0) return [];

	const pageCount = Math.ceil(total / ARTICLES_SEARCH_PAGE_SIZE);
	const pages = await Promise.all(
		Array.from({ length: pageCount }, (_, i) =>
			fetchArticlesPage(i + 1, locale, ARTICLES_SEARCH_PAGE_SIZE, options),
		),
	);

	const articlesBySlug = new Map<string, Article>();
	for (const result of pages) {
		for (const article of result.articles) {
			if (!articlesBySlug.has(article.slug)) {
				articlesBySlug.set(article.slug, article);
			}
		}
	}
	return Array.from(articlesBySlug.values());
}

export async function fetchArticleBySlug(
	slug: string,
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Article | null> {
	try {
		const [{ data }, affiliateLinks] = await Promise.all([
			loadQuery<SanityArticle | null>({
				query: `*[_type == "article" && slug.current == $slug && locale == $locale][0]{${articleProjection}}`,
				params: { slug, locale },
				...options,
			}),
			fetchEnabledAffiliateLinkKeywords(locale, options),
		]);
		if (!data) return null;
		const article = transformArticle(data);
		if (article.htmlContent && affiliateLinks.length > 0) {
			article.htmlContent = replaceAffiliateKeywords(
				article.htmlContent,
				affiliateLinks,
			);
		}
		return article;
	} catch (error) {
		console.warn("Sanity fetch article by slug failed:", error);
		return null;
	}
}

export async function fetchDestinations(
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Destination[]> {
	try {
		const { data } = await loadQuery<SanityCountry[]>({
			query: `*[_type == "country" && locale == $locale] | order(name asc){${countryProjection}}`,
			params: { locale },
			...options,
		});
		return mapSafely(data, transformDestination, "destinations");
	} catch (error) {
		console.warn("Sanity fetch destinations failed:", error);
		return [];
	}
}

export async function fetchDestinationBySlug(
	slug: string,
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Destination | null> {
	try {
		const { data } = await loadQuery<SanityCountry | null>({
			query: `*[_type == "country" && slug.current == $slug && locale == $locale][0]{${countryGuideProjection}}`,
			params: { slug, locale },
			...options,
		});
		return data ? transformDestination(data) : null;
	} catch (error) {
		console.warn("Sanity fetch destination by slug failed:", error);
		return null;
	}
}

export async function fetchAffiliateLinkBySlug(
	slug: string,
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<AffiliateLink | null> {
	try {
		const { data } = await loadQuery<SanityAffiliateLink | null>({
			query: `*[_type == "affiliateLink" && slug.current == $slug && enabled == true && locale in [$locale, "cs"]]{
        _id,
        title,
        "slug": slug.current,
        destinationUrl,
        locale,
        label,
        description,
        disclosureText,
        relSponsored,
        enabled,
        "priority": select(locale == $locale => 0, 1)
      } | order(priority asc)[0]`,
			params: { slug, locale },
			...options,
		});
		return data ? transformAffiliateLink(data) : null;
	} catch (error) {
		console.warn("Sanity fetch affiliate link failed:", error);
		return null;
	}
}

export async function fetchDestinationsByContinent(
	continent: string,
	locale: SupportedLocale = "cs",
	options: SanityFetchOptions = {},
): Promise<Destination[]> {
	try {
		const { data } = await loadQuery<SanityCountry[]>({
			query: `*[_type == "country" && locale == $locale && continent->slug.current == $continent] | order(name asc){${countryProjection}}`,
			params: { locale, continent },
			...options,
		});
		return mapSafely(data, transformDestination, "destinations by continent");
	} catch (error) {
		console.warn("Sanity fetch destinations by continent failed:", error);
		return [];
	}
}
