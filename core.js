// Ren logik uden DOM. Bruges af både app.js og tests.

const TIME_MS = 3600000;
const KVARTER_MS = 15 * 60000;

// Tiden der faktureres. Hver registrering tæller sine faktiske minutter; oprundingen
// sker pr. arbejdsdag: en dags registreringer for samme kunde og person lægges
// sammen og rundes op til nærmeste kvarter, mindst ét. Afventende rundes for sig,
// til de er godkendt. Tillægget lægges på dagens sidste registrering (efter start)
// og faktureres til dens timepris. Start og slut gemmes uændret.
const opKvarter = (ms) => Math.max(1, Math.ceil(ms / KVARTER_MS)) * KVARTER_MS;

// Dagens oprunding pr. registrering, der bærer den (Map nøglet på objektet; kun
// registreringer med et tillæg over nul er med).
export function dagsAfrunding(registreringer) {
  const grupper = new Map();
  for (const e of registreringer) {
    const g = `${dayKey(e.start)}|${e.kundeId}|${e.person ?? ''}|${e.afventer ? 1 : 0}`;
    if (!grupper.has(g)) grupper.set(g, []);
    grupper.get(g).push(e);
  }
  const tillaeg = new Map();
  for (const liste of grupper.values()) {
    const sum = liste.reduce((n, e) => n + durationMs(e), 0);
    const sidste = liste.reduce((a, b) => (new Date(b.start) - new Date(a.start) || (b.id > a.id ? 1 : -1)) > 0 ? b : a);
    const ms = opKvarter(sum) - sum;
    if (ms > 0) tillaeg.set(sidste, ms);
  }
  return tillaeg;
}

// Den fakturerede tid pr. registrering inkl. dagens oprunding (Map nøglet på objektet).
export function dagsTider(registreringer) {
  const tillaeg = dagsAfrunding(registreringer);
  return new Map(registreringer.map((e) => [e, durationMs(e) + (tillaeg.get(e) ?? 0)]));
}

export const AFRUNDING = 'Afrunding til kvarter';

// Én registrerings faktiske tid, uden oprunding.
export const durationMs = (entry) => new Date(entry.slut) - new Date(entry.start);

// Kunder med moms betaler 25 % oven i timeprisen. kunder kan udelades, så er det uden moms.
export const MOMS = 0.25;

export const medMoms = (kunder, kundeId) => kunder.find((k) => k.id === kundeId)?.moms === true;

const beloebFor = (entry, ms, kunder) => (ms / TIME_MS) * entry.timepris * (medMoms(kunder, entry.kundeId) ? 1 + MOMS : 1);

// Én registrerings beløb for de faktiske minutter, uden oprunding.
export function amountOf(entry, kunder = []) {
  return beloebFor(entry, durationMs(entry), kunder);
}

// --- Flere timepriser ----------------------------------------------------------------
// En kunde kan have satser ud over timeprisen: { navn, timepris, dage, fra, til, helligdage }.
// dage er ugedage som getDay (0 = søndag). fra/til er "TT:MM"; tomme betyder hele døgnet,
// og til før fra går over midnat. Rammer flere satser, gælder den højeste pris.
// Alt regnes i enhedens lokale tid.

const DAG_MS = 86400000;
const KLOKKEN = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutter = (tt) => Number(tt.slice(0, 2)) * 60 + Number(tt.slice(3));

export const gyldigSats = (s) => !!s && typeof s.navn === 'string' && s.navn.trim() !== ''
  && typeof s.timepris === 'number' && Number.isFinite(s.timepris) && s.timepris >= 0
  && Array.isArray(s.dage) && s.dage.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  && (s.dage.length > 0 || s.helligdage === true)
  && ((s.fra === '' && s.til === '') || (KLOKKEN.test(s.fra ?? '') && KLOKKEN.test(s.til ?? '')))
  && (s.helligdage == null || typeof s.helligdage === 'boolean');

const satserPaa = (kunde) => (Array.isArray(kunde?.satser) ? kunde.satser.filter(gyldigSats) : []);

// Påskedag efter den gregorianske kalender (anonym algoritme).
function paaskedag(aar) {
  const a = aar % 19, b = Math.floor(aar / 100), c = aar % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
  const maaned = Math.floor((hh + l - 7 * m + 114) / 31), dag = ((hh + l - 7 * m + 114) % 31) + 1;
  return new Date(aar, maaned - 1, dag);
}

// Officielle danske helligdage. Store bededag er afskaffet fra 2024.
export function erHelligdag(dato) {
  const aar = dato.getFullYear(), md = dato.getMonth(), dg = dato.getDate();
  if ((md === 0 && dg === 1) || (md === 11 && (dg === 25 || dg === 26))) return true;
  const p = paaskedag(aar);
  const forskydninger = [-3, -2, 0, 1, 39, 49, 50];
  if (aar < 2024) forskydninger.push(26);
  return forskydninger.some((n) => { const x = new Date(aar, p.getMonth(), p.getDate() + n); return x.getMonth() === md && x.getDate() === dg; });
}

const dagGaelder = (s, dag) => s.dage.includes(dag.getDay()) || (s.helligdage === true && erHelligdag(dag));

// Tidsrummet satsen dækker, når det begynder på dagen dag (lokal midnat).
function vindue(s, dag) {
  const fra = s.fra ? minutter(s.fra) : 0;
  let til = s.til ? minutter(s.til) : 0;
  if (til <= fra) til += 24 * 60;
  const y = dag.getFullYear(), m = dag.getMonth(), d = dag.getDate();
  return [new Date(y, m, d, 0, fra).getTime(), new Date(y, m, d, 0, til).getTime()];
}

const midnat = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const dagenFoer = (dag) => new Date(dag.getFullYear(), dag.getMonth(), dag.getDate() - 1);

// Timeprisen på et tidspunkt: { timepris, navn }, hvor navn er null for den normale.
export function satsVed(kunde, tid) {
  const ms = new Date(tid).getTime();
  let bedst = { timepris: kunde?.timepris ?? 0, navn: null };
  const idag = midnat(ms);
  for (const s of satserPaa(kunde)) {
    const rammer = [idag, dagenFoer(idag)].some((dag) => {
      if (!dagGaelder(s, dag)) return false;
      const [a, b] = vindue(s, dag);
      return ms >= a && ms < b;
    });
    if (rammer && (bedst.navn === null || s.timepris > bedst.timepris)) bedst = { timepris: s.timepris, navn: s.navn };
  }
  return bedst;
}

// Deler start–slut ved satsernes grænser: [{ start, slut, timepris }], ens priser samlet.
export function tidsstykker(kunde, start, slut) {
  const a = new Date(start).getTime(), b = new Date(slut).getTime();
  const satser = satserPaa(kunde);
  const graenser = new Set([a, b]);
  if (satser.length) {
    for (let dag = dagenFoer(midnat(a)); dag.getTime() <= b; dag = new Date(dag.getFullYear(), dag.getMonth(), dag.getDate() + 1)) {
      for (const s of satser) for (const g of vindue(s, dag)) if (g > a && g < b) graenser.add(g);
    }
  }
  const punkter = [...graenser].sort((x, y) => x - y);
  const stykker = [];
  for (let i = 0; i < punkter.length - 1; i++) {
    const timepris = satsVed(kunde, punkter[i]).timepris;
    const sidste = stykker[stykker.length - 1];
    if (sidste && sidste.timepris === timepris) sidste.slut = punkter[i + 1];
    else stykker.push({ start: punkter[i], slut: punkter[i + 1], timepris });
  }
  return stykker.map((x) => ({ start: new Date(x.start).toISOString(), slut: new Date(x.slut).toISOString(), timepris: x.timepris }));
}

