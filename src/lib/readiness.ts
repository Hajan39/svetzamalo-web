import {
	isEmailLoginAvailable,
	isPasswordLoginAvailable,
} from "./adminAuth";
import {
	enabledShippingMethods,
	isShopOpen,
	requiresPickupPoint,
} from "./cart";
import type { SiteConfig } from "@/types";
import { isTurnstileEnabled } from "./turnstile";
import { forwardTargets } from "./inboundForward";
import { db, isDbConfigured } from "./db";
import { isMailConfigured } from "./mail";
import {
	isBankTransferLive,
	isComgateLive,
	isFreeEbookLive,
	isPaidBookFileExposed,
	isPickupPointAvailable,
	SHOP,
} from "./shopConfig";
import { isFreeEbookEnabled } from "./bookConfig";
import { fetchSiteConfig } from "./content/api";

export type CheckState = "ok" | "warn" | "fail";

export interface Check {
	label: string;
	state: CheckState;
	detail: string;
}

const REQUIRED_TABLES = [
	"shop_orders",
	"shop_leads",
	"shop_payment_events",
	// Downloads are recorded best-effort and the insert is swallowed on
	// failure, so without this check a missing table reads as "nobody
	// downloaded anything" rather than as a broken counter.
	"shop_downloads",
	// The durable rate limiter fails open when its table is missing, so without
	// this check the shop would simply run unprotected and say nothing.
	"shop_rate_limit",
	"shop_order_items",
];

