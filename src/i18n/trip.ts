// Copy for /priprava-na-cestu. Kept out of the main dictionaries because the
// whole set is handed to the browser, which renders the plan.

const cs = {
	title: "Příprava na cestu",
	description:
		"Zadej, kam a kdy jedeš, a dostaneš seznam: pas nebo občanka, vízum, přestupy, oblečení podle počasí a co zařídit před odjezdem.",
	heading: "Příprava na cestu",
	intro:
		"Řekni nám, kam jedeš, kdy a přes která letiště. Poskládáme ti seznam toho, co vyřídit a co zabalit.",
	navLabel: "Příprava na cestu",
	navShort: "Příprava",
	navDescription: "Doklady, víza a balení podle tvé cesty",

	form: {
		passport: "Cestuji s pasem",
		passportExpiry: "Platnost pasu do (nepovinné)",
		destinations: "Kam jedeš",
		destinationPlaceholder: "Vyber zemi",
		addDestination: "Přidat další zemi",
		start: "Odjezd",
		end: "Návrat",
		transits: "Přestupy",
		transitsHint: "Přidej každou zemi, kde přestupuješ.",
		addTransit: "Přidat přestup",
		transitCountry: "Země přestupu",
		transitHours: "Délka přestupu v hodinách",
		transitSeparate: "Lety mám na samostatných letenkách",
		remove: "Odebrat",
		luggage: "Zavazadlo",
		backpack: "Batoh",
		suitcase: "Kufr",
		kids: "Cestuji s dětmi",
		submit: "Sestavit přípravu",
		errorDestination: "Vyber aspoň jednu zemi.",
		errorDates: "Zadej datum odjezdu a návratu. Návrat nemůže být dřív než odjezd.",
	},

	result: {
		heading: "Tvoje příprava",
		summary: (nights: number) =>
			nights === 1 ? "1 noc" : nights >= 2 && nights <= 4 ? `${nights} noci` : `${nights} nocí`,
		print: "Vytisknout",
		copyLink: "Zkopírovat odkaz",
		linkCopied: "Odkaz je zkopírovaný",
		reset: "Začít znovu",
		documentsHeading: "Doklady a víza",
		transitsHeading: "Přestupy",
		weatherHeading: "Počasí a oblečení",
		checklistHeading: "Seznam k odškrtání",
		offersHeading: "Co ještě zařídit",
		sourcesHeading: "Odkud údaje bereme",
		ministryLabel: "Ministerstvo zahraničních věcí ČR uvádí:",
		ministryLink: "Podmínky vstupu na webu ministerstva",
		ministryPages: {
			documents: "Doklady",
			visa: "Víza",
			health_care: "Zdraví a očkování",
			duty: "Cla a dovoz",
			other: "Bezpečnost, zvyky a kontakt na ambasádu",
		},
		ministryPagesLabel: "Celé znění na webu ministerstva:",
		formLabel: "Před příletem:",
		customsLabel: "Co nevozit:",
		precedence:
			"Stav víza bereme z přehledu Passport Index. Když se liší od citace ministerstva, řiď se ministerstvem a ambasádou.",
		basics: {
			currency: "Měna",
			language: "Úřední jazyk",
			time: "Čas proti Česku",
			sameTime: "stejný",
			hours: (value: string) => `${value} h`,
		},
		ministryMissing:
			"K této zemi nemáme citaci ministerstva. Podmínky si ověř na webu ministerstva nebo ambasády.",
		ministryOtherPassport:
			"Podrobnosti máme jen pro český pas. Pro svůj pas si podmínky ověř u ambasády cílové země.",
	},

	document: {
		home: "Jsi doma, žádné doklady navíc neřešíš.",
		"id-card": "Stačí občanský průkaz. Pas můžeš vzít taky.",
		passport: "Potřebuješ cestovní pas.",
		idCardMentioned:
			"S pasem máš jistotu. Ministerstvo u téhle země zmiňuje i občanský průkaz, podmínky najdeš v citaci níže.",
	},

	validity: {
		months: (months: number) =>
			`Počítej s pasem platným ještě aspoň ${months} ${months === 1 ? "měsíc" : months <= 4 ? "měsíce" : "měsíců"}. Odkdy se doba počítá, najdeš v citaci níže.`,
		advice: (months: number) =>
			`Ministerstvo doporučuje pas platný ještě aspoň ${months} ${months === 1 ? "měsíc" : months <= 4 ? "měsíce" : "měsíců"}. Je to doporučení, ne podmínka vstupu.`,
		ok: "Tvůj pas platí dost dlouho.",
		"below-advice":
			"Tvůj pas platí kratší dobu, než ministerstvo doporučuje. Vstup by to bránit nemělo, ale ověř si to u aerolinky.",
		"too-short":
			"Platnost tvého pasu nejspíš nestačí. Porovnej ji s citací níže a raději si vyřiď nový.",
		expired: "Tvůj pas během cesty vyprší. Vyřiď si nový.",
	},

	visa: {
		"visa free": (days?: number) =>
			days ? `Vízum nepotřebuješ, pobyt až ${days} dní.` : "Vízum nepotřebuješ.",
		"visa on arrival": (days?: number) =>
			days
				? `Vízum dostaneš po příletu, obvykle na ${days} dní. Někde je zdarma, jinde se platí, podmínky najdeš v citaci níže.`
				: "Vízum dostaneš po příletu. Někde je zdarma, jinde se platí, podmínky najdeš v citaci níže.",
		eta: (days?: number) =>
			days
				? `Před cestou si vyřiď elektronickou registraci (pobyt až ${days} dní). Dělej to jen na oficiálním webu.`
				: "Před cestou si vyřiď elektronickou registraci. Dělej to jen na oficiálním webu.",
		"e-visa": (days?: number) =>
			days
				? `Před cestou si vyřiď elektronické vízum (pobyt až ${days} dní).`
				: "Před cestou si vyřiď elektronické vízum.",
		"visa required": () => "Vízum si musíš vyřídit předem na ambasádě. Počítej s několika týdny.",
		"no admission": () => "Podle dostupných dat není vstup povolen. Ověř si to na ministerstvu.",
		unknown: "Vízový režim neznáme. Ověř si ho na webu ministerstva nebo ambasády.",
		overstay: (nights: number, days: number) =>
			`Tvůj pobyt (${nights} nocí) je delší než povolených ${days} dní. Budeš potřebovat vízum nebo cestu zkrátit.`,
	},

	transit: {
		airside: "Přestup na jedné letence",
		enters: "Samostatné letenky: vstupuješ do země",
		airsideNote:
			"Zůstáváš v tranzitním prostoru. Některé země přesto chtějí registraci nebo vízum i pro přestup, proto níže uvádíme pravidlo pro vstup.",
		entersNote:
			"Musíš projít pasovou kontrolou, vyzvednout zavazadlo a znovu se odbavit. Platí pro tebe stejná pravidla jako pro návštěvu země.",
		quote: "K tranzitu ministerstvo uvádí:",
		tight: "Přestup pod 90 minut je krátký. Při zpoždění prvního letu ho nemusíš stihnout.",
		"tight-separate":
			"Na samostatné letenky je přestup pod 3 hodiny riskantní. Když první let nabere zpoždění, druhá aerolinka tě nepočká a novou letenku platíš ty.",
		long: "Dlouhý přestup. Zjisti si, jestli smíš ven z letiště a jestli se ti vyplatí salonek nebo hotel.",
	},

	weather: {
		line: (min: number, max: number, rain: number) =>
			min === max
				? `Průměrně ${min} °C, srážek kolem ${rain} mm za měsíc.`
				: `Průměrně ${min} až ${max} °C, srážek až kolem ${rain} mm za měsíc.`,
		warmth: {
			freezing: "Mrzne. Zimní výbava je nutná.",
			cold: "Chladno. Vezmi teplou bundu a vrstvy.",
			mild: "Mírně. Lehká bunda a mikina na večer.",
			warm: "Teplo. Lehké oblečení a jedna vrstva navíc.",
			hot: "Horko. Letní oblečení a ochrana před sluncem.",
		},
		rain: {
			dry: "Většinou sucho.",
			drier: "Na místní poměry sušší část roku, přeháňky ale přijít můžou.",
			showers: "Občas zaprší, pláštěnka se hodí.",
			wet: "Patří k nejdeštivějším částem roku. Nepromokavé věci se vyplatí.",
		},
		driest: (months: string) => `Nejméně tu prší v měsících ${months}.`,
		snow: "Počítej se sněhem.",
		caveat:
			"Jde o dlouhodobý průměr za celou zemi. Hory, pobřeží a vnitrozemí se mohou výrazně lišit, před odjezdem se podívej na předpověď pro konkrétní místo.",
		missing: "Pro tuto zemi nemáme klimatická data. Podívej se na předpověď.",
	},

	sections: {
		documents: "Doklady",
		clothes: "Oblečení",
		health: "Zdraví",
		money: "Peníze",
		tech: "Technika",
		luggage: "Zavazadlo a drobnosti",
	},

	items: {
		"doc-passport": "Cestovní pas",
		"doc-id-card": "Občanský průkaz",
		"doc-passport-copy": "Kopie pasu v telefonu i na papíře",
		"doc-insurance": "Cestovní pojištění",
		"doc-tickets": "Letenky a palubní vstupenky uložené offline",
		"doc-accommodation": "Potvrzení ubytování na první noci",
		"doc-eta": "Elektronická registrace",
		"doc-evisa": "Elektronické vízum",
		"doc-visa": "Vízum z ambasády",
		"doc-voa": "Vízum po příletu: ověřit poplatek a podmínky",
		"doc-form": "Formulář nebo registrace před příletem",
		"doc-kids-passport": "Vlastní doklad pro každé dítě",
		"doc-kids-consent": "Souhlas druhého rodiče, pokud cestuje jen jeden",
		"clothes-layers": "Vrstvy, které jdou kombinovat",
		"clothes-check-forecast": "Podívat se na předpověď týden před odjezdem",
		"clothes-winter-jacket": "Zimní bunda",
		"clothes-thermal": "Termoprádlo",
		"clothes-hat-gloves": "Čepice, rukavice a šála",
		"clothes-winter-shoes": "Zateplené nepromokavé boty",
		"clothes-warm-jacket": "Teplá bunda",
		"clothes-sweater": "Mikina nebo svetr",
		"clothes-long-trousers": "Dlouhé kalhoty",
		"clothes-closed-shoes": "Pevné uzavřené boty",
		"clothes-light-jacket": "Lehká bunda",
		"clothes-tshirts": "Trička",
		"clothes-shorts": "Kraťasy nebo sukně",
		"clothes-evening-layer": "Jedna teplejší vrstva na večer a do klimatizace",
		"clothes-sun-hat": "Pokrývka hlavy",
		"clothes-sandals": "Sandály",
		"clothes-swimwear": "Plavky",
		"clothes-rain-jacket": "Nepromokavá bunda nebo pláštěnka",
		"clothes-pack-cover": "Pláštěnka na batoh nebo nepromokavé vaky",
		"clothes-quick-dry": "Rychleschnoucí oblečení",
		"clothes-sunscreen": "Opalovací krém",
		"clothes-sunglasses": "Sluneční brýle",
		"health-kit": "Malá lékárnička",
		"health-medication": "Vlastní léky v příručním zavazadle",
		"health-vaccination": "Zkontrolovat očkování a očkovací průkaz",
		"health-repellent": "Repelent",
		"money-card": "Dvě platební karty, každou jinde",
		"money-cash": "Hotovost na první den",
		"money-limits": "Zkontrolovat limity karty a povolit platby v zahraničí",
		"tech-adapter": "Cestovní adaptér (ověř si typ zásuvek)",
		"tech-powerbank": "Powerbanka v příručním zavazadle",
		"tech-offline-maps": "Offline mapy a překladač",
		"tech-esim": "Datová eSIM nebo místní SIM",
		"bag-backpack": "Batoh, který uneseš celý den",
		"bag-suitcase": "Kufr v rozměrech aerolinky",
		"bag-daypack": "Malý batoh na den",
		"bag-lock": "Zámek na batoh",
		"bag-towel": "Rychleschnoucí ručník",
		"bag-scale": "Zvážit kufr před odjezdem",
		"bag-kids-snacks": "Svačina a pití pro děti na cestu",
		"bag-kids-entertainment": "Zábava pro děti do letadla",
		"bag-carry-on-change": "Náhradní oblečení v příručním zavazadle pro případ zpoždění kufru",
	},

	offers: {
		note: "Některé odkazy jsou partnerské. Když přes ně nakoupíš, dostaneme provizi a tebe to nestojí nic navíc.",
		flights: { title: "Letenky", body: "Porovnej ceny a hlídej přestupy.", cta: "Hledat letenky" },
		stay: { title: "Ubytování", body: "Zarezervuj si aspoň první noci.", cta: "Hledat ubytování" },
		esim: { title: "Data v mobilu", body: "eSIM aktivuješ ještě doma.", cta: "Vybrat eSIM" },
		card: { title: "Karta bez poplatků", body: "Výhodný kurz při placení i výběrech.", cta: "Založit kartu" },
		gear: { title: "Vybavení", body: "Co ti ze seznamu chybí.", cta: "Dokoupit vybavení" },
		guide: { title: "Průvodce zemí", body: "Naše tipy a zkušenosti z cest.", cta: "Číst průvodce" },
		book: { title: "Kompletní cestovatelský průvodce", body: "Jak cestovat levně, krok za krokem.", cta: "Zjistit víc" },
	},

	sources: {
		visa: (updated: string) =>
			`Vízový režim: Passport Index Data, stav k ${updated}. Udržuje ho komunita, může mít zpoždění.`,
		ministry: (fetched: string) =>
			`Citace a odkazy: Ministerstvo zahraničních věcí ČR, staženo ${fetched}. Platí pro občany ČR.`,
		climate: "Počasí: Světová banka, Climate Change Knowledge Portal, průměr 1991 až 2020.",
		basics: "Měna a jazyky: Unicode CLDR. Časová pásma: databáze IANA.",
		disclaimer:
			"Údaje jsou orientační a nenahrazují informace ambasády cílové země. O vstupu vždy rozhoduje pohraniční úředník. Před koupí letenek si podmínky ověř z oficiálního zdroje.",
	},
};