// pris er enten en fast timepris eller kunden, hvis satser så afgør prisen.
const stykkerFor = (pris, start, slut) => (typeof pris === 'number' ? [{ start, slut, timepris: pris }] : tidsstykker(pris, start, slut));

// --- Poster: penge på en kunde ud over tiden ---------------------------------------

// Noten til en læst kvittering: butikken og varerne med pris, fx "Netto: Mælk 12,50, Brød 20,00".
export function kvitteringNote(k) {
  const varer = (k.varer ?? []).map((v) => (v.beloeb ? `${v.navn} ${v.beloeb.toFixed(2).replace('.', ',')}` : v.navn)).join(', ');
  return [k.butik, varer].filter(Boolean).join(': ');
}

export const POST_TYPER = { udgift: 'Udgift', braendstof: 'Brændstof', kontant: 'Kontantudlæg', betaling: 'Betaling' };

// Opgaver på en kunde går fra idé over godkendt til udført, i den rækkefølge.
export const OPGAVE_NIVEAUER = { ide: 'Idé', godkendt: 'Godkendt', udfoert: 'Udført' };

// Udgifter lægges til det, kunden skylder; kontanter og betalinger trækkes fra.
export function postBeloeb(p) {
  return p.type === 'kontant' || p.type === 'betaling' ? -p.beloeb : p.beloeb;
}

// Hvad hver kunde skylder over al tid. Kunder i nul udelades.
export function saldoer(registreringer, poster, kunder) {
  const pr = new Map();
  const laeg = (id, kr) => pr.set(id, (pr.get(id) ?? 0) + kr);
  const tid = dagsTider(registreringer);
  for (const r of registreringer) laeg(r.kundeId, beloebFor(r, tid.get(r), kunder));
  for (const p of poster) if (p.kundeId) laeg(p.kundeId, postBeloeb(p));
  return [...pr]
    .filter(([, saldo]) => Math.abs(saldo) >= 0.005)
    .map(([kundeId, saldo]) => ({ kundeId, navn: kunder.find((k) => k.id === kundeId)?.navn ?? '(slettet)', saldo }))
    .sort((a, b) => a.navn.localeCompare(b.navn, 'da'));
}

// Hvad der er afregnet: hver kundes betalinger og kontantudlæg dækker det ældste
// arbejde og de ældste udgifter først. Giver pr. registrering/post (kun dem, der
// lægges til saldoen) 'afregnet' eller 'delvis'; åbne er udeladt. rest er, hvad der
// mangler på de delvise. afregnetTil er pr. kunde den sidste dag, hvor alt til og med
// er afregnet.
export function afregning(registreringer, poster, kunder = []) {
  const pr = new Map();
  const kunde = (id) => {
    if (!pr.has(id)) pr.set(id, { kredit: 0, linjer: [] });
    return pr.get(id);
  };
  const tider = dagsTider(registreringer);
  for (const r of registreringer) kunde(r.kundeId).linjer.push({ id: r.id, tid: new Date(r.start).getTime(), dag: dayKey(new Date(r.start)), kr: beloebFor(r, tider.get(r), kunder) });
  for (const p of poster) {
    if (!p.kundeId) continue;
    const kr = postBeloeb(p);
    if (kr < 0) kunde(p.kundeId).kredit -= kr;
    else kunde(p.kundeId).linjer.push({ id: p.id, tid: new Date(`${p.dato}T00:00`).getTime(), dag: p.dato, kr });
  }
  const status = new Map();
  const rest = new Map();
  const afregnetTil = new Map();
  for (const [kundeId, { kredit, linjer }] of pr) {
    linjer.sort((a, b) => a.tid - b.tid);
    let sum = 0;
    let i = 0;
    for (; i < linjer.length; i++) {
      const l = linjer[i];
      if (sum + l.kr > kredit + 0.005) {
        if (sum < kredit - 0.005) {
          status.set(l.id, 'delvis');
          rest.set(l.id, sum + l.kr - kredit);
        }
        break;
      }
      sum += l.kr;
      status.set(l.id, 'afregnet');
    }
    // Sidste afregnede dag, der ikke også har noget åbent.
    const aaben = linjer[i]?.dag;
    const sidste = linjer.slice(0, i).reverse().find((l) => l.dag !== aaben);
    if (sidste) afregnetTil.set(kundeId, sidste.dag);
  }
  return { status, rest, afregnetTil };
}

// Alt om én kunde over al tid: saldo, tid og udestående pr. opgave, det udestående
// (ældste først), det afregnede (nyeste først) og betalingerne (nyeste først).
// Linjer er { slags: 'registrering' | 'post', x, dag, kr, aabent }.
export function kundeOversigt(kundeId, registreringer, poster, opgavetyper, kunder = []) {
  const regs = registreringer.filter((r) => r.kundeId === kundeId);
  const psts = poster.filter((p) => p.kundeId === kundeId);
  const { status, rest, afregnetTil } = afregning(regs, psts, kunder);
  const aabent = (id, kr) => (status.get(id) === 'afregnet' ? 0 : status.get(id) === 'delvis' ? rest.get(id) : kr);
  const typer = new Map();
  const linjer = [];
  const tider = dagsTider(regs);
  for (const r of regs) {
    const kr = beloebFor(r, tider.get(r), kunder);
    const l = { slags: 'registrering', x: r, tid: new Date(r.start).getTime(), dag: dayKey(new Date(r.start)), kr, aabent: aabent(r.id, kr) };
    linjer.push(l);
    if (!typer.has(r.opgavetypeId)) typer.set(r.opgavetypeId, { opgavetypeId: r.opgavetypeId, navn: typeNavn(opgavetyper, r.opgavetypeId), ms: 0, kr: 0, aabent: 0 });
    const ty = typer.get(r.opgavetypeId);
    ty.ms += tider.get(r);
    ty.kr += kr;
    ty.aabent += l.aabent;
  }
  const afregninger = [];
  for (const p of psts) {
    const kr = postBeloeb(p);
    if (kr < 0) afregninger.push(p);
    else linjer.push({ slags: 'post', x: p, tid: new Date(`${p.dato}T00:00`).getTime(), dag: p.dato, kr, aabent: aabent(p.id, kr) });
  }
  linjer.sort((a, b) => a.tid - b.tid);
  const sum = (liste, f) => liste.reduce((n, x) => n + f(x), 0);
  const udestaaende = linjer.filter((l) => l.aabent >= 0.005);
  return {
    saldo: sum(linjer, (l) => l.kr) - sum(afregninger, (p) => p.beloeb),
    afregnetTil: afregnetTil.get(kundeId) ?? null,
    status,
    opgaver: [...typer.values()].sort(typeOrden),
    udestaaende,
    udestaaendeKr: sum(udestaaende, (l) => l.aabent),
    afregnet: linjer.filter((l) => l.aabent < 0.005).reverse(),
    afregninger: afregninger.sort((a, b) => (a.dato < b.dato ? 1 : -1)),
    betalt: sum(afregninger, (p) => p.beloeb),
  };
}

// --- Løn til teamet ------------------------------------------------------------------
// Lønnen følger kundens timepris 1:1 uden moms (Nikolaj 2026-12-18): sjakbejsen skylder hver
// person den rundede tid × registreringens timepris, plus personens udlæg (udgifter og
// brændstof), minus udbetalinger. Kundens penge går altid til sjakbejsen.

