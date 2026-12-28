/**
 * Turns "where, when, with which passport and through which airports" into a
 * preparation plan: documents, visas, transfers, what to wear, what to pack.
 *
 * Pure and data-driven on purpose. It decides nothing about entry rules
 * itself: the visa status comes from the Passport Index data, the remaining
 * facts are quoted from the Czech Ministry of Foreign Affairs, and where
 * neither says anything the plan says "check", never a guess.
 */

export type VisaStatus =
	| "visa free"
	| "visa on arrival"
	| "eta"
	| "e-visa"
	| "visa required"
	| "no admission";

export type VisaRule = [status: VisaStatus, days?: number];

export interface MinistryEntry {
	url: string;
	passport?: string;
	passportMonths?: number;
	/** The months are the ministry's advice, not an entry condition. */
	passportAdvice?: boolean;
	idCard?: string;
	/** The ID card sentence names the card as a way into the country. */
	idCardOk?: boolean;
	visa?: string;
	/** A form or registration to file before arrival. */
	form?: string;
	/** What must not be brought in or taken out. */
	customs?: string;
	vaccination?: string;
	transit?: string;
	/** Ministry sub-pages that exist for the country. */
	pages?: string[];
}

export interface Basics {
	/** ISO 4217 codes of the currencies in use. */
	cur?: string[];
	/** Official languages, as language codes. */
	lang?: string[];
	/** IANA time zones of the country. */
	tz?: string[];
}

export interface Climate {
	/** Mean temperature per month, January first, in °C. */
	t: number[];
	/** Precipitation per month in mm. */
	p: number[];
}

export interface TripData {
	passports: Record<string, Record<string, VisaRule>>;
	ministry: Record<string, MinistryEntry>;
	climate: Record<string, Climate>;
	basics?: Record<string, Basics>;
}

export interface TransitInput {
	country: string;
	/** Hours between flights; null when not known yet. */
	hours: number | null;
	/** Two bookings: bags are collected and the traveller enters the country. */
	separateTickets: boolean;
}

export interface TripInput {
	passport: string;
	destinations: string[];
	transits: TransitInput[];
	/** ISO dates, yyyy-mm-dd. */
	start: string;
	end: string;
	/** Optional passport expiry, yyyy-mm-dd. */
	passportExpiry?: string;
	luggage: "backpack" | "suitcase";
	kids: boolean;
}

/** Countries whose citizens move between each other on a national ID card. */
export const FREE_MOVEMENT = new Set([
	"AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT",
	"LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
	"IS", "LI", "NO", "CH",
]);

/** The ministry quotes are written for Czech citizens and shown only to them. */
export const MINISTRY_PASSPORT = "CZ";

export type Warmth = "freezing" | "cold" | "mild" | "warm" | "hot";
/**
 * "drier" is a month with real rain that is still below the country's own
 * average: the dry season of a wet climate, such as January in the Maldives.
 */
export type Rain = "dry" | "drier" | "showers" | "wet";

export interface WeatherPlan {
	/** Months of the trip, 1 to 12. */
	months: number[];
	minTemp: number;
	maxTemp: number;
	rainMm: number;
	warmth: Warmth;
	rain: Rain;
	/** The three driest months of the year in this country, in calendar order. */
	driest: number[];
}

export type DocumentNeed = "home" | "id-card" | "passport";
export type ValidityCheck = "ok" | "too-short" | "below-advice" | "expired" | "unknown";

export interface CountryPlan {
	country: string;
	document: DocumentNeed;
	visa: VisaRule | null;
	/** Trip longer than the stay the rule allows. */
	overstay: boolean;
	ministry: MinistryEntry | null;
	/** Months of validity the ministry mentions, when it mentions any. */
	passportMonths: number | null;
	/** The months come from a recommendation, not from a stated condition. */
	passportAdvice: boolean;
	/** A passport is the safe choice, but the ministry also names the ID card. */
	idCardMentioned: boolean;
	basics: Basics | null;
	validity: ValidityCheck;
	weather: WeatherPlan | null;
}

export type TransitWarning = "tight" | "tight-separate" | "long";

