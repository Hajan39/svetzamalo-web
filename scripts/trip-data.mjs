// Rebuilds the data behind /priprava-na-cestu.
//
//   NODE_USE_ENV_PROXY=1 node scripts/trip-data.mjs
//
// Three public sources, each credited on the page:
//   1. Passport Index Data (MIT), visa requirement per passport and destination.
//   2. The Czech Ministry of Foreign Affairs country pages, quoted verbatim and
//      linked. Nothing here interprets them beyond reading a number of months
//      out of the sentence that is shown next to it.
//   3. World Bank Climate Change Knowledge Portal (CC BY 4.0), monthly mean
//      temperature and precipitation per country, 1991 to 2020.
//
// Set TRIP_CACHE=<dir> to keep downloaded pages between runs.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const VISA_BASE = "https://raw.githubusercontent.com/imorte/passport-index-data/main";
const MZV = "https://mzv.gov.cz";
const CLIMATE_URL =
	"https://cckpapi.worldbank.org/cckp/v1/cru-x0.5_climatology_tas,pr_climatology_monthly_1991-2020_mean_historical_cru_ts4.07_mean/all_countries?_format=json";

/** Passports offered on the page. The ministry quotes apply to CZ only. */
const PASSPORTS = ["CZ", "SK", "PL", "DE", "AT", "HU", "UA"];
const CONTINENTS = [
	"afrika",
	"asie",
	"australie_a_oceanie",
	"blizky_vychod",
	"evropa",
	"jizni_amerika",
	"severni_amerika",
	"stredni_amerika",
];
const OUT = path.resolve("src/data/trip");
const CACHE = process.env.TRIP_CACHE;

async function get(url) {
	const file = CACHE
		? path.join(CACHE, createHash("sha1").update(url).digest("hex"))
		: null;
	if (file) {
		try {
			return await readFile(file, "utf8");
		} catch {}
	}
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(40_000) });
			if (!response.ok) throw new Error(`${response.status} ${url}`);
			const body = await response.text();
			if (file) {
				await mkdir(CACHE, { recursive: true });
				await writeFile(file, body);
			}
			return body;
		} catch (error) {
			if (attempt >= 3) throw error;
			await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
		}
	}
}

async function pool(items, size, work) {
	const results = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: size }, async () => {
			while (next < items.length) {
				const index = next++;
				results[index] = await work(items[index], index);
			}
		}),
	);
	return results;
}

// --- text helpers ---------------------------------------------------------

const ENTITIES = {
	amp: "&", nbsp: " ", quot: '"', lt: "<", gt: ">", ndash: "-", mdash: "-", hellip: "...",
	bdquo: '"', ldquo: '"', rdquo: '"', sbquo: "'", lsquo: "'", rsquo: "'", laquo: '"', raquo: '"',
};

// Section headings that end up glued to the first sentence of a paragraph.
const HEADINGS =
	/^(?:Víza - režim vstupu|CESTOVNÍ DOKLADY|Cestovní doklady|Turistick[áé] víz(?:um|a)|Tranzitní víza|Doklady|Víza|VÍZA|Vstupní formality|Bezvízový styk)\s+(?=[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ])/;
const BOILERPLATE = /(doporučuje českým občanům, aby si před cestou ověřili|diplomatick\S+ (?:a|,) služební|služební pasy)/i;

function pageText(html) {
	const stripped = html
		.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
		.replace(/<[^>]+>/g, "\n")
		.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
		.replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match)
		.replace(/[ \t\u00a0]+/g, " ");
	const start = stripped.indexOf("se podmínky pro vstup a pobyt nezměnily");
	const end = stripped.search(/(zdroj: databáze|převzato z databáze)/);
	if (start < 0) return "";
	return stripped
		.slice(start + "se podmínky pro vstup a pobyt nezměnily".length, end > start ? end : undefined)
		.replace(/\s*\n\s*/g, " ")
		.replace(/\s+([,.;:])/g, "$1")
		.trim();
}

function countryName(html) {
	const match = html.match(/<title>([^<]*)<\/title>/i);
	// "Doklady | Peru | ..." style titles vary; the breadcrumb is steadier.
	const crumb = html.match(/encyklopedie_statu\/[a-z_]+\/[^/"]+\/index\.html"[^>]*>([^<]+)</);
	return (crumb?.[1] || match?.[1] || "").trim();
}

function sentences(text) {
	return text
		.split(/(?<=[.!?])\s+(?=[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ])/)
		.map((sentence) => sentence.trim().replace(HEADINGS, ""))
		.filter((sentence) => sentence.length > 25 && !BOILERPLATE.test(sentence));
}

function clip(text, max) {
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	return `${cut.slice(0, cut.lastIndexOf(" "))} (...)`;
}

const NUMBER_WORDS = {
	jeden: 1, jednoho: 1, dva: 2, dvou: 2, tři: 3, tří: 3, čtyři: 4, pět: 5, pěti: 5,
	šest: 6, šesti: 6, dvanáct: 12,
};

/** Reads "6 měsíců" or "šest měsíců" out of the sentence that will be shown. */
function monthsIn(sentence) {
	const match = sentence
		.toLowerCase()
		.match(/(\d{1,2}|jeden|jednoho|dva|dvou|tři|tří|čtyři|pět|pěti|šest|šesti|dvanáct)\s*(?:\(\d+\)\s*)?měsíc/);
	if (!match) return null;
	const value = /^\d/.test(match[1]) ? Number(match[1]) : NUMBER_WORDS[match[1]];
	return value >= 1 && value <= 12 ? value : null;
}

function norm(name) {
	return name
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z]+/g, " ")
		.trim();
}

