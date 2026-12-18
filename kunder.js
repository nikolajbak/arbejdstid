// Fanen Kunder: hvad hver kunde skylder, og pr. kunde opgaveliste, tid, udestående og afregninger.

import { POST_TYPER, dayKey, formatDuration, formatKr, forbrugTekst, godkendte, kundeForbrug, kundeOversigt, monthRange, personNavn, toCSV } from './core.js';
import { t, render, gaaTil, kundePaa } from './tilstand.js';
import { h, animerIndhold, chip, downloadFile, ikon, prik } from './ui.js';
import { aabnRegistrering, registreringsRaekke } from './registrering.js';
import { aabnPost, postRaekke } from './post.js';
import { redigerKunde } from './indstillinger.js';
import { opgaveListe } from './opgave.js';
import { kundeLoen, loenKort } from './loen.js';

// Den åbne kunde, eller null for listen. Nulstilles ved skift af arbejdssted.
let valgt = null;
let valgtSted = null;

// Hvor kundesiden blev åbnet fra: fanen (null = kundelisten) og hvor langt der var rullet.
// Tilbage fører derhen igen.
let fra = null;

// Kundesiden ligger i browserens historik, så browserens tilbage (knap, ⌘[, swipe)
// gør det samme som knappen i appen. Rullepositionen sætter appen selv.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

// Åbner en kunde fra en anden fane, fx saldoen i Historik.
export function aabnKunde(id, fraFane) {
  fra = { fane: fraFane ?? null, y: window.scrollY };
  valgt = id;
  valgtSted = t.arbejdssted;
  history.pushState({ kunde: id, fraFane: fra.fane }, '');
  gaaTil('kunder');
}

function aabnFraListe(id, ny = true) {
  fra = { fane: null, y: window.scrollY };
  valgt = id;
  if (ny) history.pushState({ kunde: id, fraFane: null }, '');
  render();
  animerIndhold('frem');
  window.scrollTo(0, 0);
}
const vis = (id) => () => aabnFraListe(id);

// Knappen i appen: går tilbage i historikken, hvis kundesiden ligger der, ellers direkte.
const tilbageKnap = () => (history.state?.kunde ? history.back() : tilbage());

window.addEventListener('popstate', (e) => {
  const kunde = e.state?.kunde;
  if (valgt && kunde !== valgt) tilbage();
  // Frem igen til en kunde.
  else if (kunde && !valgt) {
    if (e.state.fraFane) { fra = { fane: e.state.fraFane, y: window.scrollY }; valgt = kunde; valgtSted = t.arbejdssted; gaaTil('kunder'); }
    else aabnFraListe(kunde, false);
  }
});

function tilbage() {
  const { fane, y } = fra ?? { fane: null, y: 0 };
  fra = null;
  valgt = null;
  if (fane) gaaTil(fane);
  else { render(); animerIndhold('tilbage'); }
  window.scrollTo(0, y);
}

