import type { ClientPerspective, QueryParams } from "@sanity/client";
import { sanityClient } from "sanity:client";

const token = import.meta.env.SANITY_API_READ_TOKEN || import.meta.env.SANITY_API_TOKEN;
// Local review of unpublished content: the dev server shows drafts on every page.
// Needs a token; without one the flag is ignored and the site reads published content.
const previewDrafts =
	import.meta.env.DEV && import.meta.env.SANITY_PREVIEW_DRAFTS === "true" && Boolean(token);

function parsePerspective(raw: string | undefined): ClientPerspective | undefined {
	if (!raw) return undefined;
	const decoded = decodeURIComponent(raw);
	if (decoded.startsWith("[")) {
		try {
			return JSON.parse(decoded) as ClientPerspective;
		} catch {
			return undefined;
		}
	}
	return decoded as ClientPerspective;
}

export async function loadQuery<QueryResponse>({
	query,
	params,
	perspectiveCookie,
}: {
	query: string;
	params?: QueryParams;
	perspectiveCookie?: string;
}) {
	const visualEditing = Boolean(perspectiveCookie);
	const draftMode = visualEditing || previewDrafts;

	if (draftMode && !token) {
		throw new Error("SANITY_API_READ_TOKEN or SANITY_API_TOKEN is required to read drafts.");
	}

	const perspective: ClientPerspective = visualEditing
		? parsePerspective(perspectiveCookie) ?? "drafts"
		: previewDrafts
			? "previewDrafts" // older name of "drafts"; accepted by every API version
			: "published";
	const { result, resultSourceMap } = await sanityClient.fetch<QueryResponse>(
		query,
		params ?? {},
		{
			filterResponse: false,
			// Published content goes through Sanity's CDN; drafts must not be cached.
			useCdn: !draftMode,
			perspective,
			resultSourceMap: visualEditing ? "withKeyArraySelector" : false,
			stega: visualEditing,
			...(token ? { token } : {}),
		},
	);

	return {
		data: result,
		sourceMap: resultSourceMap,
		perspective,
	};
}