export interface TransitPlan {
	country: string;
	/** Entering the country (separate tickets) or staying airside. */
	enters: boolean;
	document: DocumentNeed;
	visa: VisaRule | null;
	ministry: MinistryEntry | null;
	warnings: TransitWarning[];
}

export interface ChecklistSection {
	id: string;
	items: string[];
}

export interface TripPlan {
	nights: number;
	countries: CountryPlan[];
	transits: TransitPlan[];
	/** The coldest and wettest the trip gets, across all destinations. */
	weather: WeatherPlan | null;
	checklist: ChecklistSection[];
	/** True when at least one stop needs a passport rather than an ID card. */
	needsPassport: boolean;
}

function parseDate(value: string): Date | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
	const date = new Date(`${value}T00:00:00Z`);
	return Number.isNaN(date.getTime()) ? null : date;
}

/** Calendar months the trip touches, in order, at most twelve. */
export function tripMonths(start: string, end: string): number[] {
	const from = parseDate(start);
	const to = parseDate(end) ?? from;
	if (!from || !to || to < from) return [];

	const months: number[] = [];
	const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
	while (cursor <= to && months.length < 12) {
		months.push(cursor.getUTCMonth() + 1);
		cursor.setUTCMonth(cursor.getUTCMonth() + 1);
	}
	return months;
}

