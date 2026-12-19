import type { APIRoute } from "astro";
import { db, isDbConfigured, recordDownload } from "@/lib/db";
import { SAMPLE_CHAPTER_URL } from "@/lib/mail";
import { withSchema } from "@/lib/schemaGuard";
import { SHOP } from "@/lib/shopConfig";
import { isLikelyBot } from "@/lib/spamGuard";

/**
 * Marks the lead behind a download link as confirmed and says which file it
 * was promised. Opening the link is the only evidence that the address belongs
 * to someone who wanted the mail, and the follow-up sequence waits for it.
 */
async function confirmLead(token: string): Promise<string | null> {
	try {
		const rows = (await withSchema(() => db()`
			UPDATE shop_leads
			SET confirmed_at = COALESCE(confirmed_at, now())
			WHERE unsubscribe_token = ${token}
			RETURNING lead_type
		`)) as unknown as { lead_type: string }[];
		return rows[0]?.lead_type ?? null;
	} catch (error) {
		console.warn("[ebook/free] lead not confirmed:", error);
		return null;
	}
}

/**
 * Counts a free ebook download, then hands the visitor on to the file itself.
 *
 * The file stays wherever it lives (public/ or external storage); this only
 * adds a hop so the download can be counted. Counting must never be a reason
 * the reader does not get the book, so a failed insert is logged and ignored.
 */
export const GET: APIRoute = async ({ redirect, request, url }) => {
	if (!SHOP.freeEbookUrl) {
		return new Response("Free ebook is not configured", { status: 503 });
	}

	// Skipped for crawlers: a mail scanner prefetching the link must neither
	// wake the database nor confirm an address on its owner's behalf.
	const human = isDbConfigured() && !isLikelyBot(request);
	const token = url.searchParams.get("l")?.trim().slice(0, 100);

	let leadType: string | null = null;
	if (human && token) leadType = await confirmLead(token);
	if (human) recordDownload("free").catch(() => {});

	return redirect(
		leadType === "sample" ? SAMPLE_CHAPTER_URL : SHOP.freeEbookUrl,
		302,
	);
};
