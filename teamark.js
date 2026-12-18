// Arbejdssted og teams: vælg Mig eller et team, invitationer, sektionen Team i
// Indstillinger og flytning af egne data ind i et team.

import { dayKey, farveFor, fejlTekst, invitationsMail, normaliserEmail, personNavn, soegBrugere } from './core.js';
import { appAdresse } from './konto.js';
import { meldInvitation } from './push.js';
import { visProfil } from './profil.js';
import { migSted, teamSted } from './sky.js';
import { sjakbejs, sjakbejsSektion } from './loen.js';
import {
  opretTeam, blivMedlem, inviter, traekTilbage, fjernMedlem, omdoeb, saetMitNavn, hentData, flytData, flytUdvalgt, hentKatalog,
} from './team.js';
import { markering } from './markering.js';
import { t, skiftArbejdssted } from './tilstand.js';
import { h, aabnArk, lukArk, arkTop, besked, chip, downloadFile, felt, ikon } from './ui.js';

const raekke = (titel, under, onclick, valgt = false, antal = 0) => h('button', { type: 'button', class: 'raekke', onclick },
  h('span', { class: 'hoved' }, h('span', { class: 'titel' }, titel), under && h('span', { class: 'under' }, under)),
  antal > 0 && h('span', { class: 'antal-maerke', title: `${antal} venter på din godkendelse` }, String(antal)),
  valgt ? ikon('check') : ikon('hoejre'));

const antalMedlemmer = (x) => `${x.medlemmer.length} ${x.medlemmer.length === 1 ? 'medlem' : 'medlemmer'}`;

// Venter, til teamet står på listen over ens teams, og skifter så til det.
function skiftNaarKlar(id, derefter) {
  const tjek = () => {
    if (!t.teams.some((x) => x.id === id)) return setTimeout(tjek, 150);
    skiftArbejdssted(id);
    derefter?.();
  };
  tjek();
}

// --- Arket bag "Mig ▾" -------------------------------------------------------------

export function aabnSteder() {
  const vaelg = (id) => () => {
    lukArk();
    if (id !== t.arbejdssted) skiftArbejdssted(id);
  };
  aabnArk(
    arkTop('Arbejdssted'),
    h('div', { class: 'kort' },
      raekke('Mig', 'Kun dine egne data', vaelg(null), !t.arbejdssted),
      t.teams.map((x) => raekke(x.navn, antalMedlemmer(x), vaelg(x.id), x.id === t.arbejdssted, markering().prTeam[x.id])),
    ),
    t.invitationer.length > 0 && [
      h('div', { class: 'ark-overskrift' }, h('h3', {}, 'Invitationer')),
      h('div', { class: 'kort' }, t.invitationer.map((x) => h('div', { class: 'raekke' },
        h('span', { class: 'hoved' }, h('span', { class: 'titel' }, x.navn), h('span', { class: 'under' }, antalMedlemmer(x))),
        h('button', { type: 'button', class: 'knap lille', onclick: () => tagImod(x) }, 'Bliv medlem'),
      ))),
    ],
    h('button', { type: 'button', class: 'knap sekundaer', onclick: opretArk }, ikon('plus'), 'Opret team'),
  );
}

// Nye invitationer vises som en besked i appen, én gang pr. enhed.
export function visInvitationer(liste) {
  aabnArk(
    arkTop(liste.length === 1 ? 'Ny invitation' : 'Nye invitationer'),
    h('p', {}, liste.length === 1
      ? `Du er inviteret til teamet ${liste[0].navn}.`
      : `Du er inviteret til ${liste.length} teams.`),
    h('div', { class: 'kort' }, liste.map((x) => h('div', { class: 'raekke' },
      h('span', { class: 'hoved' }, h('span', { class: 'titel' }, x.navn), h('span', { class: 'under' }, antalMedlemmer(x))),
      h('button', { type: 'button', class: 'knap lille', onclick: () => tagImod(x) }, 'Bliv medlem'),
    ))),
    h('p', { class: 'hjaelp' }, 'Invitationerne står også under Mig ▾ øverst i appen.'),
    h('div', { class: 'knapper' }, h('button', { type: 'button', class: 'knap sekundaer', onclick: lukArk }, 'Senere')),
  );
}

