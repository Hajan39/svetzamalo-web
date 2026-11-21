import { describe, expect, it } from "vitest";
import { articleTypeLabel } from "./articleTypeLabel";

describe("articleTypeLabel", () => {
	it("translates known article types", () => {
		expect(articleTypeLabel("destination-guide", "cs")).toBe("Průvodce destinací");
		expect(articleTypeLabel("guide", "en")).toBe("Guide");
	});

	it("defaults a missing type to the destination guide label", () => {
		expect(articleTypeLabel(undefined, "cs")).toBe("Průvodce destinací");
	});

	it("falls back to the slug with spaces for unknown types", () => {
		expect(articleTypeLabel("travel-tips", "cs")).toBe("travel tips");
	});
});
