import type { SiteConfig } from "@/types";
import { normalizePaymentAmount } from "@/lib/bankTransfer";
import { translations, type TranslationLocale } from "@/i18n/translations";


function cleanValue(value: string | null | undefined, fallback: string) {
	return value?.trim() || fallback;
}

export function isFreeEbookEnabled(siteConfig: SiteConfig | null | undefined) {
	if (typeof siteConfig?.freeEbookAvailable === "boolean") {
		return siteConfig.freeEbookAvailable;
	}

	return Boolean(siteConfig?.ebookPdfUrl?.trim());
}

export function hasPaidEbookDownload(
	siteConfig: SiteConfig | null | undefined,
) {
	return Boolean(
		siteConfig?.paidEbookPdfUrl?.trim() || siteConfig?.paidEbookEpubUrl?.trim(),
	);
}

// External checkout (e.g. SimpleShop) that handles payment, invoicing and
// ebook delivery on its own. When set, none of the bank/gateway/download
// configuration is required for the paid book to be purchasable.
export function getExternalBuyUrl(siteConfig: SiteConfig | null | undefined) {
	return siteConfig?.bookBuyUrl?.trim() || undefined;
}

export function isPaidEbookEnabled(siteConfig: SiteConfig | null | undefined) {
	if (siteConfig?.bookAvailable === false) return false;
	if (getExternalBuyUrl(siteConfig)) return true;

	const hasBankAccount = Boolean(
		siteConfig?.bookBankAccountNumber?.trim() ||
			siteConfig?.bookBankIban?.trim(),
	);
	const hasAmount = Boolean(
		normalizePaymentAmount(
			siteConfig?.bookBankAmount || siteConfig?.bookPrice || "",
		),
	);

	return Boolean(
		hasPaidEbookDownload(siteConfig) &&
			siteConfig?.bookBankTransferEnabled &&
			hasBankAccount &&
			hasAmount,
	);
}

export function isBookPageEnabled(siteConfig: SiteConfig | null | undefined) {
	return isFreeEbookEnabled(siteConfig) || isPaidEbookEnabled(siteConfig);
}

// Book titles and descriptions live in the site translations, not in Sanity.
export function getFreeEbookTitle(locale: TranslationLocale = "cs") {
	return translations[locale].shared.books.freeTitle;
}

export function getFreeEbookDescription(locale: TranslationLocale = "cs") {
	return translations[locale].shared.books.freeDescription;
}

export function getPaidBookTitle(locale: TranslationLocale = "cs") {
	return translations[locale].shared.books.paidTitle;
}

export function getPaidBookDescription(locale: TranslationLocale = "cs") {
	return translations[locale].shared.books.paidDescription;
}

export function getBookPaymentMessage(
	siteConfig: SiteConfig | null | undefined,
) {
	return cleanValue(siteConfig?.bookBankMessage, getPaidBookTitle());
}