async function tagImod(x) {
  try {
    await blivMedlem(x.id, t.bruger);
  } catch (err) {
    return besked(fejlTekst(err.code));
  }
  lukArk();
  skiftNaarKlar(x.id, () => tilbydFlyt(x.id));
}

function opretArk() {
  const navn = h('input', { autocomplete: 'off', placeholder: 'fx Holdet', enterkeyhint: 'done' });
  const fejl = h('p', { class: 'fejl' });
  lukArk();
  aabnArk(
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        const n = navn.value.trim();
        if (!n) return (fejl.textContent = 'Skriv et navn');
        let id;
        try {
          id = await opretTeam(n, t.bruger);
        } catch (err) {
          return (fejl.textContent = fejlTekst(err.code));
        }
        lukArk();
        skiftNaarKlar(id, () => tilbydFlyt(id));
      },
    },
      arkTop('Opret team', h('button', { type: 'submit', class: 'tekstknap staerk' }, 'Opret')),
      felt('Teamets navn', navn),
      h('p', { class: 'hjaelp' }, 'Bagefter kan du invitere andre og tage dine egne kunder og registreringer med.'),
      fejl,
    ),
  );
  navn.focus();
}

// --- Flyt mine data hertil ---------------------------------------------------------

// Spørger efter oprettelse eller medlemskab, hvis Mig har noget at flytte.
async function tilbydFlyt(teamId) {
  let mig;
  try {
    mig = await hentData(migSted(t.bruger.uid).data, migSted(t.bruger.uid).person);
  } catch {
    return;
  }
  if (!mig.kunder.length && !mig.registreringer.length && !mig.poster.length) return;
  const navn = t.teams.find((x) => x.id === teamId)?.navn ?? 'teamet';
  aabnArk(
    arkTop('Dine data'),
    h('p', {}, `Vil du tage dine ${mig.kunder.length} kunder og ${mig.registreringer.length} registreringer med ind i ${navn}?`),
    h('p', { class: 'hjaelp' }, 'Du kan også gøre det senere under Indstillinger → Team.'),
    h('div', { class: 'knapper' },
      h('button', { type: 'button', class: 'knap', onclick: () => { lukArk(); flytHertil(teamId); } }, 'Flyt mine data hertil'),
      h('button', { type: 'button', class: 'knap sekundaer', onclick: lukArk }, 'Ikke nu'),
    ),
  );
}

// Henter altid Mig på ny, så intet ændret i mellemtiden slettes uden at blive flyttet.
export async function flytHertil(teamId) {
  const uid = t.bruger.uid;
  const navn = t.teams.find((x) => x.id === teamId)?.navn ?? 'teamet';
  if (!navigator.onLine) return besked('Flytning kræver internet');
  let mig;
  try {
    mig = await hentData(migSted(uid).data, migSted(uid).person);
  } catch {
    return besked('Flytning kræver internet');
  }
  if (mig.ur) return alert('Stop uret i Mig, før du flytter dine data.');
  if (!mig.kunder.length && !mig.opgavetyper.length && !mig.registreringer.length && !mig.poster.length) {
    return besked('Der er ingen data i Mig at flytte');
  }
  if (!confirm(`Dine kunder, opgaver, registreringer og poster flyttes til ${navn}. Mig bliver tom. En backup gemmes først.`)) return;
  const gemt = await downloadFile(`arbejdstid-backup-${dayKey(new Date())}.json`, JSON.stringify({ version: 1, ...mig }, null, 2), 'application/json');
  if (!gemt && !confirm('Backuppen blev ikke gemt. Flyt alligevel?')) return;
  besked('Flytter …');
  let antal;
  try {
    antal = await flytData({ data: mig, sted: migSted(uid) }, teamSted(teamId, uid), uid);
  } catch (err) {
    console.error(err);
    return besked(err.code === 'unavailable' ? 'Flytning kræver internet' : fejlTekst(err.code));
  }
  if (t.arbejdssted !== teamId) skiftArbejdssted(teamId);
  besked(`Flyttet ${antal} ${antal === 1 ? 'registrering' : 'registreringer'}`);
}

