# Redesign webu Svět za málo (11/2026)

Podklad: nahrávka rozhovoru majitelů (21. 11. 2026) a mockupy schválené v prohlížeči.

## Proč

Web působil „celý bílý, nikoho to nebude bavit číst“, texty zněly jako AI, ebook zdarma nebyl vidět
a prodejní stránka knihy byla krátká. Cíl: teplejší a barevnější web, který víc lidí dovede ke
stažení knížky zdarma (e-mail) a ke koupi průvodce.

## Rozhodnutí majitele

| Oblast | Rozhodnutí |
|---|---|
| Paleta | mořská `#1F6F8B` + písková `#FBF6EE` / `#F3EBDD` + korál `#E8735A` na tlačítka koupě |
| Písmo | nadpisy Fraunces, text Inter |
| Hlavička | logo + nápis „Svět za málo“ i na mobilu |
| Homepage | varianta B: velká fotka se sloganem, pod ní karta s knížkou zdarma (3D kniha + formulář) |
| Prodejní stránka | dlouhá, 4× „Chci průvodce“, cena poprvé až u druhého tlačítka |
| Začátek prodejní stránky | varianta B: fotka přírody + kniha přes ni; konkrétní fotku vybere majitel na konci |
| Opakovaná tlačítka | varianta B: karta s malou knihou a cenou |
| Vyskakovací okno | varianta A: zespodu; jednou za 30 dní, ~15 s po příchodu; ne na stránkách obchodu, ne po zadání e-mailu nebo nákupu |
| Texty | delší, v první osobě (Jan a Kateřina), bez „Materiál zdarma“, „Co budeš umět“, „tenhle článek řeší jednu věc“ |

## Moje rozhodnutí (ke kontrole)

- Kapitálkové nadpisy nad sekcemi nahrazeny kurzívou Fraunces v korálové barvě (celý web jednou změnou).
- Svislé mezery sekcí zmenšeny cca o čtvrtinu (podle „hodně velké okraje“).
- Tlačítka jsou zaoblená („pill“); hlavní akce koupě/stažení korálové, navigační mořské.
- Články bez obrázku ukazují barevný přechod místo opakovaného titulku.
- Typ článku „destination-guide“ se zobrazuje česky („Průvodce destinací“).
- 3D kniha je čistě CSS nad stávající obálkou, žádné nové obrázky ani knihovny.

## Mimo rozsah / čeká na majitele

- ~~Fotka přírody pro prodejní stránku~~: vybrána fotka z cesty 03/2022 (vodopád), `public/images/hero/kniha-priroda-hero.webp`.
- Úvodní fotky Srí Lanky a Vietnamu a obrázky 9 článků bez coveru: potřebují Sanity tokeny v `.env`.
- Lifestyle fotky knihy (člověk čte, iPad na stole): nemáme podklady.
- Reference/citace čtenářů: v repu nejsou, nevymýšlíme.
