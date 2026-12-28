import { tripText, type TripText } from "@/i18n/trip";
import {
	MINISTRY_PASSPORT,
	planTrip,
	splitLinks,
	type CountryPlan,
	type MinistryEntry,
	type TransitPlan,
	type TripData,
	type TripInput,
	type TripPlan,
	type VisaRule,
	type WeatherPlan,
} from "@/lib/tripPlan";

/**
 * The trip planner runs entirely in the browser: nothing the visitor enters
 * (dates, route, passport expiry) is sent anywhere. The data is a static file
 * loaded on first use. Everything is rendered with textContent, so quoted
 * source text can never become markup.
 */

const STORAGE_KEY = "svetzamalo.trip.v1";
const CHECKED_KEY = "svetzamalo.trip.checked.v1";

interface Meta {
	updated: string;
	fetched: string;
}

const root = document.querySelector<HTMLElement>("[data-trip]");

if (root) {
	const locale = root.dataset.locale === "en" ? "en" : "cs";
	const text: TripText = tripText[locale];
	const form = root.querySelector<HTMLFormElement>("[data-trip-form]")!;
	const output = root.querySelector<HTMLElement>("[data-trip-result]")!;
	const errorBox = root.querySelector<HTMLElement>("[data-trip-error]")!;
	const destinationList = root.querySelector<HTMLElement>("[data-trip-destinations]")!;
	const transitList = root.querySelector<HTMLElement>("[data-trip-transits]")!;
	const regionNames = new Intl.DisplayNames(locale, { type: "region" });
	const monthName = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });

	let data: TripData | null = null;
	let meta: Meta = { updated: "", fetched: "" };

	const nameOf = (code: string) => {
		try {
			return regionNames.of(code) ?? code;
		} catch {
			return code;
		}
	};

	async function loadData(): Promise<TripData> {
		if (data) return data;
		const [visa, countries] = await Promise.all([
			import("@/data/trip/visa.json"),
			import("@/data/trip/countries.json"),
		]);
		meta = { updated: visa.default.updated, fetched: countries.default.fetched };
		data = {
			passports: visa.default.passports as unknown as TripData["passports"],
			ministry: countries.default.ministry as TripData["ministry"],
			climate: countries.default.climate as TripData["climate"],
			basics: countries.default.basics as TripData["basics"],
		};
		return data;
	}

	// --- small DOM helpers ---------------------------------------------------

	function el<K extends keyof HTMLElementTagNameMap>(
		tag: K,
		className?: string,
		content?: string,
	): HTMLElementTagNameMap[K] {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (content !== undefined) node.textContent = content;
		return node;
	}

	function link(href: string, label: string, className?: string, external = true) {
		const anchor = el("a", className, label);
		anchor.href = href;
		if (external) {
			anchor.target = "_blank";
			anchor.rel = "noopener";
		}
		return anchor;
	}

	function countryOptions(select: HTMLSelectElement, codes: string[], selected = "") {
		select.replaceChildren();
		const placeholder = el("option", undefined, text.form.destinationPlaceholder);
		placeholder.value = "";
		select.append(placeholder);
		const sorted = codes
			.map((code) => ({ code, name: nameOf(code) }))
			.sort((a, b) => a.name.localeCompare(b.name, locale));
		for (const { code, name } of sorted) {
			const option = el("option", undefined, name);
			option.value = code;
			if (code === selected) option.selected = true;
			select.append(option);
		}
	}

	// --- form rows -----------------------------------------------------------

	let countryCodes: string[] = [];

	function removeButton(row: HTMLElement) {
		const button = el("button", "trip-remove", text.form.remove);
		button.type = "button";
		button.addEventListener("click", () => row.remove());
		return button;
	}

	function addDestination(code = "") {
		const row = el("div", "trip-row");
		const select = el("select");
		select.name = "destination";
		select.setAttribute("aria-label", text.form.destinations);
		countryOptions(select, countryCodes, code);
		row.append(select);
		if (destinationList.children.length > 0) row.append(removeButton(row));
		destinationList.append(row);
	}

	function addTransit(code = "", hours = "", separate = false) {
		const row = el("div", "trip-row trip-row-transit");
		const select = el("select");
		select.name = "transitCountry";
		select.setAttribute("aria-label", text.form.transitCountry);
		countryOptions(select, countryCodes, code);

		const length = el("input");
		length.type = "number";
		length.name = "transitHours";
		length.min = "0";
		length.max = "72";
		length.step = "0.5";
		length.inputMode = "decimal";
		length.placeholder = text.form.transitHours;
		length.setAttribute("aria-label", text.form.transitHours);
		length.value = hours;

		const label = el("label", "trip-check");
		const box = el("input");
		box.type = "checkbox";
		box.name = "transitSeparate";
		box.checked = separate;
		label.append(box, el("span", undefined, text.form.transitSeparate));

		row.append(select, length, label, removeButton(row));
		transitList.append(row);
	}

	// --- reading and restoring the form --------------------------------------

	function readForm(): TripInput {
		const values = new FormData(form);
		const transits = [...transitList.querySelectorAll<HTMLElement>(".trip-row")].map((row) => {
			const hours = row.querySelector<HTMLInputElement>('[name="transitHours"]')!.value;
			return {
				country: row.querySelector<HTMLSelectElement>('[name="transitCountry"]')!.value,
				hours: hours === "" ? null : Number(hours),
				separateTickets: row.querySelector<HTMLInputElement>('[name="transitSeparate"]')!.checked,
			};
		});
		return {
			passport: String(values.get("passport") || MINISTRY_PASSPORT),
			destinations: values.getAll("destination").map(String).filter(Boolean),
			transits: transits.filter((transit) => transit.country),
			start: String(values.get("start") || ""),
			end: String(values.get("end") || ""),
			passportExpiry: String(values.get("passportExpiry") || "") || undefined,
			luggage: values.get("luggage") === "suitcase" ? "suitcase" : "backpack",
			kids: values.get("kids") === "on",
		};
	}

	function fillForm(input: Partial<TripInput>) {
		const set = (name: string, value: string | undefined) => {
			const field = form.elements.namedItem(name);
			if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) {
				field.value = value ?? "";
			}
		};
		if (input.passport) set("passport", input.passport);
		set("start", input.start);
		set("end", input.end);
		set("passportExpiry", input.passportExpiry);
		const luggage = form.querySelector<HTMLInputElement>(
			`[name="luggage"][value="${input.luggage === "suitcase" ? "suitcase" : "backpack"}"]`,
		);
		if (luggage) luggage.checked = true;
		const kids = form.elements.namedItem("kids");
		if (kids instanceof HTMLInputElement) kids.checked = input.kids === true;

		destinationList.replaceChildren();
		for (const code of input.destinations?.length ? input.destinations : [""]) addDestination(code);
		transitList.replaceChildren();
		for (const transit of input.transits ?? []) {
			addTransit(transit.country, transit.hours === null ? "" : String(transit.hours), transit.separateTickets);
		}
	}

	/** The share link carries the route and dates, never the passport expiry. */
	function toQuery(input: TripInput): string {
		const params = new URLSearchParams();
		params.set("p", input.passport);
		params.set("d", input.destinations.join("."));
		params.set("s", input.start);
		params.set("e", input.end);
		if (input.transits.length) {
			params.set(
				"t",
				input.transits
					.map((t) => `${t.country}-${t.hours ?? ""}-${t.separateTickets ? 1 : 0}`)
					.join("."),
			);
		}
		if (input.luggage === "suitcase") params.set("l", "s");
		if (input.kids) params.set("k", "1");
		return params.toString();
	}

	const CODE = /^[A-Z]{2}$/;
	const DATE = /^\d{4}-\d{2}-\d{2}$/;

	function fromQuery(search: string): Partial<TripInput> | null {
		const params = new URLSearchParams(search);
		const destinations = (params.get("d") ?? "").split(".").filter((code) => CODE.test(code));
		if (destinations.length === 0) return null;
		const start = params.get("s") ?? "";
		const end = params.get("e") ?? "";
		return {
			passport: CODE.test(params.get("p") ?? "") ? params.get("p")! : MINISTRY_PASSPORT,
			destinations,
			start: DATE.test(start) ? start : "",
			end: DATE.test(end) ? end : "",
			transits: (params.get("t") ?? "")
				.split(".")
				.map((part) => part.split("-"))
				.filter(([country]) => CODE.test(country ?? ""))
				.map(([country, hours, separate]) => ({
					country,
					hours: hours && Number.isFinite(Number(hours)) ? Number(hours) : null,
					separateTickets: separate === "1",
				})),
			luggage: params.get("l") === "s" ? "suitcase" : "backpack",
			kids: params.get("k") === "1",
		};
	}

	function remember(input: TripInput) {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(input));
		} catch {}
	}

	function recall(): Partial<TripInput> | null {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			return raw ? (JSON.parse(raw) as Partial<TripInput>) : null;
		} catch {
			return null;
		}
	}

	function checkedItems(): Set<string> {
		try {
			return new Set(JSON.parse(localStorage.getItem(CHECKED_KEY) ?? "[]") as string[]);
		} catch {
			return new Set();
		}
	}

	function saveChecked(checked: Set<string>) {
		try {
			localStorage.setItem(CHECKED_KEY, JSON.stringify([...checked]));
		} catch {}
	}

	// --- rendering -----------------------------------------------------------

	function visaLine(rule: VisaRule | null): string {
		if (!rule) return text.visa.unknown;
		const line = text.visa[rule[0]];
		return line ? line(rule[1]) : text.visa.unknown;
	}

	function quote(label: string, body: string) {
		const block = el("blockquote", "trip-quote");
		const content = el("span");
		// Addresses the ministry writes out become links; everything stays text.
		for (const part of splitLinks(body)) {
			content.append(part.href ? link(part.href, part.text, "trip-source-link") : part.text);
		}
		block.append(el("span", "trip-quote-label", label), content);
		return block;
	}

	function ministryBlock(
		ministry: MinistryEntry | null,
		passport: string,
		fields: (keyof MinistryEntry)[],
	) {
		const box = el("div", "trip-ministry");
		if (passport !== MINISTRY_PASSPORT) {
			box.append(el("p", "trip-muted", text.result.ministryOtherPassport));
			return box;
		}
		if (!ministry) {
			box.append(el("p", "trip-muted", text.result.ministryMissing));
			return box;
		}
		const labels: Partial<Record<keyof MinistryEntry, string>> = {
			form: text.result.formLabel,
			customs: text.result.customsLabel,
		};
		const seen = new Set<string>();
		for (const field of fields) {
			const body = ministry[field];
			if (typeof body !== "string" || seen.has(body)) continue;
			seen.add(body);
			box.append(quote(labels[field] ?? text.result.ministryLabel, body));
		}
		// Straight to the page that holds the full wording.
		const base = ministry.url.replace(/index\.html$/, "");
		const pages = (ministry.pages ?? []).filter((page) => page in text.result.ministryPages);
		if (pages.length > 0) {
			const list = el("p", "trip-pages");
			list.append(el("span", "trip-quote-label", text.result.ministryPagesLabel));
			for (const page of pages) {
				list.append(
					link(
						`${base}${page}.html`,
						text.result.ministryPages[page as keyof TripText["result"]["ministryPages"]],
						"trip-source-link",
					),
				);
			}
			box.append(list);
		} else {
			box.append(link(ministry.url, text.result.ministryLink, "trip-source-link"));
		}
		return box;
	}

	const displayCurrency = new Intl.DisplayNames(locale, { type: "currency" });
	const displayLanguage = new Intl.DisplayNames(locale, { type: "language" });
	const listFormat = new Intl.ListFormat(locale, { style: "long", type: "conjunction" });

	/** Hours a zone is ahead of Prague on the given day; null when unknown. */
	function hoursAhead(zone: string, day: string): number | null {
		try {
			const at = new Date(`${day}T12:00:00Z`);
			const wall = (timeZone: string) =>
				new Date(at.toLocaleString("en-US", { timeZone })).getTime();
			const hours = (wall(zone) - wall("Europe/Prague")) / 3_600_000;
			return Number.isFinite(hours) ? hours : null;
		} catch {
			return null;
		}
	}

	function signed(hours: number): string {
		const size = Math.abs(hours);
		const value = Number.isInteger(size)
			? String(size)
			: size.toFixed(2).replace(/0$/, "").replace(".", locale === "cs" ? "," : ".");
		return `${hours > 0 ? "+" : "-"}${value}`;
	}

	function displayName(names: Intl.DisplayNames, code: string): string {
		try {
			return names.of(code) ?? code;
		} catch {
			return code;
		}
	}

	function basicsList(country: CountryPlan, input: TripInput) {
		const basics = country.basics;
		if (!basics) return null;
		const rows: [string, string][] = [];
		if (basics.cur?.length) {
			rows.push([
				text.result.basics.currency,
				basics.cur.map((code) => `${displayName(displayCurrency, code)} (${code})`).join(", "),
			]);
		}
		if (basics.lang?.length) {
			rows.push([
				text.result.basics.language,
				basics.lang.map((code) => displayName(displayLanguage, code)).join(", "),
			]);
		}
		const offsets = [
			...new Set(
				(basics.tz ?? [])
					.map((zone) => hoursAhead(zone, input.start))
					.filter((value): value is number => value !== null),
			),
		].sort((a, b) => a - b);
		if (offsets.length > 0) {
			const first = offsets[0];
			const last = offsets.at(-1)!;
			const one = (value: number) =>
				value === 0 ? text.result.basics.sameTime : text.result.basics.hours(signed(value));
			rows.push([
				text.result.basics.time,
				first === last ? one(first) : `${one(first)} ${locale === "cs" ? "až" : "to"} ${one(last)}`,
			]);
		}
		if (rows.length === 0) return null;
		const list = el("dl", "trip-basics");
		for (const [term, value] of rows) list.append(el("dt", undefined, term), el("dd", undefined, value));
		return list;
	}

	function status(kind: "ok" | "warn" | "todo" | "stop", label: string) {
		return el("p", `trip-status trip-status-${kind}`, label);
	}

	function statusKind(rule: VisaRule | null): "ok" | "warn" | "todo" | "stop" {
		if (!rule) return "warn";
		if (rule[0] === "visa free") return "ok";
		if (rule[0] === "no admission") return "stop";
		return "todo";
	}

	function countryCard(country: CountryPlan, input: TripInput, plan: TripPlan) {
		const card = el("article", "brand-card trip-card");
		card.append(el("h3", "trip-card-title", nameOf(country.country)));
		card.append(
			status(country.document === "passport" ? "todo" : "ok", text.document[country.document]),
		);
		if (country.document === "home") return card;
		if (country.idCardMentioned) card.append(el("p", undefined, text.document.idCardMentioned));

		if (country.document === "passport" && country.passportMonths) {
			card.append(
				el(
					"p",
					undefined,
					country.passportAdvice
						? text.validity.advice(country.passportMonths)
						: text.validity.months(country.passportMonths),
				),
			);
		}
		if (country.validity !== "unknown") {
			card.append(
				status(
					country.validity === "ok" ? "ok" : country.validity === "below-advice" ? "warn" : "stop",
					text.validity[country.validity],
				),
			);
		}

		card.append(status(statusKind(country.visa), visaLine(country.visa)));
		if (country.overstay && country.visa?.[1]) {
			card.append(status("stop", text.visa.overstay(plan.nights, country.visa[1])));
		}

		const basics = basicsList(country, input);
		if (basics) card.append(basics);
		card.append(
			ministryBlock(
				country.ministry,
				input.passport,
				country.idCardMentioned
					? ["idCard", "passport", "visa", "form", "vaccination", "customs"]
					: ["passport", "visa", "form", "vaccination", "customs"],
			),
		);
		return card;
	}

	function transitCard(transit: TransitPlan, input: TripInput) {
		const card = el("article", "brand-card trip-card");
		card.append(el("h3", "trip-card-title", nameOf(transit.country)));
		card.append(el("p", "trip-card-kind", transit.enters ? text.transit.enters : text.transit.airside));
		card.append(el("p", "trip-muted", transit.enters ? text.transit.entersNote : text.transit.airsideNote));

		if (transit.document !== "home") {
			card.append(
				status(transit.document === "passport" ? "todo" : "ok", text.document[transit.document]),
			);
			card.append(status(statusKind(transit.visa), visaLine(transit.visa)));
		}
		for (const warning of transit.warnings) card.append(status("warn", text.transit[warning]));

		if (transit.document !== "home") {
			const box = ministryBlock(transit.ministry, input.passport, []);
			if (input.passport === MINISTRY_PASSPORT && transit.ministry?.transit) {
				box.prepend(quote(text.transit.quote, transit.ministry.transit));
			}
			card.append(box);
		}
		return card;
	}

	function weatherCard(country: CountryPlan) {
		const card = el("article", "brand-card trip-card");
		const weather: WeatherPlan | null = country.weather;
		const months = weather
			? [...new Set([weather.months[0], weather.months.at(-1)!])]
					.map((month) => monthName.format(new Date(Date.UTC(2024, month - 1, 1))))
					.join(" - ")
			: "";
		card.append(el("h3", "trip-card-title", months ? `${nameOf(country.country)}, ${months}` : nameOf(country.country)));
		if (!weather) {
			card.append(el("p", "trip-muted", text.weather.missing));
			return card;
		}
		card.append(el("p", "trip-temp", text.weather.line(weather.minTemp, weather.maxTemp, weather.rainMm)));
		// Below freezing the same precipitation falls as snow.
		const wet =
			weather.warmth === "freezing" && weather.rain !== "dry"
				? text.weather.snow
				: text.weather.rain[weather.rain];
		card.append(el("p", undefined, `${text.weather.warmth[weather.warmth]} ${wet}`));
		if (weather.driest.length > 0 && weather.rain !== "dry") {
			const names = weather.driest.map((month) =>
				monthName.format(new Date(Date.UTC(2024, month - 1, 1))),
			);
			card.append(el("p", "trip-muted", text.weather.driest(listFormat.format(names))));
		}
		return card;
	}

	function itemLabel(id: string): string {
		const [key, country] = id.split(":");
		const label = text.items[key as keyof TripText["items"]] ?? key;
		return country ? `${label}: ${nameOf(country)}` : label;
	}

	function checklist(plan: TripPlan) {
		const checked = checkedItems();
		const wrap = el("div", "trip-checklist");
		for (const section of plan.checklist) {
			const box = el("section", "brand-card trip-card");
			box.append(el("h3", "trip-card-title", text.sections[section.id as keyof TripText["sections"]]));
			const list = el("ul", "trip-items");
			for (const id of section.items) {
				const item = el("li");
				const label = el("label", "trip-check");
				const input = el("input");
				input.type = "checkbox";
				input.checked = checked.has(id);
				input.addEventListener("change", () => {
					if (input.checked) checked.add(id);
					else checked.delete(id);
					saveChecked(checked);
				});
				label.append(input, el("span", undefined, itemLabel(id)));
				item.append(label);
				list.append(item);
			}
			box.append(list);
			wrap.append(box);
		}
		return wrap;
	}

	function offers() {
		const prefix = locale === "en" ? "/en" : "";
		const cards: [keyof TripText["offers"], string, boolean][] = [
			["flights", "/go/skyscanner", true],
			["stay", "/go/booking", true],
			["esim", "/go/airalo", true],
			["card", "/go/revolut", true],
			["gear", "/go/decathlon", true],
			["guide", `${prefix}/destinations`, false],
			["book", `${prefix}/book/kompletni-pruvodce`, false],
		];
		const grid = el("div", "trip-offers");
		for (const [key, href, external] of cards) {
			const offer = text.offers[key] as { title: string; body: string; cta: string };
			const card = el("article", "brand-card trip-card");
			card.append(el("h3", "trip-card-title", offer.title), el("p", undefined, offer.body));
			const anchor = link(href, offer.cta, external ? "btn-primary" : "btn-secondary", external);
			if (external) anchor.rel = "noopener sponsored";
			card.append(anchor);
			grid.append(card);
		}
		return grid;
	}

	function section(title: string, ...children: (Node | null)[]) {
		const wrap = el("section", "trip-section");
		wrap.append(el("h2", "trip-section-title", title));
		for (const child of children) if (child) wrap.append(child);
		return wrap;
	}

	function render(plan: TripPlan, input: TripInput) {
		const header = el("div", "trip-result-head");
		const title = el("h2", undefined, text.result.heading);
		const summary = el(
			"p",
			"trip-muted",
			`${input.destinations.map(nameOf).join(", ")} · ${text.result.summary(plan.nights)}`,
		);
		const actions = el("div", "trip-actions");
		const print = el("button", "btn-secondary", text.result.print);
		print.type = "button";
		print.addEventListener("click", () => window.print());
		const copy = el("button", "btn-secondary", text.result.copyLink);
		copy.type = "button";
		copy.addEventListener("click", async () => {
			try {
				await navigator.clipboard.writeText(location.href);
				copy.textContent = text.result.linkCopied;
			} catch {}
		});
		actions.append(print, copy);
		header.append(title, summary, actions);

		const grid = (cards: Node[]) => {
			const wrap = el("div", "trip-grid");
			wrap.append(...cards);
			return wrap;
		};

		const sources = el("ul", "trip-sources");
		sources.append(
			el("li", undefined, text.sources.visa(meta.updated)),
			el("li", undefined, text.sources.ministry(meta.fetched)),
			el("li", undefined, text.sources.climate),
			el("li", undefined, text.sources.basics),
			el("li", undefined, text.result.precedence),
		);

		output.replaceChildren(
			header,
			section(
				text.result.documentsHeading,
				grid(plan.countries.map((country) => countryCard(country, input, plan))),
			),
			plan.transits.length
				? section(
						text.result.transitsHeading,
						grid(plan.transits.map((transit) => transitCard(transit, input))),
					)
				: document.createTextNode(""),
			section(
				text.result.weatherHeading,
				grid(plan.countries.map(weatherCard)),
				el("p", "trip-muted", text.weather.caveat),
			),
			section(text.result.checklistHeading, checklist(plan)),
			section(text.result.offersHeading, offers(), el("p", "trip-muted", text.offers.note)),
			section(text.result.sourcesHeading, sources, el("p", "trip-disclaimer", text.sources.disclaimer)),
		);
		output.hidden = false;
	}

	async function build(scroll: boolean) {
		const input = readForm();
		errorBox.hidden = true;

		if (input.destinations.length === 0) {
			errorBox.textContent = text.form.errorDestination;
			errorBox.hidden = false;
			return;
		}
		if (!input.start || !input.end || input.end < input.start) {
			errorBox.textContent = text.form.errorDates;
			errorBox.hidden = false;
			return;
		}

		const plan = planTrip(input, await loadData());
		remember(input);
		history.replaceState(null, "", `${location.pathname}?${toQuery(input)}`);
		render(plan, input);
		if (scroll) output.scrollIntoView({ behavior: "smooth", block: "start" });
	}

	// --- start ---------------------------------------------------------------

	form.addEventListener("submit", (event) => {
		event.preventDefault();
		void build(true);
	});
	root.querySelector("[data-trip-add-destination]")?.addEventListener("click", () => addDestination());
	root.querySelector("[data-trip-add-transit]")?.addEventListener("click", () => addTransit());

	void loadData().then((loaded) => {
		const passportSelect = form.elements.namedItem("passport") as HTMLSelectElement;
		const passports = Object.keys(loaded.passports);
		countryCodes = [...new Set([...passports, ...Object.keys(loaded.passports[MINISTRY_PASSPORT])])];

		passportSelect.replaceChildren(
			...passports.map((code) => {
				const option = el("option", undefined, nameOf(code));
				option.value = code;
				return option;
			}),
		);
		passportSelect.value = MINISTRY_PASSPORT;

		const shared = fromQuery(location.search);
		fillForm(shared ?? recall() ?? {});
		root.dataset.ready = "true";
		if (shared) void build(false);
	});
}