// --- Tilføj enkelte kunder og opgaver fra Mig --------------------------------------

const efterNavn = (a, b) => a.navn.localeCompare(b.navn, 'da');

// Kunder flyttes med deres registreringer og poster; opgaver kopieres.
export async function tilfoejFraMig(teamId) {
  const uid = t.bruger.uid;
  const navn = t.teams.find((x) => x.id === teamId)?.navn ?? 'teamet';
  if (!navigator.onLine) return besked('Det kræver internet');
  let mig;
  try {
    mig = await hentData(migSted(uid).data, migSted(uid).person);
  } catch {
    return besked('Det kræver internet');
  }
  if (!mig.kunder.length && !mig.opgavetyper.length) return besked('Der er ingen kunder eller opgaver i Mig');

  const valgt = { kunder: new Set(), opgavetyper: new Set() };
  const fejl = h('p', { class: 'fejl' });
  const lister = { kunder: h('div', { class: 'chips' }), opgavetyper: h('div', { class: 'chips' }) };
  const tegn = (samling) => lister[samling].replaceChildren(...[...mig[samling]].sort(efterNavn).map((x) => chip(x.navn, {
    valgt: valgt[samling].has(x.id),
    farve: samling === 'kunder' ? farveFor(x) : undefined,
    onclick: () => {
      if (valgt[samling].has(x.id)) valgt[samling].delete(x.id);
      else valgt[samling].add(x.id);
      fejl.textContent = '';
      tegn(samling);
    },
  })));
  tegn('kunder');
  tegn('opgavetyper');

  const tilfoej = async () => {
    if (!valgt.kunder.size && !valgt.opgavetyper.size) return (fejl.textContent = 'Vælg mindst én kunde eller opgave');
    if (mig.ur && valgt.kunder.has(mig.ur.kundeId)) return (fejl.textContent = 'Stop uret i Mig, før du flytter den kunde.');
    if (valgt.kunder.size) {
      const regs = mig.registreringer.filter((r) => valgt.kunder.has(r.kundeId)).length;
      const tekst = `${valgt.kunder.size} ${valgt.kunder.size === 1 ? 'kunde' : 'kunder'} og ${regs} ${regs === 1 ? 'registrering' : 'registreringer'} flyttes fra Mig til ${navn}.`;
      if (!confirm(tekst)) return;
    }
    lukArk();
    besked('Tilføjer …');
    try {
      await flytUdvalgt({ data: mig, sted: migSted(uid) }, teamSted(teamId, uid), uid,
        { kunder: [...valgt.kunder], opgavetyper: [...valgt.opgavetyper] });
    } catch (err) {
      console.error(err);
      return besked(err.code === 'unavailable' ? 'Det kræver internet' : fejlTekst(err.code));
    }
    besked(`Tilføjet til ${navn}`);
  };

  aabnArk(
    arkTop('Tilføj fra Mig', h('button', { type: 'button', class: 'tekstknap staerk', onclick: tilfoej }, 'Tilføj')),
    mig.kunder.length > 0 && [
      h('div', { class: 'ark-overskrift' }, h('h3', {}, 'Kunder'), h('span', { class: 'valgfri' }, 'flyttes med tid og poster')),
      lister.kunder,
    ],
    mig.opgavetyper.length > 0 && [
      h('div', { class: 'ark-overskrift' }, h('h3', {}, 'Opgaver'), h('span', { class: 'valgfri' }, 'kopieres')),
      lister.opgavetyper,
    ],
    h('p', { class: 'hjaelp' }, 'Findes et navn allerede i teamet, bruges teamets. Opgaver, som den flyttede tid bruger, kommer med.'),
    fejl,
  );
}