const en: typeof cs = {
	title: "Trip preparation",
	description:
		"Tell us where and when you are going and get a list: passport or ID card, visa, transfers, clothes for the weather and what to arrange before you leave.",
	heading: "Trip preparation",
	intro:
		"Tell us where you are going, when and through which airports. We will put together what to arrange and what to pack.",
	navLabel: "Trip preparation",
	navShort: "Prepare",
	navDescription: "Documents, visas and packing for your trip",

	form: {
		passport: "I travel on a passport from",
		passportExpiry: "Passport valid until (optional)",
		destinations: "Where are you going",
		destinationPlaceholder: "Choose a country",
		addDestination: "Add another country",
		start: "Departure",
		end: "Return",
		transits: "Transfers",
		transitsHint: "Add every country where you change planes.",
		addTransit: "Add a transfer",
		transitCountry: "Transfer country",
		transitHours: "Length of the transfer in hours",
		transitSeparate: "The flights are on separate tickets",
		remove: "Remove",
		luggage: "Luggage",
		backpack: "Backpack",
		suitcase: "Suitcase",
		kids: "I travel with children",
		submit: "Build my preparation",
		errorDestination: "Choose at least one country.",
		errorDates: "Enter the departure and return dates. The return cannot be before the departure.",
	},

	result: {
		heading: "Your preparation",
		summary: (nights: number) => (nights === 1 ? "1 night" : `${nights} nights`),
		print: "Print",
		copyLink: "Copy link",
		linkCopied: "Link copied",
		reset: "Start again",
		documentsHeading: "Documents and visas",
		transitsHeading: "Transfers",
		weatherHeading: "Weather and clothes",
		checklistHeading: "Checklist",
		offersHeading: "What else to arrange",
		sourcesHeading: "Where the data comes from",
		ministryLabel: "The Czech Ministry of Foreign Affairs says (in Czech):",
		ministryLink: "Entry conditions on the ministry's website",
		ministryPages: {
			documents: "Documents",
			visa: "Visas",
			health_care: "Health and vaccination",
			duty: "Customs",
			other: "Safety, local customs and embassy contact",
		},
		ministryPagesLabel: "Full text on the ministry's website (in Czech):",
		formLabel: "Before arrival:",
		customsLabel: "What not to bring:",
		precedence:
			"The visa status comes from Passport Index. Where it differs from the ministry quote, follow the ministry and the embassy.",
		basics: {
			currency: "Currency",
			language: "Official language",
			time: "Time against Czechia",
			sameTime: "the same",
			hours: (value: string) => `${value} h`,
		},
		ministryMissing:
			"We have no ministry quote for this country. Check the conditions with the ministry or the embassy.",
		ministryOtherPassport:
			"We only have details for the Czech passport. Check the conditions for yours with the destination's embassy.",
	},

	document: {
		home: "You are at home, no extra documents needed.",
		"id-card": "A national ID card is enough. You can take your passport as well.",
		passport: "You need a passport.",
		idCardMentioned:
			"A passport is the safe choice. The ministry also names the ID card for this country; the quote below has the conditions.",
	},

	validity: {
		months: (months: number) =>
			`Count on a passport valid for at least ${months} more ${months === 1 ? "month" : "months"}. The quote below says from when it is counted.`,
		advice: (months: number) =>
			`The ministry recommends a passport valid for at least ${months} more ${months === 1 ? "month" : "months"}. It is advice, not an entry condition.`,
		ok: "Your passport is valid long enough.",
		"below-advice":
			"Your passport is valid for less than the ministry recommends. It should not stop you entering, but check with your airline.",
		"too-short":
			"Your passport is probably not valid long enough. Compare it with the quote below and renew it to be safe.",
		expired: "Your passport expires during the trip. Renew it.",
	},

	visa: {
		"visa free": (days?: number) =>
			days ? `No visa needed, stay up to ${days} days.` : "No visa needed.",
		"visa on arrival": (days?: number) =>
			days
				? `You get a visa on arrival, usually for ${days} days. It is free in some countries and paid in others; see the quote below.`
				: "You get a visa on arrival. It is free in some countries and paid in others; see the quote below.",
		eta: (days?: number) =>
			days
				? `Get an electronic travel authorisation before you go (stay up to ${days} days). Use the official website only.`
				: "Get an electronic travel authorisation before you go. Use the official website only.",
		"e-visa": (days?: number) =>
			days ? `Get an electronic visa before you go (stay up to ${days} days).` : "Get an electronic visa before you go.",
		"visa required": () => "You need a visa from the embassy in advance. Allow several weeks.",
		"no admission": () => "According to the available data entry is not permitted. Check with the ministry.",
		unknown: "We do not know the visa regime. Check with the ministry or the embassy.",
		overstay: (nights: number, days: number) =>
			`Your stay (${nights} nights) is longer than the ${days} days allowed. You will need a visa or a shorter trip.`,
	},

	transit: {
		airside: "Transfer on one ticket",
		enters: "Separate tickets: you enter the country",
		airsideNote:
			"You stay in the transit area. Some countries still require a registration or a visa for a transfer, so the entry rule is shown below.",
		entersNote:
			"You go through passport control, collect your bag and check in again. The same rules apply to you as to a visit.",
		quote: "On transit the ministry says:",
		tight: "A transfer under 90 minutes is short. If the first flight is late you may miss it.",
		"tight-separate":
			"On separate tickets a transfer under 3 hours is risky. If the first flight is late, the second airline will not wait and you pay for a new ticket.",
		long: "A long transfer. Find out whether you may leave the airport and whether a lounge or a hotel is worth it.",
	},

	weather: {
		line: (min: number, max: number, rain: number) =>
			min === max
				? `${min} °C on average, about ${rain} mm of rain a month.`
				: `${min} to ${max} °C on average, up to about ${rain} mm of rain a month.`,
		warmth: {
			freezing: "Freezing. Winter gear is a must.",
			cold: "Cold. Bring a warm jacket and layers.",
			mild: "Mild. A light jacket and a sweater for the evening.",
			warm: "Warm. Light clothes and one extra layer.",
			hot: "Hot. Summer clothes and sun protection.",
		},
		rain: {
			dry: "Mostly dry.",
			drier: "One of the drier parts of the year here, though showers can still come.",
			showers: "Some rain, a rain jacket is useful.",
			wet: "One of the wettest parts of the year. Waterproofs are worth it.",
		},
		driest: (months: string) => `The driest months here are ${months}.`,
		snow: "Expect snow.",
		caveat:
			"This is a long-term average for the whole country. Mountains, coast and inland can differ a lot, so check the forecast for the actual place before you leave.",
		missing: "We have no climate data for this country. Check the forecast.",
	},

	sections: {
		documents: "Documents",
		clothes: "Clothes",
		health: "Health",
		money: "Money",
		tech: "Tech",
		luggage: "Luggage and small things",
	},

	items: {
		"doc-passport": "Passport",
		"doc-id-card": "National ID card",
		"doc-passport-copy": "A copy of the passport on your phone and on paper",
		"doc-insurance": "Travel insurance",
		"doc-tickets": "Tickets and boarding passes saved offline",
		"doc-accommodation": "Confirmation of the first nights' accommodation",
		"doc-eta": "Electronic travel authorisation",
		"doc-evisa": "Electronic visa",
		"doc-visa": "Visa from the embassy",
		"doc-voa": "Visa on arrival: check the fee and conditions",
		"doc-form": "Form or registration before arrival",
		"doc-kids-passport": "A document for each child",
		"doc-kids-consent": "Consent of the other parent if only one travels",
		"clothes-layers": "Layers that combine",
		"clothes-check-forecast": "Check the forecast a week before you leave",
		"clothes-winter-jacket": "Winter jacket",
		"clothes-thermal": "Thermal underwear",
		"clothes-hat-gloves": "Hat, gloves and scarf",
		"clothes-winter-shoes": "Insulated waterproof shoes",
		"clothes-warm-jacket": "Warm jacket",
		"clothes-sweater": "Sweater or hoodie",
		"clothes-long-trousers": "Long trousers",
		"clothes-closed-shoes": "Sturdy closed shoes",
		"clothes-light-jacket": "Light jacket",
		"clothes-tshirts": "T-shirts",
		"clothes-shorts": "Shorts or a skirt",
		"clothes-evening-layer": "One warmer layer for evenings and air conditioning",
		"clothes-sun-hat": "Sun hat",
		"clothes-sandals": "Sandals",
		"clothes-swimwear": "Swimwear",
		"clothes-rain-jacket": "Waterproof jacket or poncho",
		"clothes-pack-cover": "Rain cover or dry bags",
		"clothes-quick-dry": "Quick-drying clothes",
		"clothes-sunscreen": "Sunscreen",
		"clothes-sunglasses": "Sunglasses",
		"health-kit": "Small first aid kit",
		"health-medication": "Your medication in hand luggage",
		"health-vaccination": "Check vaccinations and the vaccination certificate",
		"health-repellent": "Insect repellent",
		"money-card": "Two payment cards, kept apart",
		"money-cash": "Cash for the first day",
		"money-limits": "Check card limits and enable payments abroad",
		"tech-adapter": "Travel adapter (check the socket type)",
		"tech-powerbank": "Power bank in hand luggage",
		"tech-offline-maps": "Offline maps and a translator",
		"tech-esim": "Data eSIM or a local SIM",
		"bag-backpack": "A backpack you can carry all day",
		"bag-suitcase": "A suitcase within the airline's limits",
		"bag-daypack": "Small day pack",
		"bag-lock": "Lock for the backpack",
		"bag-towel": "Quick-drying towel",
		"bag-scale": "Weigh the suitcase before you leave",
		"bag-kids-snacks": "Snacks and drinks for the children",
		"bag-kids-entertainment": "Something to keep the children busy on the plane",
		"bag-carry-on-change": "A change of clothes in hand luggage in case the bag is delayed",
	},

	offers: {
		note: "Some links are affiliate links. If you buy through them we get a commission at no extra cost to you.",
		flights: { title: "Flights", body: "Compare prices and watch the transfers.", cta: "Search flights" },
		stay: { title: "Accommodation", body: "Book at least the first nights.", cta: "Search accommodation" },
		esim: { title: "Mobile data", body: "Activate an eSIM before you leave.", cta: "Choose an eSIM" },
		card: { title: "A card without fees", body: "A good rate for payments and withdrawals.", cta: "Get a card" },
		gear: { title: "Gear", body: "Whatever is missing from your list.", cta: "Buy gear" },
		guide: { title: "Country guide", body: "Our tips and experience.", cta: "Read the guide" },
		book: { title: "The complete travel guide", body: "How to travel cheaply, step by step.", cta: "Find out more" },
	},

	sources: {
		visa: (updated: string) =>
			`Visa regime: Passport Index Data, as of ${updated}. Community maintained, it may lag behind.`,
		ministry: (fetched: string) =>
			`Quotes and links: Czech Ministry of Foreign Affairs, fetched ${fetched}. They apply to Czech citizens.`,
		climate: "Weather: World Bank, Climate Change Knowledge Portal, 1991 to 2020 average.",
		basics: "Currency and languages: Unicode CLDR. Time zones: the IANA database.",
		disclaimer:
			"The information is indicative and does not replace the destination's embassy. The border officer always decides on entry. Check the conditions with an official source before you buy tickets.",
	},
};

export const tripText = { cs, en };
export type TripText = typeof cs;