// Names the ministry uses that differ from the CLDR Czech names.
const ALIASES = {
	"usa": "US", "spojene staty americke": "US", "velka britanie": "GB", "spojene kralovstvi": "GB",
	"rusko": "RU", "jizni korea": "KR", "korejska republika": "KR", "severni korea": "KP", "kldr": "KP",
	"cina": "CN", "tchaj wan": "TW", "cesko": "CZ", "svaty stolec": "VA", "vatikan": "VA",
	"spojene arabske emiraty": "AE", "myanmar barma": "MM", "myanmar": "MM", "barma": "MM",
	"pobrezi slonoviny": "CI", "kapverdy": "CV", "kongo": "CG", "konzska republika": "CG",
	"konzska demokraticka republika": "CD", "demokraticka republika kongo": "CD", "kongo dem rep": "CD",
	"svazijsko": "SZ", "eswatini": "SZ", "severni makedonie": "MK", "makedonie": "MK",
	"moldavsko": "MD", "belorusko": "BY", "laos": "LA", "vietnam": "VN", "syrie": "SY", "iran": "IR",
	"brunej": "BN", "brunej darussalam": "BN", "vychodni timor": "TL", "mikronesie": "FM",
	"svaty tomas a princuv ostrov": "ST", "svaty krystof a nevis": "KN", "svata lucie": "LC",
	"svaty vincenc a grenadiny": "VC", "trinidad a tobago": "TT", "antigua a barbuda": "AG",
	"bosna a hercegovina": "BA", "palestina": "PS", "palestinska autonomni uzemi": "PS",
	"gambie": "GM", "guinea bissau": "GW", "rovnikova guinea": "GQ", "papua nova guinea": "PG",
	"salomounovy ostrovy": "SB", "marshallovy ostrovy": "MH", "komory": "KM", "kosovo": "XK",
	"turecko": "TR", "nizozemsko": "NL", "holandsko": "NL", "sri lanka": "LK", "bahamy": "BS",
	"dominikanska republika": "DO", "stredoafricka republika": "CF", "jihoafricka republika": "ZA",
	"jizni afrika": "ZA", "jihosudanska republika": "SS", "svaty tomas a princuv": "ST",
	"hongkong": "HK", "korejska lidove": "KP", "macao": "MO", "jizni sudan": "SS", "tanzanie": "TZ", "kyrgyzstan": "KG", "kyrgyzie": "KG",
};

// --- build ----------------------------------------------------------------

async function buildVisa() {
	const all = JSON.parse(await get(`${VISA_BASE}/passport-index.json`));
	const readme = await get(`${VISA_BASE}/README.md`);
	const updated = readme.match(/Last updated: \*\*([^*]+)\*\*/)?.[1] ?? "";
	const visa = {};
	for (const passport of PASSPORTS) {
		visa[passport] = {};
		for (const [destination, rule] of Object.entries(all[passport])) {
			visa[passport][destination] = rule.days ? [rule.status, rule.days] : [rule.status];
		}
	}
	return { visa, updated, codes: Object.keys(all) };
}

async function buildIso3(codes) {
	const [iso2, iso3] = await Promise.all([
		get(`${VISA_BASE}/passport-index-tidy-iso2.csv`),
		get(`${VISA_BASE}/passport-index-tidy-iso3.csv`),
	]);
	const a = iso2.trim().split("\n");
	const b = iso3.trim().split("\n");
	const map = {};
	for (let i = 1; i < a.length; i++) map[b[i].split(",")[0]] = a[i].split(",")[0];
	if (Object.keys(map).length !== codes.length) throw new Error("ISO code tables disagree");
	return map;
}

async function buildClimate(iso3to2) {
	const { data } = JSON.parse(await get(CLIMATE_URL));
	const climate = {};
	for (const [iso3, months] of Object.entries(data.tas)) {
		const code = iso3to2[iso3];
		const rain = data.pr[iso3];
		if (!code || !rain) continue;
		const t = Object.keys(months).sort().map((key) => Math.round(months[key]));
		const p = Object.keys(rain).sort().map((key) => Math.round(rain[key]));
		if (t.length === 12 && p.length === 12 && t.every(Number.isFinite)) climate[code] = { t, p };
	}
	return climate;
}