// Året vises kun, når det ikke er i år.
const aar = (dag) => (dag.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' });
const langDato = (dag) => new Date(`${dag}T12:00`).toLocaleDateString('da-DK', { day: 'numeric', month: 'short', ...aar(dag) });
const dagTekst = (dag) => {
  const s = new Date(`${dag}T12:00`).toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long', ...aar(dag) });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
// Rækkerne på kundesiden udelader kundens navn; det står i toppen.
const udenKunde = { udenKunde: true };
const navnPaaKunde = (id) => kundePaa(id)?.navn ?? '(slettet)';

const saldoTekst = (saldo) => (saldo >= 0.005 ? 'Skylder' : saldo <= -0.005 ? 'Til gode' : 'Alt afregnet');

function betaling(kundeId, saldo) {
  aabnPost(null, { type: 'betaling', kundeId, beloeb: saldo > 0 ? Math.round(saldo * 100) / 100 : undefined });
}

// --- Listen -----------------------------------------------------------------------

function kundeListe() {
  const alle = new Set([...t.state.kunder.filter((k) => !k.arkiveret).map((k) => k.id), ...t.state.registreringer.map((r) => r.kundeId), ...t.state.poster.filter((p) => p.kundeId).map((p) => p.kundeId)]);
  const kunder = [...alle].map((id) => ({ id, navn: navnPaaKunde(id), o: kundeOversigt(id, godkendte(t.state.registreringer), godkendte(t.state.poster), t.state.opgavetyper, t.state.kunder) }))
    // Arkiverede og slettede kunder vises kun, mens der er noget udestående.
    .filter((k) => (kundePaa(k.id) && !kundePaa(k.id).arkiveret) || Math.abs(k.o.saldo) >= 0.005);
  if (!kunder.length) return [h('p', { class: 'tom' }, 'Ingen kunder endnu. Opret dem under Indstillinger.'), loenKort()];
  const skylder = kunder.filter((k) => k.o.saldo >= 0.005).sort((a, b) => b.o.saldo - a.o.saldo);
  const resten = kunder.filter((k) => k.o.saldo < 0.005).sort((a, b) => a.navn.localeCompare(b.navn, 'da'));
  const iAlt = skylder.reduce((n, k) => n + k.o.saldo, 0);
  const raekke = (k) => h('button', { class: 'raekke', onclick: vis(k.id) },
    prik(kundePaa(k.id) ?? { id: k.id }),
    h('span', { class: 'hoved' },
      h('span', { class: 'titel' }, k.navn),
      h('span', { class: 'under' }, k.o.afregnetTil ? `Afregnet t.o.m. ${langDato(k.o.afregnetTil)}` : k.o.udestaaende.length ? 'Intet afregnet endnu' : 'Ingen åbne poster')),
    h('span', { class: 'tal' },
      Math.abs(k.o.saldo) >= 0.005 && h('span', { class: 'titel' }, formatKr(Math.abs(k.o.saldo))),
      h('span', { class: 'under' }, saldoTekst(k.o.saldo))),
    ikon('hoejre'),
  );
  return [
    h('section', { class: 'kort kunde-total' },
      h('span', { class: 'under' }, 'Udestående i alt'),
      h('span', { class: 'stor' }, formatKr(iAlt)),
      h('span', { class: 'under' }, skylder.length === 1 ? '1 kunde skylder' : `${skylder.length} kunder skylder`),
    ),
    loenKort(),
    skylder.length > 0 && [h('h3', { class: 'dag' }, h('span', {}, 'Skylder')), h('div', { class: 'kort' }, skylder.map(raekke))],
    resten.length > 0 && [h('h3', { class: 'dag' }, h('span', {}, skylder.length ? 'Øvrige' : 'Kunder')), h('div', { class: 'kort' }, resten.map(raekke))],
  ];
}

// --- Forbrug: det, kunden kan få at vide ------------------------------------------

// Perioden for forbruget: null er al tid, ellers et månedsoffset (0 = denne måned).
let forbrugOffset = null;
const aabneForbrug = new Set();

const PERIODER = [['Alt', null], ['Denne måned', 0], ['Sidste måned', -1]];

function periodeNavn(offset) {
  if (offset === null) return 'Alt til dato';
  const s = monthRange(new Date(), offset).from.toLocaleDateString('da-DK', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Del-arket på iPhone, ellers udklipsholderen.
async function delTekst(tekst, knap) {
  if (navigator.share) {
    try { return await navigator.share({ text: tekst }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(tekst);
    knap.textContent = 'Kopieret';
  } catch {
    knap.textContent = 'Kunne ikke kopiere';
  }
  setTimeout(() => { knap.textContent = 'Del opgørelse'; }, 2000);
}

function forbrug(id, saldo, status) {
  const g = forbrugOffset === null ? {} : monthRange(new Date(), forbrugOffset);
  const f = kundeForbrug(id, godkendte(t.state.registreringer), godkendte(t.state.poster), t.state.opgavetyper, t.state.kunder, g.from, g.to);
  // Hver linje folder ud til det, den består af. Hvilke der er åbne, huskes, når siden tegnes om.
  const linje = (del, titel, under, kr, indhold) => {
    const noegle = `${id}:${del}`;
    return h('details', { open: aabneForbrug.has(noegle), ontoggle: (e) => (e.target.open ? aabneForbrug.add(noegle) : aabneForbrug.delete(noegle)) },
    h('summary', { class: 'raekke' },
      h('span', { class: 'hoved' }, h('span', { class: 'titel' }, titel), under && h('span', { class: 'under' }, under)),
      h('span', { class: 'tal' }, h('span', { class: 'titel' }, formatKr(kr))),
      ikon('ned')),
    h('div', { class: 'forbrug-detaljer' }, indhold));
  };
  // Rækkerne viser ikke datoen, så hver ny dag får en linje foran.
  const medDage = (liste, dag, raekke) => liste.map((x, i) => [
    dag(x) !== dag(liste[i - 1] ?? {}) && h('div', { class: 'forbrug-dag' }, dagTekst(dag(x))),
    raekke(x),
  ]);
  const regDag = (r) => r.start && dayKey(new Date(r.start));
  const postDag = (p) => p.dato;
  const opgaver = f.typer.length > 1 && f.typer.map((x) => h('div', { class: 'raekke under-raekke' },
    h('span', { class: 'hoved' }, x.navn),
    h('span', { class: 'tal' }, `${formatDuration(x.ms)} · ${formatKr(x.kr)}`)));
  const del = h('button', { class: 'knap sekundaer lille', onclick: () => delTekst(forbrugTekst(navnPaaKunde(id), periodeNavn(forbrugOffset), f, saldo), del) }, 'Del opgørelse');
  return [
    sektion('Forbrug', f.iAlt >= 0.005 && formatKr(f.iAlt)),
    h('div', { class: 'chips forbrug-perioder' }, PERIODER.map(([navn, offset]) =>
      chip(navn, { valgt: forbrugOffset === offset, onclick: () => { forbrugOffset = offset; render(); } }))),
    f.ms || f.poster.length || f.betalt >= 0.005
      ? h('div', { class: 'kort forbrug' },
        f.ms > 0 && linje('tid', 'Tid', `${formatDuration(f.ms)} timer`, f.tidKr, [opgaver, medDage(f.registreringer, regDag, (r) => registreringsRaekke(r, status.get(r.id), udenKunde))]),
        f.poster.map((p) => linje(p.type, p.navn, p.antal === 1 ? '1 post' : `${p.antal} poster`, p.kr, medDage(p.liste, postDag, (x) => postRaekke(x, status.get(x.id), udenKunde)))),
        f.betalt >= 0.005 && linje('betalt', 'Betalt', null, f.betalt, medDage(f.betalinger, postDag, (x) => postRaekke(x, null, udenKunde))))
      : h('p', { class: 'tom' }, 'Intet i perioden.'),
    h('div', { class: 'forbrug-del' }, del),
  ];
}

// --- Én kunde ---------------------------------------------------------------------

// Linjer grupperet pr. dag i den rækkefølge, de kommer.
function dagGrupper(linjer, status) {
  const dage = [];
  for (const l of linjer) {
    if (dage.at(-1)?.dag !== l.dag) dage.push({ dag: l.dag, linjer: [] });
    dage.at(-1).linjer.push(l);
  }
  return dage.map((d) => [
    h('h3', { class: 'dag' }, h('span', {}, dagTekst(d.dag))),
    h('div', { class: 'kort' }, d.linjer.map((l) => (l.slags === 'registrering' ? registreringsRaekke(l.x, status.get(l.x.id), udenKunde) : postRaekke(l.x, status.get(l.x.id), udenKunde)))),
  ]);
}

function sektion(titel, tal) {
  return h('h2', { class: 'sektion-top' }, h('span', {}, titel), tal && h('span', { class: 'tal total-i-dag' }, tal));
}

function kundeSide(id) {
  const kunde = kundePaa(id);
  const o = kundeOversigt(id, godkendte(t.state.registreringer), godkendte(t.state.poster), t.state.opgavetyper, t.state.kunder);
  const csv = () => downloadFile(
    `arbejdstid-${navnPaaKunde(id).replace(/[^\p{L}\p{N}]+/gu, '-')}-udestaaende-${dayKey(new Date())}.csv`,
    toCSV(o.udestaaende.filter((l) => l.slags === 'registrering').map((l) => l.x), t.state.kunder, t.state.opgavetyper,
      o.udestaaende.filter((l) => l.slags === 'post').map((l) => l.x), t.team ? (p) => personNavn(t.team, p) : null,
      godkendte(t.state.registreringer)),
    'text/csv;charset=utf-8',
  );
  const msIAlt = o.opgaver.reduce((n, x) => n + x.ms, 0);
  return [
    h('button', { class: 'tekstknap tilbage', onclick: tilbageKnap }, ikon('venstre'), fra?.fane === 'historik' ? 'Historik' : 'Kunder'),
    h('section', { class: 'kort kunde-hoved' },
      h('div', { class: 'kunde-navn' },
        prik(kunde ?? { id }),
        h('h2', {}, navnPaaKunde(id)),
        kunde?.timepris != null && h('span', { class: 'under tal' }, `${formatKr(kunde.timepris)}/t${kunde.moms ? ' + moms' : ''}`),
      ),
      h('span', { class: 'under' }, saldoTekst(o.saldo)),
      h('span', { class: 'stor' }, formatKr(Math.abs(o.saldo))),
      h('span', { class: 'under' }, o.afregnetTil ? `Afregnet t.o.m. ${langDato(o.afregnetTil)}` : o.udestaaende.length ? 'Intet afregnet endnu' : null),
      h('div', { class: 'handlinger' },
        h('div', { class: 'to' },
          kunde && h('button', { class: 'knap', onclick: () => aabnRegistrering(null, { kundeId: id }) }, 'Tilføj tid'),
          h('button', { class: 'knap', onclick: () => betaling(id, o.saldo) }, 'Registrér betaling'),
        ),
        h('div', { class: 'to' },
          o.udestaaende.length > 0 && h('button', { class: 'knap sekundaer lille', onclick: csv }, 'Eksportér CSV'),
          kunde && h('button', { class: 'knap sekundaer lille', onclick: () => redigerKunde(kunde) }, 'Redigér kunde'),
        ),
      ),
    ),

    forbrug(id, o.saldo, o.status),

    kundeLoen(id),

    sektion('Opgaveliste'),
    opgaveListe(id, !!kunde),

    sektion('Tid pr. opgave', msIAlt > 0 && formatDuration(msIAlt)),
    o.opgaver.length
      ? h('div', { class: 'kort' }, o.opgaver.map((x) => h('div', { class: 'raekke' },
        h('span', { class: 'hoved' },
          h('span', { class: 'titel' }, x.navn),
          h('span', { class: 'under' }, x.aabent >= 0.005 ? h('span', { class: 'aaben' }, `${formatKr(x.aabent)} udestående`) : h('span', { class: 'afregnet' }, 'Afregnet'))),
        h('span', { class: 'tal' }, h('span', { class: 'titel' }, formatDuration(x.ms)), h('span', { class: 'under' }, formatKr(x.kr))),
      )))
      : h('p', { class: 'tom' }, 'Ingen tid registreret.'),

    sektion('Udestående', o.udestaaendeKr >= 0.005 && formatKr(o.udestaaendeKr)),
    o.udestaaende.length
      ? [h('p', { class: 'hjaelp' }, 'Ældste først. Næste betaling dækker det øverste.'), dagGrupper(o.udestaaende, o.status)]
      : h('p', { class: 'tom' }, 'Intet udestående.'),

    sektion('Afregninger', o.betalt >= 0.005 && formatKr(o.betalt)),
    o.afregninger.length
      ? h('div', { class: 'kort' }, o.afregninger.map((p) => h('button', { class: 'raekke', onclick: () => aabnPost(p) },
        h('span', { class: 'hoved' },
          h('span', { class: 'titel' }, POST_TYPER[p.type]),
          h('span', { class: 'under' }, langDato(p.dato), p.note && ` · ${p.note}`)),
        h('span', { class: 'tal' }, h('span', { class: 'titel' }, formatKr(p.beloeb))),
      )))
      : h('p', { class: 'tom' }, 'Ingen betalinger endnu.'),

    o.afregnet.length > 0 && h('details', { class: 'afregnet-liste' },
      h('summary', { class: 'tekstknap' }, `Vis afregnet (${o.afregnet.length})`, ikon('ned')),
      dagGrupper(o.afregnet, o.status),
    ),
  ];
}

export function visKunder() {
  if (valgtSted !== t.arbejdssted) {
    valgtSted = t.arbejdssted;
    valgt = null;
  }
  const findes = valgt && (kundePaa(valgt) || t.state.registreringer.some((r) => r.kundeId === valgt) || t.state.poster.some((p) => p.kundeId === valgt));
  return findes ? kundeSide(valgt) : kundeListe();
}
