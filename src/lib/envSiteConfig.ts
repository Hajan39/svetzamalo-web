import type { SiteConfig } from "@/types";
import { getFreeEbookTitle, getPaidBookTitle } from "./bookConfig";
import {
	isBankTransferLive,
	isComgateLive,
	isFreeEbookLive,
	SHOP,
} from "./shopConfig";

/**
 * Presents the env-based shop settings in the shape the pages already consume.
 *
 * Site config used to come from Strapi, which is gone. Rather than making every
 * page aware of the new config module, this adapter keeps the existing
 * SiteConfig contract so availability helpers in bookConfig.ts and
 * paymentGateway.ts keep working unchanged.
 */
export function envSiteConfig(): SiteConfig {
	return {
		siteName: "Svět za málo",
		siteEmail: SHOP.contactEmail,

		freeEbookAvailable: isFreeEbookLive(),
		ebookPdfUrl: SHOP.freeEbookDownloadUrl,
		// Covers are the first page of each PDF, rendered to public/images/book/.
		freeEbookCover: {
			src: "/images/book/obalka-10-chyb.webp",
			alt: `Obálka ebooku ${getFreeEbookTitle()}`,
			width: 600,
			height: 849,
		},

		bookAvailable: true,
		bookPrice: `${SHOP.priceCzk} Kč`,
		bookCover: {
			src: "/images/book/obalka-pruvodce.webp",
			alt: `Obálka knihy ${getPaidBookTitle()}`,
			width: 600,
			height: 849,
		},
		paidEbookPdfUrl: SHOP.paidBookFileUrl || undefined,

		bookBankTransferEnabled: isBankTransferLive(),
		bookBankAccountName: SHOP.bankAccountName,
		bookBankAccountNumber: SHOP.bankAccount || undefined,
		bookBankCode: SHOP.bankCode || undefined,
		bookBankIban: SHOP.bankIban || undefined,
		bookBankBic: SHOP.bankBic || undefined,
		bookBankAmount: String(SHOP.priceCzk),
		bookBankCurrency: "CZK",
		bookBankContactEmail: SHOP.contactEmail,

		bookGatewayEnabled: isComgateLive(),
		bookGatewayProvider: "comgate",
		bookGatewayTestMode: SHOP.comgateTest,

		enableAnalytics: true,
		enableAds: false,
	};
}