// --- Invitér: søg i brugerkataloget, mens der skrives -------------------------------

function inviterArk(team) {
  const soeg = h('input', { type: 'search', autocomplete: 'off', placeholder: 'Navn eller e-mail', enterkeyhint: 'search' });
  const liste = h('div', { class: 'kort' });
  const fejl = h('p', { class: 'fejl' });
  const udelad = new Set([...team.medlemmer, ...team.inviterede]);
  let katalog = null;

  const tilfoej = async (adr, navn) => {
    fejl.textContent = '';
    if (adr === normaliserEmail(t.bruger.email)) return (fejl.textContent = 'Du er allerede med');
    try {
      await inviter(team.id, adr);
    } catch (err) {
      return (fejl.textContent = fejlTekst(err.code));
    }
    udelad.add(adr);
    meldInvitation(team.id, adr);
    besked(`${navn} er inviteret og får besked i appen`);
    tegn();
  };
  const linje = (titel, under, adr, navn) => h('div', { class: 'raekke' },
    h('span', { class: 'hoved' }, h('span', { class: 'titel' }, titel), under && h('span', { class: 'under' }, under)),
    h('button', { type: 'button', class: 'knap lille', onclick: () => tilfoej(adr, navn) }, 'Invitér'));

  function tegn() {
    const tekst = soeg.value;
    const adr = normaliserEmail(tekst);
    const fundne = katalog ? soegBrugere(katalog, tekst, [...udelad]) : [];
    const kendt = adr && katalog?.some((b) => b.email === adr);
    const raekker = fundne.map((b) => linje(b.navn, b.email, b.email, b.navn));
    if (adr && !kendt && !udelad.has(adr)) raekker.push(linje(adr, 'Bruger ikke appen endnu', adr, adr));
    if (!raekker.length) {
      const tom = katalog === null ? 'Henter brugere …'
        : adr && udelad.has(adr) ? 'Allerede med eller inviteret'
          : 'Ingen fundet. Skriv en e-mail for at invitere en, der ikke bruger appen endnu.';
      raekker.push(h('div', { class: 'raekke' }, h('span', { class: 'hoved' }, h('span', { class: 'under' }, tom))));
    }
    liste.replaceChildren(...raekker);
  }

  soeg.addEventListener('input', tegn);
  aabnArk(
    arkTop(`Invitér til ${team.navn}`),
    felt('Søg', soeg),
    liste,
    fejl,
  );
  tegn();
  soeg.focus();
  hentKatalog().then((k) => { katalog = k; }, (err) => {
    console.error(err);
    katalog = [];
    fejl.textContent = 'Brugerlisten kunne ikke hentes. Du kan stadig invitere på e-mail.';
  }).then(tegn);
}

// --- Sektionen Team i Indstillinger ------------------------------------------------

function tekstArk(titel, etiket, vaerdi, gem) {
  const input = h('input', { value: vaerdi, autocomplete: 'off', enterkeyhint: 'done' });
  const fejl = h('p', { class: 'fejl' });
  aabnArk(h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return (fejl.textContent = 'Skriv et navn');
      try {
        await gem(v);
      } catch (err) {
        return (fejl.textContent = fejlTekst(err.code));
      }
      lukArk();
    },
  }, arkTop(titel, h('button', { type: 'submit', class: 'tekstknap staerk' }, 'Gem')), felt(etiket, input), fejl));
}

const proev = (fn) => async () => {
  try {
    await fn();
  } catch (err) {
    besked(fejlTekst(err.code));
  }
};

function meldUd(team) {
  if (t.state.ur) return alert('Stop dit ur, før du melder dig ud.');
  const sidste = team.medlemmer.length === 1;
  const tekst = sidste
    ? `Du er det sidste medlem. Teamet og dets data kan ikke åbnes af nogen bagefter. Meld dig ud af ${team.navn}?`
    : `Meld dig ud af ${team.navn}? Dine registreringer bliver i teamet.`;
  if (!confirm(tekst)) return;
  proev(() => fjernMedlem(team.id, t.bruger.uid))();
}