// Pr. person: { person, ms, msAfventer, linjer, optjent, udlaeg, udbetalt, tilGode, sidstTilOgMed }.
// tilOgMed (dato eller null): kun tid og udlæg til og med den dag tæller; alle udbetalinger
// trækkes fra, så ændringer bagud i tiden kommer med ved næste udbetaling.
// linjer: optjent pr. kunde og timepris, { kundeId, sats, ms, kr }. Tiden rundes som over for
// kunden (dagsTider), og afventende rundes for sig. Kontanter fra kunder går til sjakbejsen
// og trækkes ikke fra lønnen. Medlemmerne i teamets rækkefølge, derefter tidligere
// personer med noget åbent.
export function loenOversigt(team, registreringer, poster, udbetalinger, tilOgMed = null) {
  const med = (dag) => !tilOgMed || dag <= tilOgMed;
  const pr = new Map();
  const person = (uid) => {
    if (!pr.has(uid)) pr.set(uid, { person: uid, ms: 0, msAfventer: 0, linjer: new Map(), optjent: 0, udlaeg: 0, udbetalt: 0, tilGode: 0, sidstTilOgMed: null });
    return pr.get(uid);
  };
  for (const uid of team?.medlemmer ?? []) person(uid);
  const regs = registreringer.filter((r) => r.person && med(dayKey(new Date(r.start))));
  const tider = dagsTider(regs);
  for (const r of regs) {
    const p = person(r.person);
    const ms = tider.get(r);
    if (r.afventer) { p.msAfventer += ms; continue; }
    p.ms += ms;
    const sats = r.timepris;
    const kr = (ms / TIME_MS) * sats;
    p.optjent += kr;
    const noegle = `${r.kundeId}|${sats}`;
    const l = p.linjer.get(noegle) ?? { kundeId: r.kundeId, sats, ms: 0, kr: 0 };
    l.ms += ms;
    l.kr += kr;
    p.linjer.set(noegle, l);
  }
  for (const x of godkendte(poster)) {
    if (x.person && (x.type === 'udgift' || x.type === 'braendstof') && med(x.dato)) person(x.person).udlaeg += x.beloeb;
  }
  for (const u of udbetalinger ?? []) {
    const p = person(u.person);
    p.udbetalt += u.beloeb;
    if (u.tilOgMed && (!p.sidstTilOgMed || u.tilOgMed > p.sidstTilOgMed)) p.sidstTilOgMed = u.tilOgMed;
  }
  const medlem = new Set(team?.medlemmer ?? []);
  return [...pr.values()]
    .map((p) => ({ ...p, linjer: [...p.linjer.values()], tilGode: p.optjent + p.udlaeg - p.udbetalt }))
    .filter((p) => medlem.has(p.person) || Math.abs(p.tilGode) >= 0.005);
}

// Detaljer bag én kundes linje i lønnen: personens godkendte tid for kunden dag for dag og
// personens udlæg på kunden. Pr. dag { dag, registreringer, faktisk, afrunding, rundet, kr },
// hvor hver registrering er { r, ms (faktisk), tillaeg, sats, kr }. Oprundingen er den samme
// som i loenOversigt (dagsTider); den ligger på dagens sidste registrering. Ældste dag først.
export function loenDetaljer(registreringer, poster, person, kundeId, tilOgMed = null) {
  const med = (dag) => !tilOgMed || dag <= tilOgMed;
  const regs = registreringer.filter((r) => r.person === person && r.kundeId === kundeId && med(dayKey(new Date(r.start))));
  const tider = dagsTider(regs);
  const dage = new Map();
  let msAfventer = 0;
  for (const r of [...regs].sort((a, b) => new Date(a.start) - new Date(b.start))) {
    if (r.afventer) { msAfventer += tider.get(r); continue; }
    const dag = dayKey(new Date(r.start));
    if (!dage.has(dag)) dage.set(dag, { dag, registreringer: [], faktisk: 0, afrunding: 0, rundet: 0, kr: 0 });
    const d = dage.get(dag);
    const ms = durationMs(r);
    const rundet = tider.get(r);
    const kr = (rundet / TIME_MS) * r.timepris;
    d.registreringer.push({ r, ms, tillaeg: rundet - ms, sats: r.timepris, kr });
    d.faktisk += ms;
    d.afrunding += rundet - ms;
    d.rundet += rundet;
    d.kr += kr;
  }
  const udlaeg = godkendte(poster)
    .filter((x) => x.person === person && x.kundeId === kundeId && (x.type === 'udgift' || x.type === 'braendstof') && med(x.dato))
    .sort((a, b) => (a.dato < b.dato ? -1 : a.dato > b.dato ? 1 : 0));
  const liste = [...dage.values()];
  const sum = (l, f) => l.reduce((n, x) => n + f(x), 0);
  const kr = sum(liste, (d) => d.kr);
  const udlaegKr = sum(udlaeg, (x) => x.beloeb);
  return { dage: liste, faktisk: sum(liste, (d) => d.faktisk), afrunding: sum(liste, (d) => d.afrunding), rundet: sum(liste, (d) => d.rundet), kr, udlaeg, udlaegKr, iAlt: kr + udlaegKr, msAfventer };
}

export function formatDuration(ms) {
  const minutter = Math.floor(Math.max(0, ms) / 60000);
  const t = Math.floor(minutter / 60);
  const m = minutter % 60;
  return `${t}:${String(m).padStart(2, '0')}`;
}

