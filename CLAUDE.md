# Pokyny pro práci na svetzamalo.cz

## Texty

Každý český text pro web (články a průvodci v Sanity, texty v `src/i18n`, e-maily, popisky v obchodě) se píše a upravuje podle skillu `.claude/skills/anti-ai-slop-cz/SKILL.md`. Před odevzdáním projdi jeho kontrolní otázky a při pochybnosti o výrazu seznam v `references/zakazana-slova.md`. Platí to i pro drobné úpravy existujícího textu.

K tomu pravidla webu:

- Tykáme čtenáři.
- Žádné emoji a žádné dlouhé pomlčky (— ani –).
- Nadpisy jsou krátká jmenná spojení ("Počasí a sezóna", ne "Kdy jet").
- Fakta, ceny, jízdní řády a pravidla vstupu musí mít zdroj. Co se nepodařilo ověřit, do textu nepatří, nebo je označené jako orientační s rokem zdroje.
- Dojmy z místa ("příjemná atmosféra", "hezká pláž") píšeme jen z vlastní zkušenosti autorů, ne z rešerše.
- Průvodci zeměmi drží stavbu existujících (Dominikánská republika, Vietnam, Malajsie): Praktické informace, Doprava, Ceny, Stravování, Místa k navštívení. Webové adresy v textu jsou odkazy.

Skill pochází z https://github.com/nowork-ai/anti-ai-slop-cz (licence MIT, kopie je u skillu).

## Nasazení

Změny jdou přes pull request do `main`. Vercel nasadí produkci až po zeleném checku `verify` (testy, `astro check`, build).
