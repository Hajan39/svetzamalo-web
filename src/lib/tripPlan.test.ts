import { describe, expect, it } from "vitest";
import countries from "@/data/trip/countries.json";
import visa from "@/data/trip/visa.json";
import {
	planTrip,
	rainFor,
	splitLinks,
	tripMonths,
	tripNights,
	warmthFor,
	weatherFor,
	type TripData,
	type TripInput,
} from "./tripPlan";

const flat = (value: number) => Array.from({ length: 12 }, () => value);

const data: TripData = {
	passports: {
		CZ: {
			PE: ["visa free", 90],
			TH: ["visa free", 30],
			US: ["eta", 90],
			GB: ["eta", 180],
			IN: ["e-visa", 30],
			CN: ["visa required"],
			EG: ["visa on arrival", 30],
			DE: ["visa free"],
			NO: ["visa free"],
		},
		UA: { DE: ["visa free", 90] },
	},
	ministry: {
		PE: { url: "https://mzv.gov.cz/pe", passportMonths: 6, passport: "pas 6 měsíců" },
		TH: { url: "https://mzv.gov.cz/th", passportMonths: 6, vaccination: "očkovací průkaz" },
		US: { url: "https://mzv.gov.cz/us", transit: "I v případě tranzitu ESTA" },
		DE: { url: "https://mzv.gov.cz/de" },
	},
	climate: {
		PE: { t: [20, 20, 20, 20, 19, 19, 18, 19, 19, 20, 20, 20], p: flat(120) },
		TH: { t: flat(28), p: [10, 20, 40, 80, 180, 170, 180, 220, 260, 200, 60, 15] },
		NO: { t: [-6, -6, -2, 3, 8, 12, 14, 13, 9, 4, -1, -5], p: flat(80) },
		DE: { t: [1, 2, 5, 9, 13, 16, 18, 18, 14, 10, 5, 2], p: flat(60) },
	},
};

const trip = (input: Partial<TripInput>): TripInput => ({
	passport: "CZ",
	destinations: ["PE"],
	transits: [],
	start: "2027-07-01",
	end: "2027-07-15",
	luggage: "backpack",
	kids: false,
	...input,
});

const items = (plan: ReturnType<typeof planTrip>, section: string) =>
	plan.checklist.find((entry) => entry.id === section)?.items ?? [];

describe("dates", () => {
	it("lists every calendar month the trip touches", () => {
		expect(tripMonths("2027-07-01", "2027-07-15")).toEqual([7]);
		expect(tripMonths("2027-11-20", "2028-02-03")).toEqual([11, 12, 1, 2]);
	});

	it("refuses dates that make no trip", () => {
		expect(tripMonths("2027-07-15", "2027-07-01")).toEqual([]);
		expect(tripMonths("soon", "later")).toEqual([]);
		expect(tripNights("2027-07-15", "2027-07-01")).toBe(0);
	});

	it("counts nights", () => {
		expect(tripNights("2027-07-01", "2027-07-15")).toBe(14);
	});
});

describe("weather", () => {
	it("grades warmth and rain", () => {
		expect([-5, 5, 15, 22, 30].map(warmthFor)).toEqual(["freezing", "cold", "mild", "warm", "hot"]);
		expect([10, 80, 200].map((mm) => rainFor(mm))).toEqual(["dry", "showers", "wet"]);
	});

	it("judges rain against the country's own year", () => {
		// The Maldives: January is the dry season although 154 mm still falls.
		const maldives = [154, 98, 105, 150, 223, 178, 187, 192, 212, 261, 209, 217];
		expect(rainFor(maldives[0], maldives)).toBe("drier");
		expect(rainFor(maldives[1], maldives)).toBe("drier");
		expect(rainFor(maldives[9], maldives)).toBe("wet");
		// An evenly damp country has no dry season to speak of.
		const norway = [107, 84, 80, 60, 64, 81, 91, 106, 108, 121, 105, 116];
		expect(rainFor(norway[0], norway)).toBe("showers");
		// A dry month is dry whatever the rest of the year looks like.
		expect(rainFor(22, [22, 17, 46, 90, 191, 211, 221, 272, 262, 158, 73, 38])).toBe("dry");
	});

	it("names the driest months of the year", () => {
		const weather = weatherFor(
			{ t: flat(28), p: [154, 98, 105, 150, 223, 178, 187, 192, 212, 261, 209, 217] },
			[1],
		);
		expect(weather?.driest).toEqual([2, 3, 4]);
		expect(weather?.rain).toBe("drier");
	});

	it("dresses for the coldest and the wettest month of the stay", () => {
		const weather = weatherFor(data.climate.NO, [10, 11, 12]);
		expect(weather).toMatchObject({ minTemp: -5, maxTemp: 4, warmth: "freezing" });
	});

	it("says nothing when there is no climate data", () => {
		expect(weatherFor(undefined, [7])).toBeNull();
	});
});