export function formatNumber(n) {
  const [heltal, decimaler] = Math.abs(n).toFixed(2).split('.');
  const medPunktum = heltal.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '-' : ''}${medPunktum},${decimaler}`;
}

export function formatKr(n) {
  return `${formatNumber(n)} kr`;
}

// Tal skrevet med komma eller punktum. Returnerer null hvis ugyldigt.
// "1.250,50" læses med punktum som tusindtalsskilletegn. "1.250" alene er
// tvetydigt og afvises, så et beløb ikke stille bliver 1000 gange for lille.
export function parseNumber(str) {
  let s = String(str ?? '').trim();
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return null;
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

export function parseHours(str) {
  const n = parseNumber(str);
  return n !== null && n > 0 ? n : null;
}

export function validateEntry({ start, slut }) {
  return new Date(slut) > new Date(start) ? null : 'Slut skal være efter start';
}

export function monthRange(date, offset = 0) {
  return {
    from: new Date(date.getFullYear(), date.getMonth() + offset, 1),
    to: new Date(date.getFullYear(), date.getMonth() + offset + 1, 1),
  };
}

export function inPeriod(entry, from, to) {
  const s = new Date(entry.start);
  return s >= from && s < to;
}

export function dayKey(date) {
  const d = new Date(date);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const nyesteFoerst = (a, b) => new Date(b.start) - new Date(a.start);

export function groupByDay(entries) {
  const dage = new Map();
  const tider = dagsTider(entries);
  for (const e of [...entries].sort(nyesteFoerst)) {
    const dag = dayKey(e.start);
    if (!dage.has(dag)) dage.set(dag, { dag, ms: 0, entries: [] });
    const g = dage.get(dag);
    g.entries.push(e);
    g.ms += tider.get(e);
  }
  return [...dage.values()];
}

// En post uden kunde er et udlæg til teamet (fx udstyr); den faktureres ingen.
export const UDEN_KUNDE = 'Teamet (ingen kunde)';
const navnPaa = (liste, id) => (id === '' ? UDEN_KUNDE : liste.find((x) => x.id === id)?.navn ?? '(slettet)');
const efterNavn = (a, b) => a.navn.localeCompare(b.navn, 'da');

export const UDEN_OPGAVE = 'Uden opgave';
const typeNavn = (opgavetyper, id) => (id ? navnPaa(opgavetyper, id) : UDEN_OPGAVE);
// "Uden opgave" står altid sidst.
const typeOrden = (a, b) => (a.opgavetypeId === '') - (b.opgavetypeId === '') || efterNavn(a, b);

// --- Kundefarver ---------------------------------------------------------------

export const FARVER = ['skov', 'ler', 'indigo', 'blomme', 'rosa', 'okker', 'hav', 'skifer'];

// Kundens egen farve, ellers en fast farve ud fra id, så den ikke skifter.
export function farveFor(kunde) {
  if (FARVER.includes(kunde?.farve)) return kunde.farve;
  const id = String(kunde?.id ?? '');
  let sum = 0;
  for (const tegn of id) sum += tegn.codePointAt(0);
  return FARVER[sum % FARVER.length];
}

// Den farve, færrest aktive kunder har. Ved lighed den første.
export function naesteFarve(kunder) {
  const antal = new Map(FARVER.map((f) => [f, 0]));
  for (const k of kunder) if (!k.arkiveret && antal.has(k.farve)) antal.set(k.farve, antal.get(k.farve) + 1);
  return FARVER.reduce((bedst, f) => (antal.get(f) < antal.get(bedst) ? f : bedst));
}

// --- Fortsæt og skift ------------------------------------------------------------

// De seneste kombinationer af kunde og opgave, der kan fortsættes med ét tryk.
export const kombiNoegle = (x) => `${x.kundeId}\u0000${x.opgavetypeId ?? ''}`;

// De seneste unikke kombinationer af kunde og opgave, nyeste først. En skjult
// kombination vises igen, når der er arbejdet på den efter den blev skjult.
export function senesteKombinationer(registreringer, kunder, opgavetyper, ur, antal = 4, skjult = {}) {
  const aktivKunde = new Set(kunder.filter((k) => !k.arkiveret).map((k) => k.id));
  const aktivType = new Set(opgavetyper.filter((t) => !t.arkiveret).map((t) => t.id));
  const set = new Set(ur ? [kombiNoegle(ur)] : []);
  const ud = [];
  for (const r of [...registreringer].sort((a, b) => new Date(b.slut) - new Date(a.slut))) {
    if (ud.length >= antal) break;
    const noegle = kombiNoegle(r);
    const opgavetypeId = r.opgavetypeId ?? '';
    if (set.has(noegle) || !aktivKunde.has(r.kundeId) || (opgavetypeId && !aktivType.has(opgavetypeId))) continue;
    set.add(noegle);
    if (skjult[noegle] && new Date(r.slut) <= new Date(skjult[noegle])) continue;
    ud.push({ kundeId: r.kundeId, opgavetypeId, sidst: r.slut });
  }
  return ud;
}

// Skjuler en kombination fra nu af. Skjulte kombinationer, der er arbejdet på
// siden, fjernes samtidig, så listen ikke vokser.
export function skjulKombination(skjult, registreringer, kombination, nu) {
  const seneste = new Map();
  for (const r of registreringer) {
    const n = kombiNoegle(r);
    if (!seneste.has(n) || new Date(r.slut) > new Date(seneste.get(n))) seneste.set(n, r.slut);
  }
  const ud = {};
  for (const [n, tid] of Object.entries(skjult ?? {})) {
    if (!seneste.has(n) || new Date(seneste.get(n)) <= new Date(tid)) ud[n] = tid;
  }
  ud[kombiNoegle(kombination)] = nu;
  return ud;
}

// "i dag", "i går", "for 3 dage siden" eller datoen.
export function sidenTekst(iso, nu = new Date()) {
  const d = new Date(iso);
  const dage = Math.round((new Date(nu.getFullYear(), nu.getMonth(), nu.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (dage <= 0) return 'i dag';
  if (dage === 1) return 'i går';
  if (dage < 7) return `for ${dage} dage siden`;
  return d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' });
}

// Gemmer det kørende ur som registrering (slut = nu) og starter et nyt.
// --- Teams -------------------------------------------------------------------------

// Én registrering pr. person. Uden personer (Mig) én uden person-felt.
// Registreres der for en anden end afsenderen, afventer den andens godkendelse.
export function forPersoner(base, personer, nyId, afsender = null) {
  if (!personer?.length) return [{ id: nyId(), ...base }];
  return personer.map((person) => ({
    id: nyId(),
    ...base,
    person,
    ...(afsender !== null && person !== afsender ? { afventer: true, oprettetAf: afsender } : {}),
  }));
}

// --- Godkendelse -------------------------------------------------------------------

// Det, der tæller med: alt, der ikke afventer godkendelse.
export const godkendte = (liste) => liste.filter((x) => !x.afventer);

// Det, uid selv skal tage stilling til.
export const ventende = (liste, uid) => liste.filter((x) => x.afventer && x.person === uid);

// Det, der venter på en selv på tværs af arbejdssteder. venterITeam er teamId → antal fra
// lytterne; teams, man ikke længere er med i, tæller ikke. Hver invitation tæller én.
// klar: alle teams har svaret, så tallet kan sættes på appens ikon uden at hoppe.
export function markeringer(venterITeam, teams, invitationer) {
  const prTeam = {};
  let ialt = invitationer.length;
  for (const x of teams) {
    prTeam[x.id] = venterITeam[x.id] ?? 0;
    ialt += prTeam[x.id];
  }
  return { ialt, prTeam, klar: teams.every((x) => x.id in venterITeam) };
}

// Ny kopi af x efter en rettelse foretaget af afsender: andres rettelser afventer
// personens godkendelse, personens egne (og Mig) er godkendt med det samme.
export function markerRettelse(x, afsender) {
  const { afventer, oprettetAf, ...rest } = x;
  if (afsender === null || !x.person || x.person === afsender) return rest;
  return { ...rest, afventer: true, oprettetAf: afsender };
}

export const godkend = (x) => markerRettelse(x, x.person);

// Hvad der er sket mellem to tilstande, som uid skal give andre besked om.
// Sorteret efter slags, så modtager.
export function nyeBeskeder(foer, efter, uid) {
  const alle = (t) => [...(t.registreringer ?? []), ...(t.poster ?? [])];
  const foerAlle = alle(foer);
  const efterAlle = alle(efter);
  const foerMap = new Map(foerAlle.map((x) => [x.id, x]));
  const efterIder = new Set(efterAlle.map((x) => x.id));
  const antal = new Map();
  const tael = (slags, til) => {
    const noegle = `${slags}\u0000${til}`;
    antal.set(noegle, (antal.get(noegle) ?? 0) + 1);
  };
  for (const x of efterAlle) {
    if (!x.afventer || x.oprettetAf !== uid || x.person === uid) continue;
    const f = foerMap.get(x.id);
    if (!f || !(f.afventer && f.oprettetAf === uid)) tael('afventer', x.person);
  }
  for (const x of foerAlle) {
    if (x.afventer && x.person === uid && x.oprettetAf && !efterIder.has(x.id)) tael('afvist', x.oprettetAf);
  }
  return [...antal]
    .map(([noegle, n]) => { const [slags, til] = noegle.split('\u0000'); return { til, slags, antal: n }; })
    .sort((a, b) => (a.slags < b.slags ? -1 : a.slags > b.slags ? 1 : a.til < b.til ? -1 : a.til > b.til ? 1 : 0));
}

// Deltagerne, der stadig er medlemmer. medlemmer er null i Mig.
const aktiveDeltagere = (ur, medlemmer) => (ur?.deltagere ?? []).filter((p) => !medlemmer || medlemmer.includes(p));

// Registreringerne for et stoppet ur: én pr. deltager, ellers én for personen.
// person er null i Mig. Fjernede medlemmer springes over; databasen afviser dem.
// timepris er en fast pris eller kunden; med satser deles tiden i én registrering pr. pris.
export function registreringerFraUr(ur, { slut, timepris, opgavetypeId, note, person = null, nyId, medlemmer = null }) {
  const deltagere = aktiveDeltagere(ur, medlemmer);
  const personer = deltagere.length ? deltagere : person ? [person] : [];
  return stykkerFor(timepris, ur.start, slut).flatMap((x) =>
    forPersoner({ kundeId: ur.kundeId, opgavetypeId: opgavetypeId ?? '', start: x.start, slut: x.slut, timepris: x.timepris, note: note ?? '' }, personer, nyId, person));
}

export const medPerson = (entries, uid) => (uid ? entries.filter((e) => e.person === uid) : entries);

export const personNavn = (team, uid) => team?.navne?.[uid] ?? '(tidligere medlem)';

export function skiftUr(tilstand, ny, nu, timepris, id, { person = null, nyId, medlemmer = null } = {}) {
  const { ur } = tilstand;
  // Med forskellige ure på to enheder kan "nu" ligge før starten; den slags
  // registrering afvises af databasen, så den gemmes ikke.
  let foerste = true;
  const ider = () => (foerste ? ((foerste = false), id) : nyId());
  const registreringer = ur && new Date(nu) > new Date(ur.start)
    ? [...tilstand.registreringer, ...registreringerFraUr(ur, { slut: nu, timepris, opgavetypeId: ur.opgavetypeId, note: ur.note, person, nyId: ider, medlemmer })]
    : tilstand.registreringer;
  const nytUr = { kundeId: ny.kundeId, opgavetypeId: ny.opgavetypeId ?? '', start: nu, note: '' };
  const deltagere = aktiveDeltagere(ur, medlemmer);
  // Kun en selv tilbage: ingen deltagere.
  if (deltagere.length && !(deltagere.length === 1 && deltagere[0] === person)) nytUr.deltagere = deltagere;
  return { ...tilstand, registreringer, ur: nytUr };
}

export function summarize(entries, kunder, opgavetyper, poster = []) {
  const pr = new Map();
  const kundeI = (id) => {
    if (!pr.has(id)) pr.set(id, { kundeId: id, navn: navnPaa(kunder, id), ms: 0, kr: 0, typer: new Map(), poster: new Map() });
    return pr.get(id);
  };
  let ms = 0;
  let kr = 0;
  const tider = dagsTider(entries);
  for (const e of entries) {
    const d = tider.get(e);
    const a = beloebFor(e, d, kunder);
    ms += d;
    kr += a;
    const k = kundeI(e.kundeId);
    k.ms += d;
    k.kr += a;
    if (!k.typer.has(e.opgavetypeId)) k.typer.set(e.opgavetypeId, { opgavetypeId: e.opgavetypeId, navn: typeNavn(opgavetyper, e.opgavetypeId), ms: 0, kr: 0 });
    const t = k.typer.get(e.opgavetypeId);
    t.ms += d;
    t.kr += a;
  }
  for (const p of poster) {
    const k = kundeI(p.kundeId);
    k.poster.set(p.type, (k.poster.get(p.type) ?? 0) + p.beloeb);
  }
  const postLinjer = (m) => Object.keys(POST_TYPER).filter((x) => m.has(x)).map((x) => ({ type: x, navn: POST_TYPER[x], kr: m.get(x) }));
  return {
    kunder: [...pr.values()].map((k) => ({ ...k, typer: [...k.typer.values()].sort(typeOrden), poster: postLinjer(k.poster) })).sort(efterNavn),
    ms,
    kr,
  };
}

// Hvad en kunde har fået i en periode (from inklusiv, to eksklusiv; udelades de, al tid):
// tid pr. opgave, udlæg pr. posttype og betalt. iAlt er tid plus udlæg. Til detaljerne
// følger registreringerne, posterne pr. type (liste) og betalingerne med, nyeste først.
export function kundeForbrug(kundeId, registreringer, poster, opgavetyper, kunder = [], from = null, to = null) {
  const iPeriode = (dag) => (!from || dag >= dayKey(from)) && (!to || dag < dayKey(to));
  const regs = registreringer.filter((r) => r.kundeId === kundeId && iPeriode(dayKey(r.start))).sort(nyesteFoerst);
  const psts = poster.filter((p) => p.kundeId === kundeId && iPeriode(p.dato)).sort((a, b) => (a.dato < b.dato ? 1 : a.dato > b.dato ? -1 : 0));
  const k = summarize(regs, kunder, opgavetyper).kunder[0];
  const udlaegPoster = Object.keys(POST_TYPER)
    .map((type) => ({ type, liste: psts.filter((p) => p.type === type) }))
    .filter(({ type, liste }) => liste.length && postBeloeb({ type, beloeb: 1 }) > 0)
    .map(({ type, liste }) => ({ type, navn: POST_TYPER[type], kr: liste.reduce((n, p) => n + p.beloeb, 0), antal: liste.length, liste }));
  const udlaeg = udlaegPoster.reduce((n, p) => n + p.kr, 0);
  return {
    ms: k?.ms ?? 0,
    tidKr: k?.kr ?? 0,
    typer: k?.typer ?? [],
    poster: udlaegPoster,
    udlaeg,
    iAlt: (k?.kr ?? 0) + udlaeg,
    betalt: psts.filter((p) => postBeloeb(p) < 0).reduce((n, p) => n + p.beloeb, 0),
    registreringer: regs,
    betalinger: psts.filter((p) => postBeloeb(p) < 0),
  };
}

// Opgørelsen som tekst, der kan sendes til kunden. saldo er det udestående over al tid.
export function forbrugTekst(navn, periode, f, saldo) {
  const linjer = [`${navn} · ${periode}`, ''];
  if (f.ms) {
    linjer.push(`Tid: ${formatDuration(f.ms)} timer · ${formatKr(f.tidKr)}`);
    for (const x of f.typer) linjer.push(`  ${x.navn}: ${formatDuration(x.ms)} · ${formatKr(x.kr)}`);
  }
  for (const p of f.poster) linjer.push(`${p.navn}${p.antal > 1 ? ` (${p.antal})` : ''}: ${formatKr(p.kr)}`);
  if (!f.ms && !f.poster.length) linjer.push('Intet registreret.');
  linjer.push('', `I alt: ${formatKr(f.iAlt)}`);
  if (f.betalt >= 0.005) linjer.push(`Betalt: ${formatKr(f.betalt)}`);
  linjer.push(saldo <= -0.005 ? `Til gode i dag: ${formatKr(-saldo)}` : `Udestående i dag: ${formatKr(Math.max(0, saldo))}`);
  return linjer.join('\n');
}

const p2 = (n) => String(n).padStart(2, '0');
const klokken =(d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const csvTal = (n) => n.toFixed(2).replace('.', ',');
const csvFelt = (v) => {
  let s = String(v ?? '');
  // Excel tolker felter, der starter med = + - @, som formler.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// personNavn(uid) giver i et team en sidste kolonne, Person. Registreringerne står med
// deres faktiske tid; dagens oprunding følger efter dagens sidste som en række for sig.
// helhed er de registreringer, oprundingen regnes ud fra, når entries kun er et
// udsnit (fx det udestående).
export function toCSV(entries, kunder, opgavetyper, poster = [], personNavn = null, helhed = entries) {
  const tillaeg = dagsAfrunding(helhed);
  const linjer = [`Dato;Start;Slut;Kunde;Opgavetype;Timer;Timepris;Beløb;Heraf moms;Note${personNavn ? ';Person' : ''}`];
  const person = (x) => (personNavn ? `;${csvFelt(x.person ? personNavn(x.person) : '')}` : '');
  const dansk = (d) => `${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()}`;
  // Poster har kun en dato; de sorteres ved dagens start.
  const alle = [
    ...entries.map((e) => ({ e, t: new Date(e.start) })),
    ...poster.map((p) => ({ p, t: new Date(`${p.dato}T00:00`) })),
  ].sort((a, b) => a.t - b.t);
  for (const { e, p, t } of alle) {
    if (p) {
      // Beløbet er et tal og må gerne starte med minus, så det går uden om csvFelt.
      const felter = [dansk(t), '', '', navnPaa(kunder, p.kundeId), POST_TYPER[p.type], '', ''].map(csvFelt);
      linjer.push([...felter, csvTal(postBeloeb(p)), p.moms ? csvTal(p.moms) : '', csvFelt(p.note)].join(';') + person(p));
      continue;
    }
    const tid = (start, slut, opgave, ms, note) => {
      const kr = beloebFor(e, ms, kunder);
      linjer.push([
        dansk(t), start, slut, navnPaa(kunder, e.kundeId), opgave,
        csvTal(ms / TIME_MS),
        csvTal(e.timepris),
        csvTal(kr),
        medMoms(kunder, e.kundeId) ? csvTal(kr - kr / (1 + MOMS)) : '',
        note,
      ].map(csvFelt).join(';') + person(e));
    };
    tid(klokken(t), klokken(new Date(e.slut)), e.opgavetypeId ? navnPaa(opgavetyper, e.opgavetypeId) : '', durationMs(e), e.note);
    if (tillaeg.has(e)) tid('', '', AFRUNDING, tillaeg.get(e), '');
  }
  return '﻿' + linjer.join('\r\n');
}

const erTekst = (v) => typeof v === 'string';
const erTal = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const erDato = (v) => erTekst(v) && !Number.isNaN(new Date(v).getTime());
const erValgfriTekst = (v) => v == null || erTekst(v);

const gyldigKunde = (k) => k && erTekst(k.id) && erTekst(k.navn) && erTal(k.timepris) && (k.moms == null || typeof k.moms === 'boolean')
  && (k.satser == null || (Array.isArray(k.satser) && k.satser.every(gyldigSats)));
const gyldigType = (t) => t && erTekst(t.id) && erTekst(t.navn);
const gyldigReg = (r) => r && erTekst(r.id) && erTekst(r.kundeId) && erTekst(r.opgavetypeId)
  && erDato(r.start) && erDato(r.slut) && new Date(r.slut) > new Date(r.start)
  && erTal(r.timepris) && erValgfriTekst(r.note);
const gyldigPost = (p) => p && erTekst(p.id) && erTekst(p.kundeId) && p.type in POST_TYPER
  && erTekst(p.dato) && /^\d{4}-\d{2}-\d{2}$/.test(p.dato) && erTal(p.beloeb) && p.beloeb > 0 && erValgfriTekst(p.note)
  && (p.bilag == null || typeof p.bilag === 'boolean') && (p.moms == null || (erTal(p.moms) && p.moms <= p.beloeb));
const gyldigOpgave = (o) => o && erTekst(o.id) && erTekst(o.kundeId) && erTekst(o.titel) && o.titel.length > 0
  && o.niveau in OPGAVE_NIVEAUER && erTekst(o.dato) && /^\d{4}-\d{2}-\d{2}$/.test(o.dato) && erValgfriTekst(o.note);
const gyldigtUr = (u) => u == null
  || (erTekst(u.kundeId) && erTekst(u.opgavetypeId) && erDato(u.start) && erValgfriTekst(u.note));

export function validateBackup(obj) {
  const fejl = { ok: false, fejl: 'Filen kunne ikke læses som backup' };
  if (!obj || typeof obj !== 'object' || obj.version !== 1) return fejl;
  if (!['kunder', 'opgavetyper', 'registreringer'].every((k) => Array.isArray(obj[k]))) return fejl;
  if (!obj.kunder.every(gyldigKunde) || !obj.opgavetyper.every(gyldigType)
    || !obj.registreringer.every(gyldigReg) || !gyldigtUr(obj.ur)) return fejl;
  // Ældre backups har ingen poster.
  const poster = obj.poster ?? [];
  if (!Array.isArray(poster) || !poster.every(gyldigPost)) return fejl;
  const opgaver = obj.opgaver ?? [];
  if (!Array.isArray(opgaver) || !opgaver.every(gyldigOpgave)) return fejl;
  // En ukendt farve fjernes; databasen tager kun imod de otte nøgler.
  const kunder = obj.kunder.map(({ farve, ...k }) => (FARVER.includes(farve) ? { ...k, farve } : k));
  const skjult = obj.skjult && typeof obj.skjult === 'object' && !Array.isArray(obj.skjult)
    && Object.values(obj.skjult).every((v) => typeof v === 'string') ? obj.skjult : {};
  return { ok: true, data: { ...obj, kunder, poster, opgaver, ur: obj.ur ?? null, skjult } };
}

// --- Synkronisering med skyen ------------------------------------------------

const SAMLINGER = ['kunder', 'opgavetyper', 'registreringer', 'poster', 'opgaver', 'udbetalinger'];

// Udfylder felter, som ældre data kan mangle, så de består databasens regler.
function rens(samling, { id, ...data }) {
  if (samling === 'registreringer' || samling === 'poster' || samling === 'opgaver' || samling === 'udbetalinger') return { ...data, note: data.note ?? '' };
  return { ...data, arkiveret: !!data.arkiveret };
}

// JSON med sorterede nøgler, så rækkefølgen af felter ikke tæller som en ændring.
function fast(v) {
  if (Array.isArray(v)) return `[${v.map(fast).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((n) => v[n] !== undefined).sort().map((n) => `${JSON.stringify(n)}:${fast(v[n])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

// Hvilke dokumenter skal skrives eller slettes for at gå fra foer til efter.
export function forskel(foer, efter) {
  const ops = [];
  for (const samling of SAMLINGER) {
    const gamle = new Map((foer[samling] ?? []).map((x) => [x.id, fast(rens(samling, x))]));
    const nye = new Set();
    for (const x of efter[samling] ?? []) {
      nye.add(x.id);
      const data = rens(samling, x);
      if (gamle.get(x.id) !== fast(data)) ops.push({ type: 'set', samling, id: x.id, data });
    }
    for (const id of gamle.keys()) if (!nye.has(id)) ops.push({ type: 'slet', samling, id });
  }
  if (fast(foer.ur) !== fast(efter.ur)) ops.push({ type: 'ur', ur: efter.ur ?? null });
  if (fast(foer.skjult ?? {}) !== fast(efter.skjult ?? {})) ops.push({ type: 'skjult', skjult: efter.skjult ?? {} });
  return ops;
}

// Flytter Mig's data ind i et team: samme fletning som flet, og registreringerne
// får personen. Teamets ur og skjulte genveje bevares. Kan køres igen uden dubletter.
export function flytTilTeam(mig, team, uid) {
  const f = flet(mig, team);
  const kendte = new Set(team.registreringer.map((r) => r.id));
  const registreringer = f.registreringer.map((r) => (kendte.has(r.id) ? r : { ...r, person: uid }));
  return {
    tilstand: { ...team, ...f, registreringer, ur: team.ur ?? null, skjult: team.skjult ?? {} },
    antal: registreringer.length - kendte.size,
  };
}

// Flytter udvalgte kunder fra Mig til et team med deres registreringer, poster og opgaver,
// og kopierer udvalgte opgavetyper. Opgavetyper, som den flyttede tid bruger,
// kopieres med. Mig beholder alle opgavetyper. Kan køres igen uden dubletter.
export function flytUdvalgtTilTeam(mig, team, uid, valg) {
  const kunder = new Set(valg.kunder);
  const registreringer = mig.registreringer.filter((r) => kunder.has(r.kundeId));
  const poster = (mig.poster ?? []).filter((p) => kunder.has(p.kundeId));
  const typer = new Set([...valg.opgavetyper, ...registreringer.map((r) => r.opgavetypeId)]);
  const del = {
    kunder: mig.kunder.filter((x) => kunder.has(x.id)),
    opgavetyper: mig.opgavetyper.filter((x) => typer.has(x.id)),
    registreringer,
    poster,
    opgaver: (mig.opgaver ?? []).filter((o) => kunder.has(o.kundeId)),
    ur: null,
  };
  const { tilstand, antal } = flytTilTeam(del, team, uid);
  return {
    team: tilstand,
    mig: kunder.size ? {
      ...mig,
      kunder: mig.kunder.filter((x) => !kunder.has(x.id)),
      registreringer: mig.registreringer.filter((r) => !kunder.has(r.kundeId)),
      poster: (mig.poster ?? []).filter((p) => !kunder.has(p.kundeId)),
      opgaver: (mig.opgaver ?? []).filter((o) => !kunder.has(o.kundeId)),
    } : mig,
    antal,
  };
}

// Fletter data fra telefonen ind i kontoen. Navne, der findes i forvejen, genbruges.
export function flet(lokal, konto) {
  const noegle = (navn) => navn.trim().toLocaleLowerCase('da');
  const flettet = (samling) => {
    const liste = [...konto[samling]];
    const ny = new Map();
    for (const x of lokal[samling]) {
      const fundet = liste.find((y) => noegle(y.navn) === noegle(x.navn));
      if (fundet) ny.set(x.id, fundet.id);
      else liste.push(x);
    }
    return [liste, ny];
  };
  const [kunder, kundeId] = flettet('kunder');
  const [opgavetyper, typeId] = flettet('opgavetyper');
  const kendte = new Set(konto.registreringer.map((r) => r.id));
  // Poster og opgaver følger deres kunde; kendte id'er springes over.
  const medKunde = (samling) => [
    ...(konto[samling] ?? []),
    ...(lokal[samling] ?? [])
      .filter((x) => !(konto[samling] ?? []).some((y) => y.id === x.id))
      .map((x) => ({ ...x, kundeId: kundeId.get(x.kundeId) ?? x.kundeId })),
  ];
  const omskriv = (x) => ({
    ...x,
    kundeId: kundeId.get(x.kundeId) ?? x.kundeId,
    opgavetypeId: typeId.get(x.opgavetypeId) ?? x.opgavetypeId,
  });
  return {
    kunder,
    opgavetyper,
    registreringer: [...konto.registreringer, ...lokal.registreringer.filter((r) => !kendte.has(r.id)).map(omskriv)],
    poster: medKunde('poster'),
    opgaver: medKunde('opgaver'),
    ur: konto.ur ?? (lokal.ur ? omskriv(lokal.ur) : null),
    skjult: konto.skjult ?? {},
  };
}

export function normaliserEmail(s) {
  const e = String(s ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

// Brugerkataloget filtreret efter søgeteksten, mens der skrives: hvert ord skal
// findes i navnet eller e-mailen. Navne, der begynder med søgningen, står først.
// udelad er uid'er og e-mails, der ikke skal vises (medlemmer og inviterede).
const tilSoeg = (s) => String(s ?? '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function soegBrugere(brugere, tekst, udelad = [], max = 8) {
  const ude = new Set(udelad);
  const ord = tilSoeg(tekst).split(/\s+/).filter(Boolean);
  const point = (b) => {
    const navn = tilSoeg(b.navn);
    const alt = `${navn} ${tilSoeg(b.email)}`;
    if (!ord.every((o) => alt.includes(o))) return -1;
    if (!ord.length) return 0;
    if (navn.startsWith(ord[0])) return 2;
    return navn.split(/\s+/).some((d) => d.startsWith(ord[0])) ? 1 : 0;
  };
  return brugere
    .filter((b) => !ude.has(b.uid) && !ude.has(b.email))
    .map((b) => ({ b, p: point(b) }))
    .filter((x) => x.p >= 0)
    .sort((a, c) => c.p - a.p || a.b.navn.localeCompare(c.b.navn, 'da'))
    .slice(0, max)
    .map((x) => x.b);
}

// --- Profil -----------------------------------------------------------------------

// Færdigheder vælges helst fra en fast liste i kategorier, så de kan søges, foreslås og
// sammenlignes. Mangler en, kan brugeren tilføje sin egen (se egenFaerdighed).
export const FAERDIGHEDER = {
  'Håndværk': ['Tømrer', 'Snedker', 'Murer', 'Maler', 'Elektriker', 'VVS', 'Blikkenslager', 'Gulvlægger',
    'Tagdækker', 'Smed', 'Glarmester', 'Flisemontør', 'Stukkatør', 'Køkkenmontage', 'Vinduesmontage'],
  'Byg og anlæg': ['Anlægsgartner', 'Brolægger', 'Betonarbejde', 'Jord og kloak', 'Nedrivning', 'Stilladsmontage',
    'Isolering', 'Facaderenovering', 'Badeværelsesrenovering', 'Tegningslæsning', 'Opmåling', 'Byggeledelse'],
  'Service': ['Rengøring', 'Vinduespudsning', 'Havearbejde', 'Snerydning', 'Flytning', 'Ejendomsservice',
    'Pedelarbejde', 'Montering af møbler', 'Kundeservice'],
  'Transport og maskiner': ['Kørekort B', 'Kørekort BE', 'Kørekort C', 'Kørekort CE', 'Trucklicens', 'Kranførerbevis',
    'Gravemaskine', 'Minilæsser', 'Liftcertifikat', 'Varelevering'],
  'Certifikater og sikkerhed': ['Førstehjælp', 'Arbejde i højden', 'Asbestkursus', 'Sikkerhedsrepræsentant',
    'Varmt arbejde', 'Vagtcertifikat', 'Hygiejnebevis', 'Autorisation (el)', 'Autorisation (VVS)'],
  'Sprog': ['Dansk', 'Engelsk', 'Tysk', 'Svensk', 'Norsk', 'Polsk', 'Rumænsk', 'Litauisk', 'Ukrainsk', 'Arabisk',
    'Tyrkisk', 'Spansk', 'Fransk'],
};
export const MAKS_FAERDIGHEDER = 20;

const faerdighedKategori = new Map(Object.entries(FAERDIGHEDER).flatMap(([k, liste]) => liste.map((f) => [f, k])));
export const kendtFaerdighed = (f) => faerdighedKategori.has(f);
export const MAKS_FAERDIGHED_LAENGDE = 40;

// En færdighed, brugeren selv skriver: ryddet op, med stort forbogstav og højst 40 tegn.
// Svarer den til en kendt (eller en af `andre`), bruges den stavemåde, så der ikke opstår
// dubletter. Tom tekst giver ''.
export function egenFaerdighed(tekst, andre = []) {
  const ren = String(tekst ?? '').replace(/\s+/g, ' ').trim().slice(0, MAKS_FAERDIGHED_LAENGDE).trim();
  if (!ren) return '';
  const noegle = tilSoeg(ren);
  const kendt = [...faerdighedKategori.keys(), ...andre].find((f) => tilSoeg(f) === noegle);
  return kendt ?? ren[0].toLocaleUpperCase('da') + ren.slice(1);
}

// Rangerer navne efter søgeteksten som soegBrugere: begyndelse, så ordbegyndelse, så indhold.
function rangerEfterSoegning(navne, tekst) {
  const ord = tilSoeg(tekst).split(/\s+/).filter(Boolean);
  if (!ord.length) return [];
  return navne
    .map((n) => {
      const s = tilSoeg(n);
      if (!ord.every((o) => s.includes(o))) return null;
      const p = s.startsWith(ord[0]) ? 2 : s.split(/[\s()-]+/).some((d) => d.startsWith(ord[0])) ? 1 : 0;
      return { n, p };
    })
    .filter(Boolean)
    .sort((a, b) => b.p - a.p || a.n.localeCompare(b.n, 'da'))
    .map((x) => x.n);
}

// Færdigheder, der passer til søgningen, uden dem, der allerede er valgt. `ekstra` er
// egne færdigheder, som andre har tilføjet.
export function soegFaerdigheder(tekst, valgte = [], max = 12, ekstra = []) {
  const valgt = new Set(valgte);
  const alle = new Set([...faerdighedKategori.keys(), ...ekstra]);
  return rangerEfterSoegning([...alle].filter((f) => !valgt.has(f)), tekst).slice(0, max);
}

// Forslag ud fra de valgte og de andre brugeres færdigheder: dem, der ofte står sammen
// med de valgte, vejer mest; derefter samme kategori og det, der er populært.
export function foreslaaFaerdigheder(valgte, andre = [], max = 10) {
  const valgt = new Set(valgte);
  const kategorier = new Set(valgte.map((f) => faerdighedKategori.get(f)));
  const point = new Map();
  const giv = (f, p) => { if (kendtFaerdighed(f) && !valgt.has(f)) point.set(f, (point.get(f) ?? 0) + p); };
  for (const liste of andre) {
    const faelles = liste.filter((f) => valgt.has(f)).length;
    for (const f of liste) giv(f, 1 + 3 * faelles);
  }
  for (const [f, k] of faerdighedKategori) if (kategorier.has(k)) giv(f, 2);
  if (!point.size) for (const liste of Object.values(FAERDIGHEDER)) giv(liste[0], 1);
  return [...point]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'da'))
    .slice(0, max)
    .map(([f]) => f);
}

const MAANEDER = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];

// "12. marts 1990 · 36 år" ud fra "1990-03-12".
export function foedselsdagTekst(dato, nu = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dato ?? '');
  if (!m) return '';
  const [aar, md, dag] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const alder = nu.getFullYear() - aar - (nu.getMonth() + 1 < md || (nu.getMonth() + 1 === md && nu.getDate() < dag) ? 1 : 0);
  return `${dag}. ${MAANEDER[md - 1]} ${aar} · ${alder} år`;
}

// Tal til profilen for personens godkendte registreringer i arbejdsstedet (Mig har ingen person).
// Indtjeningen er uden moms. Måned og år følger lokal tid.
export function profilTal(registreringer, uid, nu = new Date()) {
  const egne = registreringer.filter((x) => !x.afventer && (!x.person || x.person === uid));
  const tom = () => ({ ms: 0, kr: 0 });
  const tal = { iAlt: tom(), maaned: tom(), aar: tom(), antal: egne.length, kunder: 0, topKundeId: null, snitTimepris: 0, foerste: null };
  const prKunde = new Map();
  const tider = dagsTider(egne);
  for (const x of egne) {
    const ms = tider.get(x);
    const kr = beloebFor(x, ms, []);
    const d = new Date(x.start);
    const laeg = (t) => { t.ms += ms; t.kr += kr; };
    laeg(tal.iAlt);
    if (d.getFullYear() === nu.getFullYear()) {
      laeg(tal.aar);
      if (d.getMonth() === nu.getMonth()) laeg(tal.maaned);
    }
    prKunde.set(x.kundeId, (prKunde.get(x.kundeId) ?? 0) + ms);
    if (!tal.foerste || x.start < tal.foerste) tal.foerste = x.start;
  }
  tal.kunder = prKunde.size;
  tal.topKundeId = [...prKunde].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  tal.snitTimepris = tal.iAlt.ms ? tal.iAlt.kr / (tal.iAlt.ms / TIME_MS) : 0;
  return tal;
}

// Invitationer, brugeren ikke har fået vist på denne enhed, og de id'er, der
// skal huskes som sete. Kun nuværende invitationer huskes, så en ny invitation
// til et team, man har forladt, vises igen.
export function nyeInvitationer(invitationer, sete) {
  const kendte = new Set(sete);
  return {
    nye: invitationer.filter((x) => !kendte.has(x.id)),
    sete: invitationer.map((x) => x.id),
  };
}

// Et mailto-link med en færdig invitation, som åbnes i brugerens egen mailapp.
// Appen sender ikke selv mails. encodeURIComponent giver %20 for mellemrum;
// et + ville stå som + i flere mailapps.
export function invitationsMail(til, adresse, team = null) {
  const emne = team ? `Invitation til teamet ${team} i Arbejdstid` : 'Invitation til Arbejdstid';
  const tekst = [
    'Hej',
    '',
    team ? `Du er inviteret til teamet ${team} i Arbejdstid.` : 'Du er inviteret til Arbejdstid.',
    '',
    `Åbn appen her: ${adresse}`,
    `Log ind eller opret en konto med denne e-mail: ${til}`,
    ...(team ? ['Når du er logget ind, står invitationen under Mig ▾ øverst i appen.'] : []),
  ].join('\n');
  return `mailto:${til}?subject=${encodeURIComponent(emne)}&body=${encodeURIComponent(tekst)}`;
}

const FEJL = {
  'auth/invalid-credential': 'Forkert e-mail eller adgangskode.',
  'auth/wrong-password': 'Forkert e-mail eller adgangskode.',
  'auth/user-not-found': 'Forkert e-mail eller adgangskode.',
  'auth/invalid-email': 'Det ligner ikke en e-mailadresse. Tjek den.',
  'auth/missing-email': 'Skriv din e-mail.',
  'auth/missing-password': 'Skriv en adgangskode.',
  'auth/email-already-in-use': 'Der findes allerede en konto med den e-mail. Log ind i stedet.',
  'auth/weak-password': 'Adgangskoden skal være mindst 6 tegn.',
  'auth/network-request-failed': 'Første login kræver internet.',
  'auth/too-many-requests': 'For mange forsøg. Prøv igen om lidt.',
  'permission-denied': 'Din adgang er fjernet.',
};

export function fejlTekst(kode) {
  return FEJL[kode] ?? 'Noget gik galt. Prøv igen.';
}
