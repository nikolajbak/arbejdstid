// Byggeklodser til brugerfladen: elementer, ark, beskeder og små komponenter.

import { farveFor, personNavn } from './core.js';
import { t } from './tilstand.js';

// Bygger DOM-elementer. Tekst sættes altid som tekstnoder, aldrig som HTML.
export function h(tag, attrs = {}, ...boern) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || (k in el && typeof v !== 'string')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const b of boern.flat(Infinity)) {
    if (b == null || b === false) continue;
    el.append(b instanceof Node ? b : String(b));
  }
  return el;
}

// --- Ikoner ---------------------------------------------------------------------

const IKONER = {
  plus: 'M12 5v14M5 12h14',
  play: 'M8 5.5v13l10.5-6.5z',
  stop: 'M7 7h10v10H7z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  venstre: 'M15 5l-7 7 7 7',
  hoejre: 'M9 5l7 7-7 7',
  ned: 'M6 9l6 6 6-6',
  kamera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  soeg: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  kryds: 'M6 6l12 12M18 6L6 18',
  clips: 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-3-3l7.5-7.5',
};

export function ikon(navn) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `ikon ikon-${navn}`);
  const sti = document.createElementNS(ns, 'path');
  sti.setAttribute('d', IKONER[navn]);
  svg.append(sti);
  return svg;
}

// --- Ark ------------------------------------------------------------------------

// Ark glider op fra bunden og ned igen, når de lukkes. Flere kan ligge oven på
// hinanden, og et ark kan trækkes ned for at lukke det.
// aabnArk({ onLuk }, ...boern) eller aabnArk(...boern).
const roligt = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function aabnArk(...args) {
  const valg = args[0] && !(args[0] instanceof Node) && !Array.isArray(args[0]) && typeof args[0] === 'object' ? args.shift() : {};
  const ark = h('dialog', { class: 'ark' }, h('div', { class: 'greb', 'aria-hidden': 'true' }), h('div', { class: 'ark-indhold' }, ...args));
  // close() venter på, at arket er gledet ned, så alle, der lukker et ark, får animationen.
  const luk = ark.close.bind(ark);
  ark.close = (svar) => {
    if (!ark.open || ark.classList.contains('lukker')) return;
    if (roligt()) return luk(svar);
    ark.classList.add('lukker');
    ark.style.transform = '';
    setTimeout(() => luk(svar), 220);
  };
  ark.addEventListener('cancel', (e) => { e.preventDefault(); ark.close(); });
  ark.addEventListener('click', (e) => { if (e.target === ark) ark.close(); });
  ark.addEventListener('close', () => {
    ark.remove();
    valg.onLuk?.();
  });
  traekNed(ark);
  document.body.append(ark);
  // Fokus på selve arket, ikke Annullér, så der ikke står en fokusring ved åbning.
  ark.tabIndex = -1;
  ark.showModal();
  ark.focus();
  return ark;
}

// Træk arket ned fra toppen (når det ikke er rullet) for at lukke det.
function traekNed(ark) {
  let start = null, dy = 0;
  ark.addEventListener('touchstart', (e) => {
    const top = e.target.closest('.greb, .ark-top');
    start = (top || ark.scrollTop <= 0) && !e.target.closest('input, textarea, .valgliste') ? e.touches[0].clientY : null;
    dy = 0;
  }, { passive: true });
  ark.addEventListener('touchmove', (e) => {
    if (start == null) return;
    dy = Math.max(0, e.touches[0].clientY - start);
    if (dy > 0 && ark.scrollTop <= 0) {
      ark.classList.add('traekkes');
      ark.style.transform = `translateY(${dy}px)`;
    }
  }, { passive: true });
  ark.addEventListener('touchend', () => {
    if (start == null) return;
    start = null;
    ark.classList.remove('traekkes');
    if (dy > 110) ark.close();
    else ark.style.transform = '';
  });
}

// Kun en sektion, brugeren selv folder ud, animeres; ikke dem, der tegnes åbne.
document.addEventListener('click', (e) => {
  const d = e.target.closest('summary')?.parentElement;
  if (d?.tagName !== 'DETAILS') return;
  d.classList.add('folder');
  setTimeout(() => d.classList.remove('folder'), 300);
});