async function buildMinistry(codes) {
	const names = new Intl.DisplayNames("cs", { type: "region" });
	const byName = new Map(codes.map((code) => [norm(names.of(code) ?? ""), code]));

	const links = new Map();
	for (const continent of CONTINENTS) {
		const html = await get(`${MZV}/jnp/cz/encyklopedie_statu/${continent}/index.html`);
		for (const match of html.matchAll(
			/href="(\/jnp\/cz\/encyklopedie_statu\/[a-z_]+\/[^"/]+\/cestovani\/)index\.html"[^>]*>([^<]*)</g,
		)) {
			if (!links.has(match[1])) links.set(match[1], match[2].trim());
		}
	}

	const unmatched = [];
	const ministry = {};
	await pool([...links.keys()], 4, async (base) => {
		const [documentsHtml, visaHtml, healthHtml] = await Promise.all(
			// Not every country has all three pages.
			["documents", "visa", "health_care"].map((page) =>
				get(`${MZV}${base}${page}.html`).catch(() => ""),
			),
		);
		const name = countryName(documentsHtml) || links.get(base);
		const key = norm(name);
		const code = ALIASES[key] ?? byName.get(key);
		if (!code) {
			unmatched.push(name || base);
			return;
		}

		const documents = sentences(pageText(documentsHtml));
		const visa = sentences(pageText(visaHtml));
		const health = sentences(pageText(healthHtml));
		const entry = { url: `${MZV}${base}index.html` };

		const passport =
			documents.find((s) => /pas/i.test(s) && /platn/i.test(s) && /měsíc/i.test(s)) ??
			visa.find((s) => /pas/i.test(s) && /platn/i.test(s) && /měsíc/i.test(s)) ??
			documents.find((s) => /pas/i.test(s) && /platn/i.test(s));
		if (passport) {
			entry.passport = clip(passport, 320);
			const months = monthsIn(entry.passport);
			if (months) entry.passportMonths = months;
		}

		const idCard = [...documents, ...visa].find((s) => /občansk\S+ průkaz/i.test(s));
		if (idCard) entry.idCard = clip(idCard, 320);

		// The sentence that actually states the regime, not the page's opening line.
		const regime = visa.findIndex(
			(s) =>
				/(víz|eta\b|esta\b|registrac|autorizac)/i.test(s) &&
				/(občan|turist|držitel|cestující|cestovatel)/i.test(s),
		);
		const from = regime >= 0 ? regime : 0;
		if (visa.length) entry.visa = clip(visa.slice(from, from + 2).join(" "), 420);

		// Short statements only: long matches are document checklists, not rules.
		const candidates = [...visa, ...documents, ...health].filter(
			(s) => s.length < 360 && /(očkován|žlut\S+ zimnic)/i.test(s),
		);
		const vaccination =
			candidates.find((s) => /(povinn|vyžad|předeps|žlut\S+ zimnic)/i.test(s)) ?? candidates[0];
		if (vaccination) entry.vaccination = clip(vaccination, 320);

		const transit = visa.find((s) => /tranzit/i.test(s));
		if (transit) entry.transit = clip(transit, 320);

		ministry[code] = entry;
	});

	return { ministry, unmatched };
}

const { visa, updated, codes } = await buildVisa();
const iso3to2 = await buildIso3(codes);
const [climate, { ministry, unmatched }] = await Promise.all([
	buildClimate(iso3to2),
	buildMinistry(codes),
]);

const today = new Date().toISOString().slice(0, 10);
const sorted = (object) =>
	Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));

await mkdir(OUT, { recursive: true });
await writeFile(
	path.join(OUT, "visa.json"),
	`${JSON.stringify({ updated, fetched: today, passports: visa })}\n`,
);
await writeFile(
	path.join(OUT, "countries.json"),
	`${JSON.stringify({ fetched: today, ministry: sorted(ministry), climate: sorted(climate) })}\n`,
);

console.log(`visa: ${PASSPORTS.length} passports x ${codes.length - 1} destinations, updated ${updated}`);
console.log(`ministry: ${Object.keys(ministry).length} countries, climate: ${Object.keys(climate).length}`);
const count = (field) => Object.values(ministry).filter((entry) => entry[field]).length;
console.log(
	`  passport sentence ${count("passport")}, months ${count("passportMonths")}, id card ${count("idCard")}, visa ${count("visa")}, vaccination ${count("vaccination")}, transit ${count("transit")}`,
);
if (unmatched.length) console.log(`unmatched ministry pages (${unmatched.length}): ${unmatched.join(", ")}`);
