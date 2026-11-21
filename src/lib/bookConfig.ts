import type { SiteConfig } from "@/types";
import { normalizePaymentAmount } from "@/lib/bankTransfer";

export const DEFAULT_FREE_EBOOK_TITLE = "10 nejdražších cestovatelských chyb";
export const DEFAULT_FREE_EBOOK_DESCRIPTION =
	"Sepsali jsme deset chyb, které nás na cestách stály nejvíc peněz: letenky, spaní, doprava, jídlo, směna peněz, data v mobilu i turistické pasti. Krátké čtení na jeden večer, které ti pošleme zdarma.";
export const DEFAULT_PAID_BOOK_TITLE = "Kompletní cestovatelský průvodce";
export const DEFAULT_PAID_BOOK_DESCRIPTION =
	"Deset let cestujeme po světě a skoro každou chybu jsme si nejdřív zkusili sami. V téhle knize je všechno, co jsme se při tom naučili. Ať to máš jednodušší než my.";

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

export function getFreeEbookTitle(siteConfig: SiteConfig | null | undefined) {
	return cleanValue(siteConfig?.freeEbookTitle, DEFAULT_FREE_EBOOK_TITLE);
}

export function getFreeEbookDescription(
	siteConfig: SiteConfig | null | undefined,
) {
	return cleanValue(
		siteConfig?.freeEbookDescription,
		DEFAULT_FREE_EBOOK_DESCRIPTION,
	);
}

export function getPaidBookTitle(siteConfig: SiteConfig | null | undefined) {
	return cleanValue(siteConfig?.bookTitle, DEFAULT_PAID_BOOK_TITLE);
}

export function getPaidBookDescription(
	siteConfig: SiteConfig | null | undefined,
) {
	return cleanValue(siteConfig?.bookDescription, DEFAULT_PAID_BOOK_DESCRIPTION);
}

export function getBookPaymentMessage(
	siteConfig: SiteConfig | null | undefined,
) {
	return cleanValue(siteConfig?.bookBankMessage, getPaidBookTitle(siteConfig));
}