async function checkDatabase(): Promise<Check> {
	if (!isDbConfigured()) {
		return {
			label: "Databáze (Neon)",
			state: "fail",
			detail: "DATABASE_URL není nastavená, objednávky ani kontakty se neuloží.",
		};
	}
	try {
		const rows = (await db()`
			SELECT table_name FROM information_schema.tables
			WHERE table_schema = 'public' AND table_name = ANY(${REQUIRED_TABLES})
		`) as unknown as { table_name: string }[];
		const present = rows.map((row) => row.table_name);
		const missing = REQUIRED_TABLES.filter((name) => !present.includes(name));

		if (missing.length > 0) {
			return {
				label: "Databáze (Neon)",
				state: "fail",
				detail: `Připojeno, ale chybí tabulky: ${missing.join(", ")}. Spusť v Neonu db/schema.sql.`,
			};
		}
		return {
			label: "Databáze (Neon)",
			state: "ok",
			detail: "Připojeno, všechny tabulky existují.",
		};
	} catch (error) {
		return {
			label: "Databáze (Neon)",
			state: "fail",
			detail: `Připojení selhalo: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
}

/**
 * Actually reads the paid book, because every other check can pass while the
 * one file a customer pays for is unreachable. HEAD first; some stores answer
 * it with 405, so a one-byte ranged GET is the fallback.
 */
async function checkPaidBookFile(): Promise<Check> {
	const label = "Soubor placené knihy";

	if (!SHOP.paidBookFileUrl) {
		return {
			label,
			state: "warn",
			detail: "PAID_BOOK_FILE_URL není nastavená, kniha se neprodává.",
		};
	}
	if (isPaidBookFileExposed()) {
		return {
			label,
			state: "fail",
			detail: "Soubor leží ve veřejné části webu, stáhne ho kdokoli bez zaplacení.",
		};
	}

	try {
		let response = await fetch(SHOP.paidBookFileUrl, {
			method: "HEAD",
			signal: AbortSignal.timeout(8000),
		});
		if (!response.ok) {
			response = await fetch(SHOP.paidBookFileUrl, {
				headers: { Range: "bytes=0-0" },
				signal: AbortSignal.timeout(8000),
			});
		}
		if (!response.ok) {
			const auth = response.status === 401 || response.status === 403;
			return {
				label,
				state: "fail",
				detail: auth
					? `Úložiště vrátilo ${response.status}, vyžaduje token, který server neposílá. Nastav soubor jako veřejně čitelný.`
					: `Úložiště vrátilo ${response.status}, soubor není dostupný.`,
			};
		}
		const size = Number(response.headers.get("content-range")?.split("/")[1] || response.headers.get("content-length") || 0);
		return {
			label,
			state: "ok",
			detail: size > 0 ? `Čitelný (${(size / 1048576).toFixed(1)} MB).` : "Čitelný.",
		};
	} catch (error) {
		return {
			label,
			state: "fail",
			detail: `Nelze načíst: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
}

/**
 * Whether the free ebook is actually on offer, not just whether the file is
 * configured.
 *
 * These are two different things and only the first one matters to a visitor.
 * FREE_EBOOK_PATH has a hardcoded default, so the env side is always satisfied
 * and the old check could never fail. What really decides is the Sanity switch
 * read by isFreeEbookEnabled: it gates every lead-capture form on the site, and
 * its schema default is off. A site with that switch off serves the file
 * perfectly well to anyone holding the link while showing nobody a way to ask
 * for it, which looks exactly like "nobody wants the ebook".
 */
async function checkFreeEbook(): Promise<Check> {
	if (!isFreeEbookLive()) {
		return {
			label: "Free ebook",
			state: "warn",
			detail: "FREE_EBOOK_PATH není nastavená.",
		};
	}

	let siteConfig = null;
	try {
		siteConfig = await fetchSiteConfig("cs");
	} catch {
		return {
			label: "Free ebook",
			state: "warn",
			detail: `Soubor je na ${SHOP.freeEbookPath}, ale nastavení se nepodařilo načíst ze Sanity, takže nevím, jestli se formulář zobrazuje.`,
		};
	}

	if (!isFreeEbookEnabled(siteConfig)) {
		return {
			label: "Free ebook",
			state: "fail",
			detail:
				"Soubor je nahraný, ale v Sanity je vypnutý přepínač Free ebook available (Site config, Free ebook). Formuláře na odběr se nikde nezobrazují, takže o ebook nejde ani požádat.",
		};
	}

	return {
		label: "Free ebook",
		state: "ok",
		detail: `Nabízí se a servíruje z ${SHOP.freeEbookPath}.`,
	};
}

function checkTurnstile(): Check {
	if (isTurnstileEnabled()) {
		return {
			label: "Ochrana formuláře (Turnstile)",
			state: "ok",
			detail: "Zapnuto, formulář na knížku zdarma ověřuje návštěvníky.",
		};
	}
	// The site key ships with the code, so the secret is the only thing that
	// can be missing. Failing rather than warning: the widget exists and the
	// form is still open to the bot it was created to stop.
	return {
		label: "Ochrana formuláře (Turnstile)",
		state: "fail",
		detail: "Vypnuto: chybí TURNSTILE_SECRET ve Vercelu. Najdeš ho v Cloudflare u widgetu Turnstile.",
	};
}

function checkInboundForwarding(): Check {
	const label = "Přeposílání příchozí pošty";
	const secret = Boolean((import.meta.env.RESEND_WEBHOOK_SECRET || "").trim());
	const targets = forwardTargets();
	const site = (import.meta.env.SITE_URL || "https://svetzamalo.cz").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
	const usable = targets.filter((target) => !target.endsWith(`@${site}`));

	if (!secret) {
		return { label, state: "warn", detail: "Vypnuto: chybí RESEND_WEBHOOK_SECRET. Pošta na doménu zůstává jen v Resendu." };
	}
	if (usable.length === 0) {
		return {
			label,
			state: "fail",
			detail: "Není kam přeposílat: nastav INBOUND_FORWARD_TO nebo ADMIN_EMAILS na adresu mimo vlastní doménu.",
		};
	}
	return { label, state: "ok", detail: `Zapnuto, přeposílá se na ${usable.length} adresu(y).` };
}

/**
 * The shop's own prerequisites. Reported separately from the ebook's, because
 * one can be perfectly live while the other is not configured at all.
 */
async function checkShop(): Promise<Check[]> {
	let siteConfig: SiteConfig | null = null;
	try {
		siteConfig = await fetchSiteConfig("cs");
	} catch {
		return [
			{
				label: "Obchod se zbožím",
				state: "warn",
				detail: "Nastavení se nepodařilo načíst ze Sanity.",
			},
		];
	}

	const methods = enabledShippingMethods(siteConfig);
	const open = isShopOpen(siteConfig);

	const shop: Check = open
		? {
				label: "Obchod se zbožím",
				state: "ok",
				detail: `Otevřeno, ${methods.length} způsob(ů) doručení.`,
			}
		: {
				label: "Obchod se zbožím",
				state: "warn",
				detail:
					siteConfig?.shopEnabled !== true
						? "Vypnuto v Sanity (Site config, Shipping, Shop open). Katalog je vidět, objednat nejde."
						: "Není zapnutý žádný způsob doručení, takže objednávky neprojdou.",
			};

	const wantsPickup = methods.some((method) => requiresPickupPoint(method.code));
	const pickup: Check =
		!wantsPickup
			? {
					label: "Výdejní místa (Zásilkovna)",
					state: "ok",
					detail: "Nenabízí se, klíč není potřeba.",
				}
			: isPickupPointAvailable()
				? {
						label: "Výdejní místa (Zásilkovna)",
						state: "ok",
						detail: "PACKETA_API_KEY je nastavený, výběr místa funguje.",
					}
				: {
						label: "Výdejní místa (Zásilkovna)",
						state: "fail",
						detail:
							"V Sanity je zapnuté doručení na výdejní místo, ale chybí PACKETA_API_KEY. Zákazník si místo nevybere, takže se ta metoda vůbec nenabízí.",
					};

	return [shop, pickup];
}

export async function runReadinessChecks(): Promise<Check[]> {
	const [database, paidBookFile] = await Promise.all([
		checkDatabase(),
		checkPaidBookFile(),
	]);

	const email: Check = isMailConfigured()
		? { label: "E-maily (Resend)", state: "ok", detail: `Odesílá se z ${SHOP.contactEmail}.` }
		: {
				label: "E-maily (Resend)",
				state: "fail",
				detail: "RESEND_API_KEY není nastavený, zákazníkům nic nepřijde a odkaz musíš posílat ručně.",
			};

	const freeEbook = await checkFreeEbook();

	const bank: Check = isBankTransferLive()
		? {
				label: "Platba převodem",
				state: "ok",
				detail: `Účet ${SHOP.bankAccountDisplay || SHOP.bankIban}, ${SHOP.priceCzk} Kč.`,
			}
		: {
				label: "Platba převodem",
				state: "warn",
				detail: "Chybí číslo účtu nebo IBAN, případně soubor knihy.",
			};

	const comgate: Check = isComgateLive()
		? {
				label: "Platba kartou (Comgate)",
				state: SHOP.comgateTest ? "warn" : "ok",
				detail: SHOP.comgateTest
					? "Zapnuto v TESTOVACÍM režimu, skutečné platby neprojdou. Po otestování nastav COMGATE_TEST=false."
					: "Aktivní v produkčním režimu.",
			}
		: {
				label: "Platba kartou (Comgate)",
				state: "warn",
				detail: "Chybí COMGATE_MERCHANT / COMGATE_SECRET, případně soubor knihy.",
			};

	const adminLogin: Check = isEmailLoginAvailable()
		? {
				label: "Přihlášení do administrace",
				state: "ok",
				detail: isPasswordLoginAvailable()
					? "Odkazem na e-mail. Heslo zůstává jako záloha. Pokud ho nepotřebuješ, smaž ADMIN_PASSWORD."
					: "Odkazem na e-mail.",
			}
		: {
				label: "Přihlášení do administrace",
				state: isPasswordLoginAvailable() ? "warn" : "fail",
				detail: isPasswordLoginAvailable()
					? "Jen heslem. Doplň ADMIN_EMAILS a přihlašování se přepne na odkaz do e-mailu, který nejde uhodnout ani vynést."
					: "Není nastavené ani ADMIN_EMAILS, ani ADMIN_PASSWORD, administrace je nedostupná.",
			};

	const list = [
		adminLogin,
		checkPublicUrl(),
		database,
		email,
		freeEbook,
		paidBookFile,
		bank,
		comgate,
		checkComgateCredentials(),
		checkTurnstile(),
		checkInboundForwarding(),
		...(await checkShop()),
	];


	return list;
}

/**
 * Shows the values the shop actually resolved, not just whether a variable is
 * non-empty. A wrong SITE_URL is invisible in every other check while quietly
 * breaking payments: the gateway is told to call back at
 * ${SITE_URL}/api/comgate/callback, which overrides whatever is configured in
 * the Comgate portal, so the notification goes to the wrong host.
 */
function checkPublicUrl(): Check {
	const label = "Veřejná adresa webu";
	const url = SHOP.siteUrl;
	const pushUrl = `${url}/api/comgate/callback`;

	if (!/^https:\/\//i.test(url)) {
		return {
			label,
			state: "fail",
			detail: `SITE_URL je "${url}". Musí to být https adresa webu, jinak brána posílá potvrzení platby na špatné místo.`,
		};
	}

	let host = "";
	try {
		host = new URL(url).hostname;
	} catch {
		return {
			label,
			state: "fail",
			detail: `SITE_URL "${url}" není platná adresa.`,
		};
	}

	if (host.endsWith(".vercel.app")) {
		return {
			label,
			state: "fail",
			detail: `SITE_URL míří na náhledovou domenu ${host}. Brána bude posílat potvrzení tam. Nastav produkční doménu.`,
		};
	}

	return {
		label,
		state: "ok",
		detail: `${url} · brána posílá potvrzení na ${pushUrl}`,
	};
}

function checkComgateCredentials(): Check {
	const label = "Comgate přihlašovací údaje";
	if (!SHOP.comgateMerchant || !SHOP.comgateSecret) {
		return {
			label,
			state: "warn",
			detail: "COMGATE_MERCHANT nebo COMGATE_SECRET chybí.",
		};
	}
	const merchant = SHOP.comgateMerchant;
	const masked =
		merchant.length > 4 ? `${"*".repeat(merchant.length - 4)}${merchant.slice(-4)}` : "****";
	return {
		label,
		state: "ok",
		detail: `Merchant ${masked}, secret ${SHOP.comgateSecret.length} znaků. Testovací i produkční prostředí mají v Comgate vlastní údaje, zkontroluj, že sedí k režimu níže.`,
	};
}
