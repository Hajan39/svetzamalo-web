// The follow-up sequence for people who took the free ebook. Four mails over
// two weeks that walk from "here is one mistake" to "here is the whole method",
// ending on the paid book. Content lives here as plain functions so it can be
// unit-tested and previewed without a database or a mail provider.
import { SHOP } from "./shopConfig";

export interface SequenceLead {
	email: string;
	sequence_step: number;
	unsubscribe_token: string;
}

export interface SequenceStep {
	/** Days after the previous mail (the free ebook counts as day 0). */
	daysAfterPrevious: number;
	subject: string;
	heading: string;
	html: (lead: SequenceLead) => string;
	text: (lead: SequenceLead) => string;
}

const bookUrl = `${SHOP.siteUrl}/book/kompletni-pruvodce`;
const p = (html: string) => `<p style="margin:0 0 12px;">${html}</p>`;
const link = (href: string, label: string) =>
	`<a href="${href}" style="color:#0f6cbd;font-weight:600;">${label}</a>`;

export function unsubscribeUrl(lead: Pick<SequenceLead, "unsubscribe_token">) {
	return `${SHOP.siteUrl}/api/unsubscribe?token=${encodeURIComponent(lead.unsubscribe_token)}`;
}

export const LEAD_SEQUENCE: SequenceStep[] = [
	{
		daysAfterPrevious: 2,
		subject: "Chyba, kterou na účtence nenajdeš",
		heading: "Kde na cestách mizí peníze, aniž si toho všimneš",
		html: () =>
			p("Jedna z deseti chyb v knížce je zrádná tím, že není vidět. Peníze ti neutíkají za hotel ani za letenku, ale <strong>při placení samotném</strong>.") +
			p("Směnárna na letišti. Terminál, který se zeptá, jestli chceš platit v korunách (nechceš, nikdy). Karta s poplatkem za každý výběr. Každá ta částka je malá, ale za týden z nich je klidně tisícovka.") +
			p("Co s tím? Pořiď si kartu bez poplatků za platby v cizí měně, plať a vybírej vždycky v místní měně a přepočet na terminálu odmítni. Tři pravidla, žádné výjimky.") +
			p(`Podrobně to rozebíráme v ${link(bookUrl, "Kompletním průvodci")} v kapitole o penězích. Píšeme tam i to, které karty se dnes vyplatí a kolik hotovosti si vzít s sebou.`),
		text: () =>
			`Kde na cestách mizí peníze, aniž si toho všimneš\n\nPeníze ti neutíkají za hotel ani za letenku, ale při placení samotném: směnárna na letišti, přepočet měny na terminálu, poplatky za výběr.\n\nCo s tím? Karta bez poplatků, platby a výběry vždycky v místní měně a přepočet na terminálu odmítnout.\n\nPodrobně v Kompletním průvodci: ${bookUrl}`,
	},
	{
		daysAfterPrevious: 3,
		subject: "Proč vznikl Kompletní cestovatelský průvodce",
		heading: "Z každé cesty jsme si přivezli seznam chyb",
		html: () =>
			p("Web Svět za málo píšeme s Katkou od roku 2020. Cestovat jsme začali jako studenti skoro bez peněz. Za deset let z toho bylo 46 zemí a skoro dva roky v Austrálii a na Novém Zélandu. Z každé cesty jsme si přivezli seznam věcí, které příště uděláme levněji a líp. A ten seznam se pořád opakoval: doklady na poslední chvíli, letenka koupená ve špatný týden, pojištění vybrané podle ceny, a ne podle toho, co kryje.") +
			p("Články na webu jsou vždycky o jedné zemi nebo jednom tématu. Průvodce je celý ten seznam pohromadě a v pořadí, v jakém cestu opravdu plánuješ: kam, kdy, za kolik, s jakými doklady, pojištěním a kartou. A co dělat, když se něco pokazí.") +
			p(`Má 235 stran a 22 kapitol a po zaplacení ti přijde e-mailem v PDF. ${link(bookUrl, "Podívej se, co všechno v něm je →")} Nebo si nejdřív ${link(`${SHOP.siteUrl}/downloads/ukazka-kompletni-cestovatelsky-pruvodce.pdf`, "stáhni ukázkovou kapitolu o penězích")}.`) +
			p(`O cestování taky přednášíme ve školách a knihovnách. Témata najdeš na stránce ${link(`${SHOP.siteUrl}/about`, "O nás")}.`),
		text: () =>
			`Z každé cesty jsme si přivezli seznam chyb\n\nWeb Svět za málo píšeme s Katkou od roku 2020. Za deset let jsme projeli 46 zemí a skoro dva roky žili v Austrálii a na Novém Zélandu. Průvodce je seznam všeho, co příště uděláme levněji a líp, v pořadí, v jakém cestu opravdu plánuješ.\n\n235 stran v PDF, po zaplacení přijde e-mailem: ${bookUrl}\nUkázková kapitola zdarma: ${SHOP.siteUrl}/downloads/ukazka-kompletni-cestovatelsky-pruvodce.pdf`,
	},
	{
		daysAfterPrevious: 3,
		subject: "Co v průvodci najdeš a jak si ho vyzkoušet zdarma",
		heading: "Celý postup za 490 Kč. A jedna kapitola zdarma, než se rozhodneš",
		html: () =>
			p("Ve zkratce, co v průvodci najdeš:") +
			`<ul style="margin:0 0 12px;padding-left:20px;">
<li>Plánování bez cestovky: výběr destinace, trasa, termín</li>
<li>Doklady a vstup do země, zdraví a pojištění</li>
<li>Letenky: kdy a kde hledat, chybné tarify, nízkonákladovky</li>
<li>Peníze a karty, ubytování a stravování</li>
<li>Balení, mobilní tarif, eSIM a offline aplikace</li>
<li>Pro pokročilé: luxusní destinace za rozumné peníze a práce na cestách</li>
</ul>` +
			p(`Nechceš kupovat zajíce v pytli? ${link(`${SHOP.siteUrl}/downloads/ukazka-kompletni-cestovatelsky-pruvodce.pdf`, "Stáhni si zdarma celou kapitolu o penězích")}. Stejně podrobně je psaná celá kniha.`) +
			p(`${link(bookUrl, "Koupit průvodce za 490 Kč →")} Zaplatíš kartou nebo převodem a PDF ti přijde e-mailem.`),
		text: () =>
			`Celý postup za 490 Kč\n\nPlánování, doklady, zdraví a pojištění, letenky, peníze, ubytování, balení a aplikace i cestování pro pokročilé.\n\nUkázková kapitola zdarma: ${SHOP.siteUrl}/downloads/ukazka-kompletni-cestovatelsky-pruvodce.pdf\n\nKoupit: ${bookUrl}`,
	},
	{
		daysAfterPrevious: 6,
		subject: "Poslední zpráva o průvodci",
		heading: "O průvodci ti píšeme naposledy",
		html: () =>
			p("Slíbili jsme, že nebudeme otravovat, takže o průvodci píšeme naposledy. Dál ti budeme posílat jen nové články a tipy a i ty můžeš jedním klikem odhlásit.") +
			p("Jestli se v příštích měsících někam chystáš, vyplatí se mít průvodce po ruce už teď. Letenky i pojištění se řeší dřív, než by člověk čekal.") +
			p(`${link(bookUrl, "Kompletní cestovatelský průvodce →")} Stojí 490 Kč a po zaplacení ti přijde e-mailem v PDF.`) +
			p("Díky, že nás čteš. Šťastnou cestu!"),
		text: () =>
			`O průvodci ti píšeme naposledy\n\nJestli se v příštích měsících někam chystáš, vyplatí se mít průvodce po ruce už teď.\n\n${bookUrl}\n490 Kč, po zaplacení přijde e-mailem v PDF.\n\nDíky, že nás čteš.`,
	},
];

/** The step a lead should receive next, or undefined once the sequence is done. */
export function nextStepFor(lead: Pick<SequenceLead, "sequence_step">): SequenceStep | undefined {
	return LEAD_SEQUENCE[lead.sequence_step];
}

/** Days until the step after `stepIndex`, or null when that was the last one. */
export function daysUntilFollowing(stepIndex: number): number | null {
	return LEAD_SEQUENCE[stepIndex + 1]?.daysAfterPrevious ?? null;
}

export function unsubscribeFooter(lead: SequenceLead) {
	const url = unsubscribeUrl(lead);
	return {
		html: `<p style="margin:16px 0 0;font-size:12px;color:#5a6b7b;">Tyhle e-maily ti chodí, protože jsme ti z webu Svět za málo posílali knížku nebo ukázku zdarma. <a href="${url}" style="color:#5a6b7b;">Odhlásit se</a> můžeš jedním klikem.</p>`,
		text: `\n\nOdhlásit se: ${url}`,
		url,
	};
}
