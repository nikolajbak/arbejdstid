# Arbejdstid

Timeregistrering for selvstændige med flere kunder: ur pr. kunde, poster
(udgifter, brændstof, kontantudlæg, betalinger), teams og CSV til fakturering.
Brugervejledning og engangsopsætning: `README.md`.

## Overblik

| | |
|---|---|
| Repo | `nikolajbak/arbejdstid` · lokalt `~/Arbejdstid` · direkte på `main` |
| Kører på | GitHub Pages → https://nikolajbak.github.io/arbejdstid/ · Cloudflare Worker `arbejdstid-push` + KV `ABONNEMENTER` → https://arbejdstid-push.arbejdstid-push.workers.dev |
| Data | Firebase `arbejdstid-dfdc6`: Firestore (`eur3`) + Auth (e-mail/adgangskode, kun inviterede) |
| Stack | Vanilla JS-moduler uden build · Firebase JS SDK · Worker i JS (`push/`) · tests med `node --test` |
| Betalte API'er | Gemini (gratisniveauet, nøgle uden fakturering) til kvitteringslæsning i workeren |

## Kommandoer

```bash
npm run emulatorer            # Firebase-emulatorer (auth + firestore); kræver openjdk@21
python3 -m http.server 8000   # appen → http://localhost:8000 (bruger emulatorerne)
npm test                      # ren logik: beregninger, CSV, synk, lagring
npm run test:regler           # firestore.rules mod emulatoren
npm run test:push             # workeren
cd push && npx wrangler dev --port 8787    # workeren lokalt (kræver push/.dev.vars)
```

## Arkitektur

| Del | Filer |
|---|---|
| Ren logik uden DOM (bruges af app og tests) | `core.js` |
| Opstart, login, faner | `app.js`, `konto.js`, `tilstand.js`, `ui.js` |
| Fanerne | `tid.js`, `historik.js`, `kunder.js`, `indstillinger.js` |
| Ark | `vaelger.js`, `registrering.js`, `post.js`, `opgave.js`, `godkend.js`, `teamark.js`, `profil.js` |
| Firestore og synk | `firebase.js`, `firebase-config.js` (offentlig med vilje), `sky.js`, `store.js`, `team.js` |
| Kvitteringer | `billede.js`, `kvittering.js` → workerens `push/src/kvittering.js` (Gemini) |
| Push | `push.js`, `pushkoe.js`, `push-config.js` → `push/src/` (`index.js`, `send.js`, `token.js`, `team.js`) |
| Sjakbejs, udbetalinger og lønkortet (beregning i `core.js`: `loenOversigt`) | `loen.js` |
| Markering af det, der venter, på tværs af teams | `markering.js` (lytter pr. team, tal på »Mig ▾«, kort på Tid, tal på appens ikon) |
| Sikkerhedsregler | `firestore.rules` (tests i `tests/regler/`) |
| Offline og opdatering | `sw.js` (`FILER`) |

## Udrulning

- **Appen:** push til `main` → GitHub Pages. Intet versionsnummer: appen
  starter fra service workerens cache, spørger ved opstart (og når den kommer
  frem igen) om nyt og genindlæser selv ved ændrede filer — første åbning efter
  en udgivelse genindlæser derfor én gang.
  **En ny `.js`-fil skal med i `FILER` i `sw.js`**, ellers virker den ikke
  offline.
- **`firestore.rules`:** udgives af GitHub Actions (`.github/workflows/regler.yml`),
  når filen ændres på `main`, efter regeltestene. Kræver repo-secret
  `FIREBASE_SERVICE_ACCOUNT`. Udgives reglerne ikke, afviser Firestore de nye
  felter — appen udgives samtidig, så tjek at workflowet »Regler« er grønt.
  Manuelt: kør workflowet eller
  `npx firebase deploy --only firestore:rules --project arbejdstid-dfdc6`.
- **Workeren:** udgives af GitHub Actions (`.github/workflows/worker.yml`), når
  `push/` ændres på `main`, efter workerens tests. Kræver repo-secrets
  `CLOUDFLARE_API_TOKEN` og `CLOUDFLARE_ACCOUNT_ID`. Manuelt: kør workflowet
  »Worker« eller `cd push && npx wrangler deploy`.

## Data og hemmeligheder

- Hver brugers data ligger under brugerens egen konto; teams deler kunder,
  opgaver, poster og saldo, og har desuden `sjakbejs`, `loen` og samlingen `udbetalinger`. Godkendte brugere står i samlingen `godkendte`
  (dokument-id = e-mail med små bogstaver).
- Worker-secrets (`npx wrangler secret put`): `VAPID_PRIVATE`,
  `VAPID_SUBJECT`, `GEMINI_API_KEY`. Lokalt i `push/.dev.vars` (gitignored,
  skabelon i `.dev.vars.example`).
- Offentligt med vilje: `VAPID_PUBLIC` (`push/wrangler.toml` og
  `push-config.js`), `firebase-config.js`.
- KV `ABONNEMENTER` rummer også Geminis modelliste og modelhelbred
  (`gemini:…`).

## Faldgruber

