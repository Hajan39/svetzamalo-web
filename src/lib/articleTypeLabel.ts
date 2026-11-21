import type { SupportedLocale } from "@/types";

// articleType is a free-form slug in Sanity; the common ones get a readable
// label so English slugs like "destination-guide" never reach Czech readers.
const LABELS: Record<string, Record<SupportedLocale, string>> = {
	"destination-guide": { cs: "Průvodce destinací", en: "Destination guide" },
	guide: { cs: "Návod", en: "Guide" },
};

export function articleTypeLabel(
	type: string | undefined | null,
	locale: SupportedLocale,
): string {
	const key = (type || "destination-guide").trim();
	return LABELS[key]?.[locale] ?? key.replace(/-/g, " ");
}