export function lukArk() {
  const aabne = document.querySelectorAll('dialog.ark[open]:not(.lukker)');
  aabne[aabne.length - 1]?.close();
}

// Indholdet glider ind ved skift af fane ('skift') eller ind og ud af en underside
// ('frem' og 'tilbage').
export function animerIndhold(retning = 'skift') {
  const el = document.getElementById('indhold');
  el.classList.remove('ind-skift', 'ind-frem', 'ind-tilbage');
  void el.offsetWidth;
  el.classList.add(`ind-${retning}`);
}

// Øverste række i et ark: Annullér · titel · handling.
export function arkTop(titel, handling) {
  return h('div', { class: 'ark-top' },
    h('button', { type: 'button', class: 'tekstknap', onclick: lukArk }, 'Annullér'),
    h('h3', {}, titel),
    handling ?? h('span'),
  );
}

// --- Besked ---------------------------------------------------------------------

let beskedTimer;

export function besked(tekst) {
  const el = document.getElementById('besked');
  el.textContent = tekst;
  el.classList.add('vis');
  clearTimeout(beskedTimer);
  beskedTimer = setTimeout(() => el.classList.remove('vis'), 3000);
}

// --- Små komponenter --------------------------------------------------------------

// En sektion, der foldes sammen og ud med en glidende højde. Bruges i stedet for
// <details>, som ikke animerer og opfører sig forskelligt i Safari.
export function foldbar(titel, indhold, { aaben = true, klasse = '', onSkift } = {}) {
  const krop = h('div', { class: 'fold-krop' }, h('div', {}, indhold));
  const knap = h('button', { type: 'button', class: 'fold-top', 'aria-expanded': String(aaben) }, h('span', {}, titel));
  const el = h('div', { class: `fold ${klasse}${aaben ? '' : ' lukket'}` }, knap, krop);
  knap.addEventListener('click', () => {
    const nu = el.classList.toggle('lukket');
    knap.setAttribute('aria-expanded', String(!nu));
    onSkift?.(!nu);
  });
  return el;
}

export function felt(etiket, input) {
  return h('label', { class: 'felt' }, h('span', {}, etiket), input);
}

export function chip(tekst, { valgt = false, farve, onclick } = {}) {
  return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(valgt), 'data-farve': farve, onclick }, tekst);
}

// Farveprik for en kunde (eller en farvenøgle).
export function prik(kundeEllerFarve) {
  const farve = typeof kundeEllerFarve === 'string' ? kundeEllerFarve : farveFor(kundeEllerFarve);
  return h('span', { class: 'prik', 'data-farve': farve, 'aria-hidden': 'true' });
}

// --- Tid og tekst -----------------------------------------------------------------

export const p2 = (n) => String(n).padStart(2, '0');
export const klokken = (iso) => { const d = new Date(iso); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
export const lokalTid = (dato, tid) => new Date(`${dato}T${tid}`).toISOString();
// En post uden kunde er et udlæg til teamet.
export const navnPaa = (liste, id) => (id === '' ? 'Teamet (ingen kunde)' : liste.find((x) => x.id === id)?.navn ?? '(slettet)');

// --- Filer ------------------------------------------------------------------------

// Del-arket på iPhone, ellers almindelig download. Giver false, hvis brugeren
// lukkede del-arket uden at gemme.
export async function downloadFile(navn, indhold, type) {
  const fil = new File([indhold], navn, { type });
  if (navigator.canShare?.({ files: [fil] })) {
    try {
      await navigator.share({ files: [fil] });
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(fil);
  const a = h('a', { href: url, download: navn });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

// "Afregnet" eller "Delvist afregnet" foran en rækkes undertekst; ellers intet.
const AFREGNET = { afregnet: 'Afregnet', delvis: 'Delvist afregnet' };
export function afregnetMaerke(status) {
  return AFREGNET[status] ? h('span', { class: 'afregnet' }, AFREGNET[status]) : null;
}

// "Venter på dig" for personen, ellers "Venter på <navn>"; intet, når x er godkendt.
// Står i stedet for afregnetMaerke, da det ventende aldrig er afregnet.
export function ventendeMaerke(x) {
  if (!x.afventer) return null;
  return h('span', { class: 'venter' }, x.person === t.bruger.uid ? 'Venter på dig' : `Venter på ${personNavn(t.team, x.person)}`);
}