- **Afrunding pr. arbejdsdag** (Nikolaj 2026-11-18): hver registrering viser
  og tæller sine faktiske minutter (`durationMs`/`amountOf`). Dagens sum for
  samme kunde og person rundes op til nærmeste kvarter, mindst 15 min;
  afventende for sig. Tillægget (`dagsAfrunding` i `core.js`) ligger på dagens
  sidste registrering til dens timepris og indgår i alle summer via
  `dagsTider`; i CSV er det en egen række »Afrunding til kvarter«. Rækker
  summer derfor ikke til dagens total. Start/slut gemmes præcist.
- **Særlige timepriser** (`satser` på kunden: ugedage, tidsrum, helligdage) vælges i
  lokal tid; højeste pris vinder. Tid, der krydser en grænse, gemmes som flere
  registreringer (`tidsstykker` i `core.js`); de indgår i dagsoprundingen som
  alle andre, så delingen ikke giver ekstra kvarterer.
- **Betalinger dækker ældste tid og udgifter først**; derfra kommer
  »Afregnet«/»Delvist afregnet« og »afregnet til og med«.
- **Tid for en anden** venter på personens godkendelse og tæller ikke i
  saldoen før.
- **Løn til teamet** (Nikolaj 2026-11-23, spec `docs/superpowers/specs/2026-11-23-sjakbejs-design.md`):
  lønnen er kundens timepris 1:1 uden moms (Nikolaj 2026-12-18, erstatter fast timeløn pr. person),
  dvs. registreringens `timepris` × den rundede tid fra `dagsTider`. `team.loen` bruges ikke
  længere (reglerne tillader stadig feltet). Intet skjules for almindelige medlemmer. Kun
  `team.sjakbejs` må skrive `teams/{id}/udbetalinger` — samlingen findes kun i teams (`TEAM_SAMLINGER` i `sky.js`),
  og en afvist lytter på den giver en tom liste i stedet for »ude af teamet«.
- **Lønudbetaling** (Nikolaj 2026-12-18): penge går altid kunde → sjakbejs → medarbejder, så
  `loenOversigt` trækker ikke kontanter fra, og i teams taster kun sjakbejsen kontanter. Udlæg
  uden kunde (`kundeId: ''`, »Udlæg til teamet«) refunderes og faktureres ikke. »Udbetal løn«
  regner til og med en dato (`tilOgMed` på udbetalingen) og trækker alle udbetalinger fra.
  Kun sjakbejsen selv kan fjerne sjakbejsen fra `medlemmer`. Sjakbejsen kan betale sig selv.
- **Gemini-modellen vælges som i Kalorietælleren:** nyeste Flash, nøglen har
  adgang til, med kapløb og helbred pr. model.
- Emulatorerne kræver Java: `PATH` sættes i npm-scripterne til
  `/opt/homebrew/opt/openjdk@21/bin`.
- Notifikationer på iPhone virker kun, når appen er åbnet fra hjemmeskærmen. Det samme gælder tallet på
  ikonet (Badging API).
- **Tallet på ikonet** (2026-11-23): appen sætter det rigtige tal (ventende i alle teams + invitationer) og
  sender det til service workeren, der gemmer det i cachen `arbejdstid-maerke` (ryddes ikke ved `activate`).
  Mens appen ikke er fremme, lægger `sw.js` notifikationens `antal` til ved `slags` `afventer`/`invitation`
  — derfor sender workeren `slags` og `antal` med i push-indholdet. Tallet kan være for højt, til appen åbnes.
- **Opstarten må ikke vente på nettet** (2026-11-20): med »netværk først« og
  3 s ventetid pr. fil i 5 importtrin, plus `getDoc` på godkendelse og profil
  (Firestore venter op til ca. 10 s på dårligt net) kunne opstarten tage
  15–25 s på dårlig dækning. Nu: cache først i `sw.js`, godkendelsen fra
  enhedens kopi (`hentGodkendelse`), `sikrProfil` i baggrunden efter første
  login og højst 1,5 s ventetid på fornyelse af adgangsbeviset. Målt lokalt:
  ca. 0,3 s til Tid er tegnet, også med 5 s forsinkelse pr. fil på serveren.

## Konventioner

- Dansk i brugerflade, filnavne og funktionsnavne. Hver fil starter med en
  kommentar om, hvad den er.
- Ren logik i `core.js` med tests; DOM-kode i de øvrige moduler.
- Planer og specs fra superpowers-skills ligger i `docs/superpowers/`.
- **Tokenforbrugende kørsler ligger uden for Anthropics spidstid** (Nikolaj 2026-10-23): hverdage 05–11 PT ≈ 14–20 dansk tid. En planlagt kørsel, der kalder en model (routine, Actions, pg_cron → edge-funktion), startes ikke man–fre kl. 12:00–18:59 UTC (dækker både sommer- og vintertid); weekenden er fri. Brugerudløste og tidskritiske kørsler (kundebeskeder, ordrer, påmindelser på et fast klokkeslæt) er undtaget. Ingen planlagte modelkald pr. 2026-10-23; Gemini kaldes kun, når brugeren beder om det.