export function teamSektion() {
  const team = t.team;
  if (!team) return null;
  const uid = t.bruger.uid;
  const mail = (adr) => () => { location.href = invitationsMail(adr, appAdresse(), team.navn); };
  const medlemmer = [...team.medlemmer].sort((a, b) => (a === uid ? -1 : b === uid ? 1 : personNavn(team, a).localeCompare(personNavn(team, b), 'da')));

  return [
    h('h2', {}, 'Team'),
    h('div', { class: 'kort' },
      raekke('Navn', team.navn, () => tekstArk('Teamets navn', 'Navn', team.navn, (v) => omdoeb(team.id, v))),
      raekke('Dit navn i teamet', personNavn(team, uid), () => tekstArk('Dit navn', 'Navn i teamet', personNavn(team, uid), (v) => saetMitNavn(team.id, uid, v))),
    ),
    h('div', { class: 'ark-overskrift' }, h('h3', {}, 'Medlemmer')),
    // Et tryk på et medlem viser profilen.
    h('div', { class: 'kort' }, medlemmer.map((m) => (m === uid
      ? h('div', { class: 'raekke klikbar', onclick: () => visProfil(m) }, h('span', { class: 'hoved' }, h('span', { class: 'titel' }, personNavn(team, m)), h('span', { class: 'under' }, 'Dig')), ikon('hoejre'))
      : h('div', { class: 'raekke klikbar', onclick: () => visProfil(m) },
        h('span', { class: 'hoved' }, h('span', { class: 'titel' }, personNavn(team, m)), h('span', { class: 'under' }, m === sjakbejs() ? 'Sjakbejs' : 'Se profil')),
        // Sjakbejsen kan kun selv forlade teamet, så rollen ikke kan overtages.
        m !== sjakbejs() && h('button', {
          type: 'button',
          class: 'tekstknap',
          onclick: (e) => {
            e.stopPropagation();
            if (confirm(`Fjern ${personNavn(team, m)} fra ${team.navn}? Registreringerne bliver i teamet.`)) proev(() => fjernMedlem(team.id, m))();
          },
        }, 'Fjern'))))),
    sjakbejsSektion(),
    team.inviterede.length > 0 && [
      h('div', { class: 'ark-overskrift' }, h('h3', {}, 'Inviterede')),
      h('div', { class: 'kort' }, team.inviterede.map((adr) => h('div', { class: 'raekke' },
        h('span', { class: 'hoved' }, h('span', { class: 'titel' }, adr), h('span', { class: 'under' }, 'Venter')),
        h('button', { type: 'button', class: 'tekstknap', onclick: mail(adr) }, 'Send e-mail'),
        h('button', { type: 'button', class: 'tekstknap', onclick: proev(() => traekTilbage(team.id, adr)) }, 'Træk tilbage')))),
    ],
    h('div', { class: 'kort' }, raekke('Invitér', 'Søg efter navn eller e-mail', () => inviterArk(team))),
    h('p', { class: 'hjaelp' }, 'Personen får besked i appen og en notifikation, hvis notifikationer er slået til. Bruger personen ikke appen endnu, så invitér på e-mail og tryk »Send e-mail«. Personen skal være godkendt til appen af en administrator.'),
    h('div', { class: 'kort' },
      raekke('Tilføj fra Mig', 'Enkelte kunder og opgaver', () => tilfoejFraMig(team.id)),
      raekke('Flyt mine data hertil', 'Kunder, opgaver, registreringer og poster fra Mig', () => flytHertil(team.id)),
    ),
    h('div', { class: 'knapper' }, h('button', { type: 'button', class: 'knap fare', onclick: () => meldUd(team) }, 'Meld dig ud')),
  ];
}