describe("documents and visas", () => {
	it("needs a passport and no visa for a short stay in Peru", () => {
		const plan = planTrip(trip({}), data);
		expect(plan.needsPassport).toBe(true);
		expect(plan.countries[0]).toMatchObject({
			document: "passport",
			visa: ["visa free", 90],
			overstay: false,
			passportMonths: 6,
		});
		expect(items(plan, "documents")).toContain("doc-passport");
	});

	it("lets an EU citizen travel inside the EU and EEA on an ID card", () => {
		const plan = planTrip(trip({ destinations: ["DE", "NO"] }), data);
		expect(plan.needsPassport).toBe(false);
		expect(plan.countries.map((country) => country.document)).toEqual(["id-card", "id-card"]);
		expect(items(plan, "documents")).toContain("doc-id-card");
		expect(items(plan, "documents")).not.toContain("doc-passport");
	});

	it("does not extend the ID card rule to a passport from outside the EU", () => {
		const plan = planTrip(trip({ passport: "UA", destinations: ["DE"] }), data);
		expect(plan.countries[0].document).toBe("passport");
	});

	it("flags a stay longer than the rule allows", () => {
		const plan = planTrip(trip({ destinations: ["TH"], end: "2027-08-20" }), data);
		expect(plan.countries[0].overstay).toBe(true);
	});

	it("puts every authorisation that must be arranged on the checklist", () => {
		const plan = planTrip(trip({ destinations: ["US", "IN", "CN", "EG"] }), data);
		expect(items(plan, "documents")).toEqual(
			expect.arrayContaining(["doc-eta:US", "doc-evisa:IN", "doc-visa:CN", "doc-voa:EG"]),
		);
	});

	it("reports an unknown rule as unknown instead of guessing", () => {
		const plan = planTrip(trip({ destinations: ["ZZ"] }), data);
		expect(plan.countries[0]).toMatchObject({ visa: null, ministry: null, weather: null });
	});

	it("treats the home country as needing nothing", () => {
		const plan = planTrip(trip({ destinations: ["CZ"] }), data);
		expect(plan.countries[0]).toMatchObject({ document: "home", visa: null });
	});

	it("shows the ministry quotes only to Czech passport holders", () => {
		const plan = planTrip(trip({ passport: "UA", destinations: ["DE"] }), data);
		expect(plan.countries[0].ministry).toBeNull();
	});
});

describe("passport validity", () => {
	it("accepts a passport that outlasts the trip by the stated months", () => {
		const plan = planTrip(trip({ passportExpiry: "2028-03-01" }), data);
		expect(plan.countries[0].validity).toBe("ok");
	});

	it("rejects one that does not", () => {
		const plan = planTrip(trip({ passportExpiry: "2027-10-01" }), data);
		expect(plan.countries[0].validity).toBe("too-short");
	});

	it("rejects one that expires during the trip", () => {
		const plan = planTrip(trip({ passportExpiry: "2027-07-10" }), data);
		expect(plan.countries[0].validity).toBe("expired");
	});

	it("does not pass judgement without a stated requirement or an expiry date", () => {
		expect(planTrip(trip({}), data).countries[0].validity).toBe("unknown");
		expect(
			planTrip(trip({ destinations: ["US"], passportExpiry: "2030-01-01" }), data).countries[0].validity,
		).toBe("unknown");
	});
});

