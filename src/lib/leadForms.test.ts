import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * /api/leads refuses a submission without a Turnstile token once the check is
 * on, and only the shared submit script can obtain one. A form that posts there
 * without it looks fine in review and is dead in production: that happened to
 * three of the four forms the day the check went live. This reads the templates
 * so a fifth form cannot repeat it.
 */
function templates(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return templates(path);
		return path.endsWith(".astro") ? [path] : [];
	});
}

const forms = templates("src").flatMap((path) => {
	const source = readFileSync(path, "utf8");
	return [...source.matchAll(/<form\b[^>]*action="\/api\/leads"[^>]*>[\s\S]*?<\/form>/g)].map(
		(match) => ({ path, html: match[0], opening: match[0].slice(0, match[0].indexOf(">") + 1) }),
	);
});

describe("forms that post to /api/leads", () => {
	it("are found at all, so this test cannot pass by matching nothing", () => {
		expect(forms.length).toBeGreaterThanOrEqual(4);
	});

	it.each(forms)("$path is submitted by the shared script", ({ opening }) => {
		expect(opening).toContain("data-lead-form");
	});

	it.each(forms)("$path carries the Turnstile guard", ({ html }) => {
		expect(html).toContain("<LeadFormGuard");
	});

	it.each(forms)("$path keeps its honeypot", ({ html }) => {
		expect(html).toContain("<HoneypotField");
	});
});