export function tripNights(start: string, end: string): number {
	const from = parseDate(start);
	const to = parseDate(end);
	if (!from || !to || to < from) return 0;
	return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

export function warmthFor(temp: number): Warmth {
	if (temp < 3) return "freezing";
	if (temp < 12) return "cold";
	if (temp < 19) return "mild";
	if (temp < 26) return "warm";
	return "hot";
}

/**
 * Rain is judged against the country's own year, not only in millimetres:
 * 150 mm is the rainy season in Thailand and the dry one in the Maldives.
 */
export function rainFor(mm: number, year: number[] = []): Rain {
	if (mm < 60) return "dry";
	const known = year.filter(Number.isFinite);
	if (known.length < 12) return mm >= 150 ? "wet" : "showers";
	const mean = known.reduce((sum, value) => sum + value, 0) / known.length;
	const aboveUsual = mm >= mean * 0.9;
	if (mm >= 150 && aboveUsual) return "wet";
	if (Math.max(...known) >= 150 && !aboveUsual) return "drier";
	return "showers";
}

function driestMonths(year: number[]): number[] {
	return year
		.map((mm, index) => ({ mm, month: index + 1 }))
		.filter(({ mm }) => Number.isFinite(mm))
		.sort((a, b) => a.mm - b.mm || a.month - b.month)
		.slice(0, 3)
		.map(({ month }) => month)
		.sort((a, b) => a - b);
}

export function weatherFor(
	climate: Climate | undefined,
	months: number[],
): WeatherPlan | null {
	if (!climate || months.length === 0) return null;
	const temps = months.map((month) => climate.t[month - 1]);
	const rains = months.map((month) => climate.p[month - 1]);
	if (temps.some((value) => !Number.isFinite(value))) return null;

	const minTemp = Math.min(...temps);
	const rainMm = Math.max(...rains);
	return {
		months,
		minTemp,
		maxTemp: Math.max(...temps),
		rainMm,
		// Dress for the coldest month of the stay and the wettest one.
		warmth: warmthFor(minTemp),
		rain: rainFor(rainMm, climate.p),
		driest: driestMonths(climate.p),
	};
}

function documentFor(passport: string, country: string): DocumentNeed {
	if (passport === country) return "home";
	if (FREE_MOVEMENT.has(passport) && FREE_MOVEMENT.has(country)) return "id-card";
	return "passport";
}

function addMonths(date: Date, months: number): Date {
	const result = new Date(date);
	result.setUTCMonth(result.getUTCMonth() + months);
	return result;
}

/**
 * Whether the passport outlasts the trip by what the ministry mentions.
 * Countries count the period from entry, from departure or from the end of
 * the stay; measuring from the end of the trip is the strictest of the three,
 * so "ok" here is ok under any of them.
 */
function checkValidity(
	expiry: string | undefined,
	end: string,
	months: number | null,
	document: DocumentNeed,
): ValidityCheck {
	if (document !== "passport") return "unknown";
	const expires = expiry ? parseDate(expiry) : null;
	const leaves = parseDate(end);
	if (!expires || !leaves) return "unknown";
	if (expires < leaves) return "expired";
	if (months === null) return "unknown";
	return expires >= addMonths(leaves, months) ? "ok" : "too-short";
}

const WARMTH_ORDER: Warmth[] = ["freezing", "cold", "mild", "warm", "hot"];
const RAIN_ORDER: Rain[] = ["dry", "drier", "showers", "wet"];

function combineWeather(plans: (WeatherPlan | null)[]): WeatherPlan | null {
	const known = plans.filter((plan): plan is WeatherPlan => plan !== null);
	if (known.length === 0) return null;
	return {
		months: known[0].months,
		minTemp: Math.min(...known.map((plan) => plan.minTemp)),
		maxTemp: Math.max(...known.map((plan) => plan.maxTemp)),
		rainMm: Math.max(...known.map((plan) => plan.rainMm)),
		warmth: WARMTH_ORDER[Math.min(...known.map((plan) => WARMTH_ORDER.indexOf(plan.warmth)))],
		rain: RAIN_ORDER[Math.max(...known.map((plan) => RAIN_ORDER.indexOf(plan.rain)))],
		driest: known.length === 1 ? known[0].driest : [],
	};
}

function unique<T>(values: T[]): T[] {
	return [...new Set(values)];
}

function clothingItems(weather: WeatherPlan | null): string[] {
	if (!weather) return ["clothes-layers", "clothes-check-forecast"];

	const items: string[] = [];
	// A trip that spans cold and hot packs for both ends.
	const span = unique([weather.warmth, warmthFor(weather.maxTemp)]);

	if (span.includes("freezing")) {
		items.push("clothes-winter-jacket", "clothes-thermal", "clothes-hat-gloves", "clothes-winter-shoes");
	}
	if (span.includes("cold")) {
		items.push("clothes-warm-jacket", "clothes-sweater", "clothes-long-trousers", "clothes-closed-shoes");
	}
	if (span.includes("mild")) {
		items.push("clothes-light-jacket", "clothes-sweater", "clothes-long-trousers");
	}
	if (span.includes("warm")) {
		items.push("clothes-tshirts", "clothes-shorts", "clothes-evening-layer");
	}
	if (span.includes("hot")) {
		items.push("clothes-tshirts", "clothes-shorts", "clothes-sun-hat", "clothes-sandals", "clothes-swimwear");
	}

	if (weather.rain === "wet") items.push("clothes-rain-jacket", "clothes-pack-cover", "clothes-quick-dry");
	else if (weather.rain === "showers" || weather.rain === "drier") items.push("clothes-rain-jacket");

	if (weather.maxTemp >= 19) items.push("clothes-sunscreen", "clothes-sunglasses");
	return unique(items);
}

export function planTrip(input: TripInput, data: TripData): TripPlan {
	const months = tripMonths(input.start, input.end);
	const nights = tripNights(input.start, input.end);
	const rules = data.passports[input.passport] ?? {};
	const quoted = input.passport === MINISTRY_PASSPORT;
	const destinations = unique(input.destinations.filter(Boolean));

	const countries: CountryPlan[] = destinations.map((country) => {
		const document = documentFor(input.passport, country);
		const visa = document === "home" ? null : (rules[country] ?? null);
		const ministry = quoted && document !== "home" ? (data.ministry[country] ?? null) : null;
		const passportMonths = ministry?.passportMonths ?? null;
		const passportAdvice = Boolean(ministry?.passportAdvice);
		const allowed = visa?.[1];
		const validity = checkValidity(input.passportExpiry, input.end, passportMonths, document);

		return {
			country,
			document,
			visa,
			overstay: typeof allowed === "number" && nights > allowed,
			ministry,
			passportMonths,
			passportAdvice,
			idCardMentioned: document === "passport" && Boolean(ministry?.idCardOk),
			basics: data.basics?.[country] ?? null,
			validity: validity === "too-short" && passportAdvice ? "below-advice" : validity,
			weather: weatherFor(data.climate[country], months),
		};
	});

	const transits: TransitPlan[] = input.transits
		.filter((transit) => transit.country)
		.map((transit) => {
			const document = documentFor(input.passport, transit.country);
			const warnings: TransitWarning[] = [];
			if (transit.hours !== null) {
				if (transit.separateTickets && transit.hours < 3) warnings.push("tight-separate");
				else if (transit.hours < 1.5) warnings.push("tight");
				if (transit.hours >= 8) warnings.push("long");
			}
			return {
				country: transit.country,
				enters: transit.separateTickets,
				document,
				visa: document === "home" ? null : (rules[transit.country] ?? null),
				ministry:
					quoted && document !== "home" ? (data.ministry[transit.country] ?? null) : null,
				warnings,
			};
		});

	const stops = [...countries, ...transits];
	const needsPassport = stops.some((stop) => stop.document === "passport");
	const weather = combineWeather(countries.map((country) => country.weather));

	const documents = [
		needsPassport ? "doc-passport" : "doc-id-card",
		...(needsPassport ? ["doc-passport-copy"] : []),
		"doc-insurance",
		"doc-tickets",
		"doc-accommodation",
	];
	for (const stop of stops) {
		const status = stop.visa?.[0];
		if (status === "eta") documents.push(`doc-eta:${stop.country}`);
		if (status === "e-visa") documents.push(`doc-evisa:${stop.country}`);
		if (status === "visa required") documents.push(`doc-visa:${stop.country}`);
		if (status === "visa on arrival") documents.push(`doc-voa:${stop.country}`);
		if (stop.ministry?.form) documents.push(`doc-form:${stop.country}`);
	}
	if (input.kids) documents.push("doc-kids-passport", "doc-kids-consent");

	const health = ["health-kit", "health-medication"];
	if (stops.some((stop) => stop.ministry?.vaccination)) health.push("health-vaccination");
	if (weather && weather.maxTemp >= 22) health.push("health-repellent");

	const money = ["money-card", "money-cash", "money-limits"];
	const tech = ["tech-adapter", "tech-powerbank", "tech-offline-maps"];
	if (needsPassport) tech.push("tech-esim");

	const luggage =
		input.luggage === "backpack"
			? ["bag-backpack", "bag-daypack", "bag-lock", "bag-towel"]
			: ["bag-suitcase", "bag-daypack", "bag-scale"];
	if (input.kids) luggage.push("bag-kids-snacks", "bag-kids-entertainment");
	if (transits.length > 0) luggage.push("bag-carry-on-change");

	return {
		nights,
		countries,
		transits,
		weather,
		needsPassport,
		checklist: [
			{ id: "documents", items: unique(documents) },
			{ id: "clothes", items: clothingItems(weather) },
			{ id: "health", items: health },
			{ id: "money", items: money },
			{ id: "tech", items: tech },
			{ id: "luggage", items: luggage },
		],
	};
}

export interface TextPart {
	text: string;
	/** Set when the part is a web address that can be opened. */
	href?: string;
}

/**
 * Splits a quote into plain text and the web addresses in it, so the page can
 * show them as links. Only http(s) and www addresses count; the trailing full
 * stop or bracket of the sentence stays outside the link.
 */
export function splitLinks(text: string): TextPart[] {
	const parts: TextPart[] = [];
	const pattern = /(?:https?:\/\/|www\.)[^\s<>"]+/gi;
	let last = 0;
	for (const match of text.matchAll(pattern)) {
		const address = match[0].replace(/[.,;:!?)\]]+$/, "");
		const start = match.index ?? 0;
		if (!/\.[a-z]{2,}/i.test(address)) continue;
		if (start > last) parts.push({ text: text.slice(last, start) });
		parts.push({ text: address, href: /^https?:/i.test(address) ? address : `https://${address}` });
		last = start + address.length;
	}
	if (last < text.length) parts.push({ text: text.slice(last) });
	return parts;
}