describe("transfers", () => {
	it("applies the transfer country's rule and quotes the ministry on transit", () => {
		const plan = planTrip(
			trip({ transits: [{ country: "US", hours: 4, separateTickets: false }] }),
			data,
		);
		expect(plan.transits[0]).toMatchObject({ country: "US", enters: false, visa: ["eta", 90] });
		expect(plan.transits[0].ministry?.transit).toContain("tranzitu");
		expect(items(plan, "documents")).toContain("doc-eta:US");
	});

	it("warns about a short connection", () => {
		const plan = planTrip(
			trip({ transits: [{ country: "DE", hours: 1, separateTickets: false }] }),
			data,
		);
		expect(plan.transits[0].warnings).toEqual(["tight"]);
	});

	it("is stricter when the flights are booked separately", () => {
		const plan = planTrip(
			trip({ transits: [{ country: "GB", hours: 2.5, separateTickets: true }] }),
			data,
		);
		expect(plan.transits[0]).toMatchObject({ enters: true, warnings: ["tight-separate"] });
	});

	it("points out a long layover and stays quiet when the length is unknown", () => {
		const long = planTrip(trip({ transits: [{ country: "DE", hours: 11, separateTickets: false }] }), data);
		const unknown = planTrip(trip({ transits: [{ country: "DE", hours: null, separateTickets: false }] }), data);
		expect(long.transits[0].warnings).toEqual(["long"]);
		expect(unknown.transits[0].warnings).toEqual([]);
	});

	it("needs a passport when only the transfer is outside the EU", () => {
		const plan = planTrip(
			trip({ destinations: ["DE"], transits: [{ country: "GB", hours: 3, separateTickets: false }] }),
			data,
		);
		expect(plan.needsPassport).toBe(true);
	});
});

describe("packing", () => {
	it("packs winter clothes for a freezing destination", () => {
		const plan = planTrip(trip({ destinations: ["NO"], start: "2027-01-05", end: "2027-01-12" }), data);
		expect(items(plan, "clothes")).toEqual(
			expect.arrayContaining(["clothes-winter-jacket", "clothes-thermal", "clothes-hat-gloves"]),
		);
		expect(items(plan, "clothes")).not.toContain("clothes-swimwear");
	});

	it("packs for heat and rain in the Thai monsoon", () => {
		const plan = planTrip(trip({ destinations: ["TH"], start: "2027-09-01", end: "2027-09-14" }), data);
		expect(items(plan, "clothes")).toEqual(
			expect.arrayContaining(["clothes-swimwear", "clothes-rain-jacket", "clothes-quick-dry"]),
		);
		expect(items(plan, "clothes")).not.toContain("clothes-winter-jacket");
		expect(items(plan, "health")).toEqual(expect.arrayContaining(["health-vaccination", "health-repellent"]));
	});

	it("packs for both ends when the trip combines cold and hot", () => {
		const plan = planTrip(trip({ destinations: ["NO", "TH"], start: "2027-01-05", end: "2027-01-25" }), data);
		expect(items(plan, "clothes")).toEqual(
			expect.arrayContaining(["clothes-winter-jacket", "clothes-swimwear"]),
		);
	});

	it("adds what children and each kind of luggage need", () => {
		const plan = planTrip(trip({ kids: true, luggage: "suitcase" }), data);
		expect(items(plan, "documents")).toContain("doc-kids-passport");
		expect(items(plan, "luggage")).toEqual(expect.arrayContaining(["bag-suitcase", "bag-kids-snacks"]));
		expect(items(plan, "luggage")).not.toContain("bag-backpack");
	});

	it("falls back to generic advice without climate data", () => {
		const plan = planTrip(trip({ destinations: ["ZZ"] }), data);
		expect(items(plan, "clothes")).toEqual(["clothes-layers", "clothes-check-forecast"]);
	});
});

describe("generated data", () => {
	const statuses = ["visa free", "visa on arrival", "eta", "e-visa", "visa required", "no admission"];

	it("has a recognised rule for every passport and destination", () => {
		for (const [passport, rules] of Object.entries(visa.passports)) {
			expect(Object.keys(rules).length, passport).toBeGreaterThan(190);
			for (const rule of Object.values(rules)) expect(statuses).toContain(rule[0]);
		}
		expect(Object.keys(visa.passports)).toContain("CZ");
	});

	it("has twelve months of climate for each country", () => {
		for (const [code, climate] of Object.entries(countries.climate)) {
			expect(climate.t, code).toHaveLength(12);
			expect(climate.p, code).toHaveLength(12);
		}
	});

	it("links every ministry entry to the ministry and keeps quotes short", () => {
		for (const [code, entry] of Object.entries(countries.ministry)) {
			expect(entry.url, code).toMatch(/^https:\/\/mzv\.gov\.cz\//);
			for (const field of ["passport", "idCard", "visa", "form", "customs", "vaccination", "transit"] as const) {
				const quote = (entry as Record<string, unknown>)[field];
				if (typeof quote === "string") expect(quote.length, `${code}.${field}`).toBeLessThanOrEqual(430);
			}
		}
	});

	const real = { passports: visa.passports, ...countries } as unknown as TripData;
	const rainIn = (country: string, month: number) =>
		weatherFor(real.climate[country], [month])?.rain;

	it("does not call a well known dry season rainy", () => {
		const drySeason: [string, number[]][] = [
			["MV", [1, 2, 3]],
			["TH", [12, 1, 2]],
			["ID", [7, 8]],
			["PH", [2, 3]],
			["LK", [2]],
			["VN", [1, 2]],
			["KE", [1, 7]],
			["TZ", [7, 8]],
			["CU", [1, 2]],
			["DO", [2, 3]],
			["CR", [2, 3]],
			["MX", [2]],
			["SC", [7]],
			["IN", [1, 2]],
		];
		for (const [country, months] of drySeason) {
			for (const month of months) expect(rainIn(country, month), `${country} ${month}`).not.toBe("wet");
		}
	});

	it("still warns in a well known rainy season", () => {
		const rainy: [string, number][] = [
			["MV", 10],
			["TH", 9],
			["IN", 7],
			["VN", 8],
			["PH", 8],
			["MU", 2],
			["SC", 1],
			["CR", 10],
		];
		for (const [country, month] of rainy) expect(rainIn(country, month), `${country} ${month}`).toBe("wet");
	});

	it("carries the basics for common destinations", () => {
		expect(real.basics?.MV).toMatchObject({ cur: ["MVR"], tz: ["Indian/Maldives"] });
		expect(real.basics?.TH?.cur).toEqual(["THB"]);
		expect(real.basics?.US?.tz?.length).toBeGreaterThan(3);
	});

	it("plans the Maldives in January the way the sources say", () => {
		const plan = planTrip(
			trip({ destinations: ["MV"], start: "2027-01-10", end: "2027-01-20", transits: [] }),
			real,
		);
		const maldives = plan.countries[0];
		expect(maldives.document).toBe("passport");
		expect(maldives.visa).toEqual(["visa on arrival", 30]);
		expect(maldives.passportMonths).toBe(1);
		expect(maldives.weather?.rain).toBe("drier");
		expect(maldives.ministry?.form).toContain("IMUGA");
		expect(maldives.ministry?.customs).toContain("alkohol");
		expect(plan.checklist.find((group) => group.id === "documents")?.items).toContain("doc-form:MV");
	});

	it("mentions the ID card where the ministry names it outside the EU", () => {
		const plan = planTrip(trip({ destinations: ["AL", "GB", "TR"], transits: [] }), real);
		expect(plan.countries.map((country) => country.idCardMentioned)).toEqual([true, false, false]);
		expect(plan.needsPassport).toBe(true);
	});

	it("treats a recommended validity as advice", () => {
		const plan = planTrip(
			trip({
				destinations: ["JP"],
				start: "2027-03-01",
				end: "2027-03-15",
				passportExpiry: "2027-04-01",
				transits: [],
			}),
			real,
		);
		expect(plan.countries[0].passportAdvice).toBe(true);
		expect(plan.countries[0].validity).toBe("below-advice");
	});

	it("works end to end on the real data", () => {
		const plan = planTrip(
			trip({ transits: [{ country: "US", hours: 3, separateTickets: false }] }),
			{ passports: visa.passports, ...countries } as unknown as TripData,
		);
		expect(plan.countries[0].visa?.[0]).toBeTruthy();
		expect(plan.countries[0].ministry?.url).toContain("peru");
		expect(plan.countries[0].weather).not.toBeNull();
	});
});

describe("links in quotes", () => {
	it("turns written out addresses into links and keeps the rest as text", () => {
		expect(splitLinks("Vyplň formulář, viz: https://imuga.immigration.gov.mv/ nebo www.eta.gov.lk.")).toEqual([
			{ text: "Vyplň formulář, viz: " },
			{ text: "https://imuga.immigration.gov.mv/", href: "https://imuga.immigration.gov.mv/" },
			{ text: " nebo " },
			{ text: "www.eta.gov.lk", href: "https://www.eta.gov.lk" },
			{ text: "." },
		]);
	});

	it("leaves text without an address alone and never links another scheme", () => {
		expect(splitLinks("Pas platný 6 měsíců.")).toEqual([{ text: "Pas platný 6 měsíců." }]);
		expect(splitLinks("javascript:alert(1) a mailto:a@b.cz").every((part) => !part.href)).toBe(true);
	});
});
