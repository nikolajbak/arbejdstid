import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  markeringer, nyeInvitationer, soegBrugere, soegFaerdigheder, foreslaaFaerdigheder, egenFaerdighed, foedselsdagTekst, profilTal,
  durationMs, amountOf, dagsAfrunding, dagsTider, formatDuration, formatKr, parseHours, validateEntry,
} from '../core.js';

test('durationMs er slut minus start', () => {
  assert.equal(durationMs({ start: '2026-10-07T09:00:00', slut: '2026-10-07T11:15:00' }), 8100000);
});

test('durationMs er den faktiske tid, uden oprunding', () => {
  assert.equal(durationMs({ start: '2026-10-07T09:00:00', slut: '2026-10-07T09:16:00' }), 16 * 60000);
  assert.equal(durationMs({ start: '2026-10-07T09:00:00', slut: '2026-10-07T09:00:30' }), 30000);
});

test('amountOf regner med den faktiske tid', () => {
  assert.equal(amountOf({ start: '2026-10-07T09:00:00', slut: '2026-10-07T09:06:00', timepris: 800 }), 80);
});

test('amountOf bruger registreringens egen timepris', () => {
  assert.equal(amountOf({ start: '2026-10-07T09:00:00', slut: '2026-10-07T10:30:00', timepris: 800 }), 1200);
});

test('formatDuration viser t:mm og runder minutter ned', () => {
  assert.equal(formatDuration(8100000), '2:15');
  assert.equal(formatDuration(59000), '0:00');
  assert.equal(formatDuration(36000000), '10:00');
});

test('formatKr bruger tusindtalspunktum og decimalkomma', () => {
  assert.equal(formatKr(1234.5), '1.234,50 kr');
  assert.equal(formatKr(0), '0,00 kr');
  assert.equal(formatKr(1234567.891), '1.234.567,89 kr');
});

test('parseHours accepterer komma og punktum', () => {
  assert.equal(parseHours('2,5'), 2.5);
  assert.equal(parseHours('2.5'), 2.5);
  assert.equal(parseHours(' 3 '), 3);
});

test('parseHours afviser tomt, tekst, nul og negativ', () => {
  for (const s of ['', 'abc', '0', '-1', '2,5t']) assert.equal(parseHours(s), null, s);
});

test('validateEntry kræver slut efter start', () => {
  const fejl = 'Slut skal være efter start';
  assert.equal(validateEntry({ start: '2026-10-07T10:00:00', slut: '2026-10-07T10:00:00' }), fejl);
  assert.equal(validateEntry({ start: '2026-10-07T10:00:00', slut: '2026-10-07T09:00:00' }), fejl);
  assert.equal(validateEntry({ start: '2026-10-07T09:00:00', slut: '2026-10-07T10:00:00' }), null);
});

test('parseNumber tillader nul (timepris) men ikke tekst', async () => {
  const { parseNumber } = await import('../core.js');
  assert.equal(parseNumber('0'), 0);
  assert.equal(parseNumber('850,50'), 850.5);
  assert.equal(parseNumber('x'), null);
});

import { monthRange, inPeriod, groupByDay, summarize } from '../core.js';

test('monthRange med offset -1 krydser årsskifte', () => {
  const { from, to } = monthRange(new Date(2026, 0, 15), -1);
  assert.deepEqual(from, new Date(2025, 11, 1));
  assert.deepEqual(to, new Date(2026, 0, 1));
});

test('inPeriod bruger start og eksklusiv slutgrænse', () => {
  const { from, to } = monthRange(new Date(2026, 9, 7));
  assert.equal(inPeriod({ start: new Date(2026, 9, 31, 23, 30).toISOString() }, from, to), true);
  assert.equal(inPeriod({ start: new Date(2026, 10, 1, 0, 0).toISOString() }, from, to), false);
});

test('groupByDay lægger en registrering over midnat på startdagen', () => {
  const e = { id: 'a', start: new Date(2026, 9, 7, 23).toISOString(), slut: new Date(2026, 9, 8, 1).toISOString() };
  const dage = groupByDay([e]);
  assert.equal(dage.length, 1);
  assert.equal(dage[0].dag, '2026-10-07');
  assert.equal(dage[0].ms, 7200000);
});

test('groupByDay sorterer nyeste dag og registrering først', () => {
  const r = (id, d, h) => ({ id, start: new Date(2026, 9, d, h).toISOString(), slut: new Date(2026, 9, d, h + 1).toISOString() });
  const dage = groupByDay([r('a', 6, 9), r('b', 7, 9), r('c', 7, 13)]);
  assert.deepEqual(dage.map((d) => d.dag), ['2026-10-07', '2026-10-06']);
  assert.deepEqual(dage[0].entries.map((e) => e.id), ['c', 'b']);
});

test('summarize totaler pr. kunde og opgavetype med kopieret timepris og arkiveret kunde', () => {
  const kunder = [
    { id: 'k1', navn: 'Beta ApS', timepris: 900, arkiveret: false },
    { id: 'k2', navn: 'Alfa A/S', timepris: 500, arkiveret: true },
  ];
  const typer = [{ id: 't1', navn: 'Møde' }, { id: 't2', navn: 'Udvikling' }];
  const r = (kundeId, opgavetypeId, timer, timepris) => ({
    kundeId, opgavetypeId, timepris,
    start: '2026-10-07T08:00:00', slut: new Date(new Date('2026-10-07T08:00:00').getTime() + timer * 3600000).toISOString(),
  });
  const s = summarize([r('k1', 't1', 1, 800), r('k1', 't2', 2, 900), r('k2', 't1', 1, 500)], kunder, typer);
  assert.deepEqual(s.kunder.map((k) => k.navn), ['Alfa A/S', 'Beta ApS']);
  const beta = s.kunder[1];
  assert.equal(beta.ms, 3 * 3600000);
  assert.equal(beta.kr, 2600);
  assert.deepEqual(beta.typer.map((t) => [t.navn, t.kr]), [['Møde', 800], ['Udvikling', 1800]]);
  assert.equal(s.kunder[0].kr, 500);
  assert.equal(s.ms, 4 * 3600000);
  assert.equal(s.kr, 3100);
});

test('summarize viser ukendt kunde som (slettet)', () => {
  const s = summarize([{ kundeId: 'x', opgavetypeId: 'y', timepris: 100, start: '2026-10-07T08:00:00', slut: '2026-10-07T09:00:00' }], [], []);
  assert.equal(s.kunder[0].navn, '(slettet)');
  assert.equal(s.kunder[0].typer[0].navn, '(slettet)');
});

import { kvitteringNote, toCSV, validateBackup } from '../core.js';

const HEADER = 'Dato;Start;Slut;Kunde;Opgavetype;Timer;Timepris;Beløb;Heraf moms;Note';
const csvKunder = [{ id: 'k1', navn: 'Gammel Kunde', timepris: 800, arkiveret: true }];
const csvTyper = [{ id: 't1', navn: 'Møde' }];
const csvEntry = (note = '', start = [2026, 9, 7, 9, 0], timer = 1.5) => {
  const s = new Date(...start);
  return { kundeId: 'k1', opgavetypeId: 't1', timepris: 800, note, start: s.toISOString(), slut: new Date(s.getTime() + timer * 3600000).toISOString() };
};

test('toCSV starter med BOM og header', () => {
  const csv = toCSV([], csvKunder, csvTyper);
  assert.ok(csv.startsWith('﻿' + HEADER));
});

test('toCSV række har dansk dato, tid, decimalkomma og arkiveret kundenavn', () => {
  const linjer = toCSV([csvEntry()], csvKunder, csvTyper).split('\r\n');
  assert.equal(linjer[1], '07-10-2026;09:00;10:30;Gammel Kunde;Møde;1,50;800,00;1200,00;;');
});

test('toCSV sorterer ældste først', () => {
  const linjer = toCSV([csvEntry('b', [2026, 9, 8, 9, 0]), csvEntry('a', [2026, 9, 7, 9, 0])], csvKunder, csvTyper).split('\r\n');
  assert.ok(linjer[1].endsWith(';a'));
  assert.ok(linjer[2].endsWith(';b'));
});

test('toCSV escaper semikolon, anførselstegn og linjeskift', () => {
  const linje = toCSV([csvEntry('møde; "vigtigt"\nopfølgning')], csvKunder, csvTyper).split('\r\n').slice(1).join('\r\n');
  assert.ok(linje.endsWith(';"møde; ""vigtigt""\nopfølgning"'), linje);
});

test('toCSV bruger ingen tusindtalsseparator', () => {
  const linje = toCSV([csvEntry('', [2026, 9, 7, 0, 0], 2)], [{ id: 'k1', navn: 'K', timepris: 1000 }], csvTyper).split('\r\n')[1];
  assert.ok(linje.includes(';2,00;800,00;1600,00;'), linje);
  const dyr = { ...csvEntry('', [2026, 9, 7, 0, 0], 2), timepris: 1000 };
  assert.ok(toCSV([dyr], csvKunder, csvTyper).includes(';1000,00;2000,00;'));
});

test('validateBackup afviser ugyldige værdier', () => {
  for (const v of [null, {}, 'x', { version: 2, kunder: [], opgavetyper: [], registreringer: [] }, { version: 1, kunder: {}, opgavetyper: [], registreringer: [] }]) {
    const r = validateBackup(v);
    assert.equal(r.ok, false);
    assert.equal(typeof r.fejl, 'string');
  }
});

test('validateBackup accepterer gyldig backup og sætter ur til null', () => {
  const r = validateBackup({ version: 1, kunder: [], opgavetyper: [], registreringer: [] });
  assert.equal(r.ok, true);
  assert.equal(r.data.ur, null);
});

test('toCSV beskytter tekstfelter mod Excel-formler', () => {
  const linje = toCSV([csvEntry('- møde flyttet')], [{ id: 'k1', navn: '=SUM(1;2)' }], csvTyper).split('\r\n')[1];
  assert.ok(linje.includes(`;"'=SUM(1;2)";`), linje);
  assert.ok(linje.endsWith(";'- møde flyttet"), linje);
});

test('validateBackup afviser fejlformede elementer', () => {
  const gyldigKunde = { id: 'k', navn: 'K', timepris: 500, arkiveret: false };
  const gyldigType = { id: 't', navn: 'T', arkiveret: false };
  const gyldigReg = { id: 'r', kundeId: 'k', opgavetypeId: 't', start: '2026-10-07T08:00:00.000Z', slut: '2026-10-07T09:00:00.000Z', timepris: 500, note: '' };
  const med = (over) => ({ version: 1, kunder: [gyldigKunde], opgavetyper: [gyldigType], registreringer: [gyldigReg], ur: null, ...over });
  assert.equal(validateBackup(med({})).ok, true);
  const daarlige = [
    { registreringer: [null] },
    { registreringer: [{ ...gyldigReg, start: 'ikke en dato' }] },
    { registreringer: [{ ...gyldigReg, slut: gyldigReg.start }] },
    { registreringer: [{ ...gyldigReg, timepris: '500' }] },
    { registreringer: [{ ...gyldigReg, note: 5 }] },
    { kunder: [{ ...gyldigKunde, timepris: -1 }] },
    { kunder: [{ ...gyldigKunde, navn: null }] },
    { opgavetyper: [{ id: 't' }] },
    { ur: { kundeId: 'k', opgavetypeId: 't', start: 'x' } },
  ];
  for (const d of daarlige) assert.equal(validateBackup(med(d)).ok, false, JSON.stringify(d));
});

import { forskel, flet, normaliserEmail, fejlTekst } from '../core.js';

const tom = () => ({ kunder: [], opgavetyper: [], registreringer: [], ur: null });
const k = (id, navn, timepris = 1) => ({ id, navn, timepris, arkiveret: false });

test('forskel finder nye, ændrede og slettede elementer', () => {
  const foer = { ...tom(), kunder: [k('a', 'A'), k('b', 'B')] };
  const efter = { ...tom(), kunder: [k('a', 'A', 2), k('c', 'C')] };
  assert.deepEqual(forskel(foer, efter), [
    { type: 'set', samling: 'kunder', id: 'a', data: { navn: 'A', timepris: 2, arkiveret: false } },
    { type: 'set', samling: 'kunder', id: 'c', data: { navn: 'C', timepris: 1, arkiveret: false } },
    { type: 'slet', samling: 'kunder', id: 'b' },
  ]);
});

test('forskel ignorerer nøglerækkefølge og listerækkefølge', () => {
  const foer = { ...tom(), kunder: [k('a', 'A'), k('b', 'B')] };
  const efter = { ...tom(), kunder: [{ arkiveret: false, timepris: 1, navn: 'B', id: 'b' }, k('a', 'A')] };
  assert.deepEqual(forskel(foer, efter), []);
});

test('forskel melder ændret ur som én ur-op', () => {
  const ur = { kundeId: 'a', opgavetypeId: 't', start: '2026-10-07T08:00:00.000Z', note: '' };
  assert.deepEqual(forskel(tom(), { ...tom(), ur }), [{ type: 'ur', ur }]);
  assert.deepEqual(forskel({ ...tom(), ur }, { ...tom(), ur: { ...ur } }), []);
  assert.deepEqual(forskel({ ...tom(), ur }, tom()), [{ type: 'ur', ur: null }]);
});

test('forskel udfylder manglende arkiveret og note, så reglerne accepterer data', () => {
  const efter = {
    ...tom(),
    opgavetyper: [{ id: 't', navn: 'Møde' }],
    registreringer: [{ id: 'r', kundeId: 'a', opgavetypeId: 't', start: 's', slut: 'u', timepris: 1 }],
  };
  const ops = forskel(tom(), efter);
  assert.deepEqual(ops[0].data, { navn: 'Møde', arkiveret: false });
  assert.equal(ops[1].data.note, '');
  assert.deepEqual(forskel(efter, efter), []);
});

test('flet genbruger kunde og opgavetype med samme navn uanset store bogstaver', () => {
  const lokal = {
    ...tom(),
    kunder: [k('l1', 'acme')],
    opgavetyper: [{ id: 'lt', navn: 'møde', arkiveret: false }],
    registreringer: [{ id: 'r1', kundeId: 'l1', opgavetypeId: 'lt', start: 's', slut: 'u', timepris: 1, note: '' }],
  };
  const konto = { ...tom(), kunder: [k('k1', 'ACME')], opgavetyper: [{ id: 'kt', navn: 'Møde', arkiveret: false }] };
  const r = flet(lokal, konto);
  assert.deepEqual(r.kunder.map((x) => x.id), ['k1']);
  assert.deepEqual(r.opgavetyper.map((x) => x.id), ['kt']);
  assert.equal(r.registreringer[0].kundeId, 'k1');
  assert.equal(r.registreringer[0].opgavetypeId, 'kt');
});

test('flet tilføjer nye kunder og registreringer og springer kendte registrerings-id over', () => {
  const reg = (id, kundeId) => ({ id, kundeId, opgavetypeId: 't', start: 's', slut: 'u', timepris: 1, note: '' });
  const lokal = { ...tom(), kunder: [k('l2', 'Ny')], registreringer: [reg('r1', 'l2'), reg('r2', 'l2')] };
  const konto = { ...tom(), registreringer: [reg('r1', 'x')] };
  const r = flet(lokal, konto);
  assert.deepEqual(r.kunder.map((x) => x.id), ['l2']);
  assert.deepEqual(r.registreringer.map((x) => [x.id, x.kundeId]), [['r1', 'x'], ['r2', 'l2']]);
});

test('flet overfører kun lokalt ur, hvis kontoen intet har', () => {
  const urL = { kundeId: 'l', opgavetypeId: 't', start: 'a', note: '' };
  const urK = { kundeId: 'k', opgavetypeId: 't', start: 'b', note: '' };
  assert.deepEqual(flet({ ...tom(), ur: urL }, tom()).ur, urL);
  assert.deepEqual(flet({ ...tom(), ur: urL }, { ...tom(), ur: urK }).ur, urK);
});

test('normaliserEmail retter til små bogstaver og afviser ugyldige', () => {
  assert.equal(normaliserEmail(' Ven@Mail.DK '), 'ven@mail.dk');
  for (const s of ['ven', '', 'a@b', null]) assert.equal(normaliserEmail(s), null, String(s));
});

test('fejlTekst oversætter Firebase-fejl til dansk', () => {
  for (const kode of ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found']) {
    assert.equal(fejlTekst(kode), 'Forkert e-mail eller adgangskode.');
  }
  assert.equal(fejlTekst('auth/invalid-email'), 'Det ligner ikke en e-mailadresse. Tjek den.');
  assert.equal(fejlTekst('auth/missing-email'), 'Skriv din e-mail.');
  assert.equal(fejlTekst('auth/missing-password'), 'Skriv en adgangskode.');
  assert.equal(fejlTekst('auth/email-already-in-use'), 'Der findes allerede en konto med den e-mail. Log ind i stedet.');
  assert.equal(fejlTekst('auth/weak-password'), 'Adgangskoden skal være mindst 6 tegn.');
  assert.equal(fejlTekst('auth/network-request-failed'), 'Første login kræver internet.');
  assert.equal(fejlTekst('auth/too-many-requests'), 'For mange forsøg. Prøv igen om lidt.');
  assert.equal(fejlTekst('permission-denied'), 'Din adgang er fjernet.');
  assert.equal(fejlTekst('noget-andet'), 'Noget gik galt. Prøv igen.');
});

test('forskel ser et udefineret felt som fraværende', () => {
  const ur = { kundeId: 'a', opgavetypeId: 't', start: 's' };
  assert.deepEqual(forskel({ ...tom(), ur: { ...ur, note: undefined } }, { ...tom(), ur }), []);
});

// --- Redesign: farver, fortsæt, skift og valgfri opgave ----------------------

import {
  FARVER, farveFor, naesteFarve, senesteKombinationer, skiftUr, UDEN_OPGAVE,
} from '../core.js';

test('FARVER har de otte nøgler i fast rækkefølge', () => {
  assert.deepEqual(FARVER, ['skov', 'ler', 'indigo', 'blomme', 'rosa', 'okker', 'hav', 'skifer']);
});

test('farveFor bruger kundens farve eller en fast farve ud fra id', () => {
  assert.equal(farveFor({ id: 'x', farve: 'ler' }), 'ler');
  assert.equal(farveFor({ id: 'abc' }), farveFor({ id: 'abc' }));
  assert.ok(FARVER.includes(farveFor({ id: 'abc' })));
  assert.equal(farveFor({ id: 'abc', farve: 'lilla' }), farveFor({ id: 'abc' }));
  assert.ok(FARVER.includes(farveFor(undefined)));
});

test('naesteFarve vælger den mindst brugte, første ved lighed', () => {
  assert.equal(naesteFarve([]), 'skov');
  assert.equal(naesteFarve([{ farve: 'skov' }]), 'ler');
  assert.equal(naesteFarve([{ farve: 'skov', arkiveret: true }]), 'skov');
  assert.equal(naesteFarve(FARVER.map((farve) => ({ farve })).concat([{ farve: 'skov' }])), 'ler');
});

const r = (id, kundeId, opgavetypeId, slut) => ({ id, kundeId, opgavetypeId, start: '2026-10-01T08:00:00.000Z', slut, timepris: 1, note: '' });
const kunderK = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, navn: id, timepris: 1, arkiveret: false }));
const kort = (l) => l.map(({ kundeId, opgavetypeId }) => ({ kundeId, opgavetypeId }));
const typerK = [{ id: 't', navn: 't', arkiveret: false }, { id: 'gl', navn: 'gl', arkiveret: true }];

test('senesteKombinationer: unikke, nyeste først, højst 4', () => {
  const regs = [
    r('1', 'a', 't', '2026-10-01T09:00:00.000Z'),
    r('2', 'b', 't', '2026-10-02T09:00:00.000Z'),
    r('3', 'c', '', '2026-10-03T09:00:00.000Z'),
    r('4', 'a', 't', '2026-10-04T09:00:00.000Z'),
    r('5', 'd', 't', '2026-10-05T09:00:00.000Z'),
    r('6', 'e', 't', '2026-10-06T09:00:00.000Z'),
  ];
  assert.deepEqual(kort(senesteKombinationer(regs, kunderK, typerK, null)), [
    { kundeId: 'e', opgavetypeId: 't' },
    { kundeId: 'd', opgavetypeId: 't' },
    { kundeId: 'a', opgavetypeId: 't' },
    { kundeId: 'c', opgavetypeId: '' },
  ]);
});

test('senesteKombinationer udelader arkiverede kunder/typer og det kørende ur, men tillader tom opgave', () => {
  const kunder = [...kunderK, { id: 'x', navn: 'x', timepris: 1, arkiveret: true }];
  const regs = [
    r('1', 'a', '', '2026-10-01T09:00:00.000Z'),
    r('2', 'x', 't', '2026-10-02T09:00:00.000Z'),
    r('3', 'b', 'gl', '2026-10-03T09:00:00.000Z'),
    r('4', 'c', 't', '2026-10-04T09:00:00.000Z'),
    r('5', 'slettet', 't', '2026-10-05T09:00:00.000Z'),
    r('6', 'd', 'slettet', '2026-10-06T09:00:00.000Z'),
  ];
  const ur = { kundeId: 'c', opgavetypeId: 't', start: '2026-10-07T08:00:00.000Z', note: '' };
  assert.deepEqual(kort(senesteKombinationer(regs, kunder, typerK, ur)), [{ kundeId: 'a', opgavetypeId: '' }]);
  assert.deepEqual(kort(senesteKombinationer(regs, kunder, typerK, ur, 1)), [{ kundeId: 'a', opgavetypeId: '' }]);
});

test('skiftUr gemmer det kørende ur og starter det nye', () => {
  const tilstand = { kunder: [], opgavetyper: [], registreringer: [], ur: { kundeId: 'a', opgavetypeId: '', start: '2026-10-08T08:00:00.000Z', note: 'n' } };
  const ny = skiftUr(tilstand, { kundeId: 'b', opgavetypeId: 't' }, '2026-10-08T09:30:00.000Z', 800, 'r9');
  assert.deepEqual(ny.registreringer, [{ id: 'r9', kundeId: 'a', opgavetypeId: '', start: '2026-10-08T08:00:00.000Z', slut: '2026-10-08T09:30:00.000Z', timepris: 800, note: 'n' }]);
  assert.deepEqual(ny.ur, { kundeId: 'b', opgavetypeId: 't', start: '2026-10-08T09:30:00.000Z', note: '' });
  assert.equal(tilstand.registreringer.length, 0, 'tilstanden ændres ikke');
});

test('skiftUr uden kørende ur starter kun det nye', () => {
  const ny = skiftUr({ kunder: [], opgavetyper: [], registreringer: [], ur: null }, { kundeId: 'b', opgavetypeId: '' }, '2026-10-08T09:30:00.000Z', 800, 'r9');
  assert.deepEqual(ny.registreringer, []);
  assert.deepEqual(ny.ur, { kundeId: 'b', opgavetypeId: '', start: '2026-10-08T09:30:00.000Z', note: '' });
});

test('summarize samler tom opgave som Uden opgave sidst', () => {
  const regs = [r('1', 'a', '', '2026-10-01T09:00:00.000Z'), r('2', 'a', 't', '2026-10-01T09:00:00.000Z')];
  const s = summarize(regs, kunderK, [{ id: 't', navn: 'Ågård', arkiveret: false }]);
  assert.deepEqual(s.kunder[0].typer.map((x) => x.navn), ['Ågård', UDEN_OPGAVE]);
  assert.equal(UDEN_OPGAVE, 'Uden opgave');
});

test('toCSV giver tomt felt for tom opgave', () => {
  const csv = toCSV([r('1', 'a', '', '2026-10-01T09:00:00.000Z')], kunderK, typerK);
  assert.equal(csv.split('\r\n')[1].split(';')[4], '');
});

test('validateBackup accepterer farve og tom opgave, men ikke en farve der ikke er tekst', () => {
  const b = { version: 1, kunder: [{ id: 'a', navn: 'A', timepris: 1, farve: 'ler' }, { id: 'b', navn: 'B', timepris: 1 }], opgavetyper: [],
    registreringer: [r('1', 'a', '', '2026-10-01T09:00:00.000Z')], ur: { kundeId: 'a', opgavetypeId: '', start: '2026-10-01T10:00:00.000Z' } };
  assert.equal(validateBackup(b).ok, true);
});

test('validateBackup fjerner en ukendt farve i stedet for at sende den til databasen', () => {
  const b = { version: 1, kunder: [{ id: 'a', navn: 'A', timepris: 1, farve: 'lilla' }, { id: 'b', navn: 'B', timepris: 1, farve: null }], opgavetyper: [], registreringer: [] };
  const r = validateBackup(b);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.kunder.map((k) => 'farve' in k), [false, false]);
});

test('skiftUr gemmer ikke en registrering, der slutter før den starter (urforskel mellem enheder)', () => {
  const tilstand = { kunder: [], opgavetyper: [], registreringer: [], ur: { kundeId: 'a', opgavetypeId: '', start: '2026-10-08T09:30:05.000Z', note: '' } };
  const ny = skiftUr(tilstand, { kundeId: 'b', opgavetypeId: '' }, '2026-10-08T09:30:00.000Z', 800, 'r9');
  assert.deepEqual(ny.registreringer, []);
  assert.equal(ny.ur.kundeId, 'b');
});

import { skjulKombination, sidenTekst } from '../core.js';

test('senesteKombinationer giver tidspunktet for seneste registrering med', () => {
  const regs = [r('1', 'a', 't', '2026-10-01T09:00:00.000Z'), r('2', 'a', 't', '2026-10-03T09:00:00.000Z')];
  assert.deepEqual(senesteKombinationer(regs, kunderK, typerK, null), [{ kundeId: 'a', opgavetypeId: 't', sidst: '2026-10-03T09:00:00.000Z' }]);
});

test('en skjult kombination vises ikke, før der er arbejdet på den igen', () => {
  const regs = [r('1', 'a', 't', '2026-10-01T09:00:00.000Z'), r('2', 'b', '', '2026-10-02T09:00:00.000Z')];
  const skjult = skjulKombination({}, regs, { kundeId: 'a', opgavetypeId: 't' }, '2026-10-05T08:00:00.000Z');
  assert.deepEqual(kort(senesteKombinationer(regs, kunderK, typerK, null, 4, skjult)), [{ kundeId: 'b', opgavetypeId: '' }]);
  const igen = [...regs, r('3', 'a', 't', '2026-10-06T09:00:00.000Z')];
  assert.deepEqual(kort(senesteKombinationer(igen, kunderK, typerK, null, 4, skjult)), [
    { kundeId: 'a', opgavetypeId: 't' }, { kundeId: 'b', opgavetypeId: '' },
  ]);
});

test('skjulKombination rydder skjulte kombinationer, der er i brug igen', () => {
  const regs = [r('1', 'a', 't', '2026-10-06T09:00:00.000Z')];
  const gammel = skjulKombination({}, [], { kundeId: 'a', opgavetypeId: 't' }, '2026-10-05T08:00:00.000Z');
  const ny = skjulKombination(gammel, regs, { kundeId: 'b', opgavetypeId: '' }, '2026-10-07T08:00:00.000Z');
  assert.deepEqual(Object.values(ny), ['2026-10-07T08:00:00.000Z']);
  assert.equal(Object.keys(gammel).length, 1, 'den gamle ændres ikke');
});

test('sidenTekst siger i dag, i går, dage siden eller datoen', () => {
  const nu = new Date(2026, 9, 8, 12, 0);
  assert.equal(sidenTekst(new Date(2026, 9, 8, 7, 0).toISOString(), nu), 'i dag');
  assert.equal(sidenTekst(new Date(2026, 9, 7, 23, 0).toISOString(), nu), 'i går');
  assert.equal(sidenTekst(new Date(2026, 9, 4, 9, 0).toISOString(), nu), 'for 4 dage siden');
  assert.equal(sidenTekst(new Date(2026, 8, 20, 9, 0).toISOString(), nu), '20. sep.');
});

test('forskel melder ændrede skjulte kombinationer som én op', () => {
  const skjult = { 'a\u0000t': '2026-10-05T08:00:00.000Z' };
  assert.deepEqual(forskel(tom(), { ...tom(), skjult }), [{ type: 'skjult', skjult }]);
  assert.deepEqual(forskel({ ...tom(), skjult: {} }, tom()), []);
});

test('validateBackup beholder gyldige skjulte kombinationer og dropper ugyldige', () => {
  const b = (skjult) => ({ version: 1, kunder: [], opgavetyper: [], registreringer: [], skjult });
  assert.deepEqual(validateBackup(b({ x: '2026-10-05T08:00:00.000Z' })).data.skjult, { x: '2026-10-05T08:00:00.000Z' });
  assert.deepEqual(validateBackup(b({ x: 5 })).data.skjult, {});
  assert.deepEqual(validateBackup(b(undefined)).data.skjult, {});
});

test('flet beholder kontoens skjulte kombinationer', () => {
  const skjult = { x: '2026-10-05T08:00:00.000Z' };
  assert.deepEqual(flet(tom(), { ...tom(), skjult }).skjult, skjult);
});

// --- Poster ----------------------------------------------------------------------

import { POST_TYPER, postBeloeb, saldoer } from '../core.js';

const post = (type, beloeb, kundeId = 'k1', dato = '2026-10-08', note = '') => ({ id: `${type}${beloeb}`, kundeId, type, dato, beloeb, note });
const time = (kundeId, timepris) => ({ id: 'r', kundeId, opgavetypeId: '', start: '2026-10-08T08:00:00', slut: '2026-10-08T09:00:00', timepris, note: '' });

test('POST_TYPER har de fire visningsnavne', () => {
  assert.deepEqual(POST_TYPER, { udgift: 'Udgift', braendstof: 'Brændstof', kontant: 'Kontantudlæg', betaling: 'Betaling' });
});

test('postBeloeb giver plus for udgift og brændstof, minus for kontant og betaling', () => {
  assert.deepEqual(['udgift', 'braendstof', 'kontant', 'betaling'].map((x) => postBeloeb(post(x, 100))), [100, 100, -100, -100]);
});

test('saldoer lægger arbejde og udgifter sammen og trækker kontant og betaling fra', () => {
  const kunder = [k('k1', 'Michael'), k('k2', 'Anna')];
  const regs = [time('k1', 800)];
  const poster = [post('udgift', 200), post('kontant', 100)];
  assert.deepEqual(saldoer(regs, poster, kunder), [{ kundeId: 'k1', navn: 'Michael', saldo: 900 }]);
  assert.deepEqual(saldoer(regs, [...poster, post('betaling', 900)], kunder), []);
});

test('saldoer viser til gode som negativ og ukendt kunde som (slettet)', () => {
  assert.deepEqual(saldoer([], [post('kontant', 500, 'x')], []), [{ kundeId: 'x', navn: '(slettet)', saldo: -500 }]);
});

test('summarize tager kunder med, der kun har poster, og summerer poster pr. type', () => {
  const s = summarize([time('k1', 800)], [k('k1', 'B'), k('k2', 'A')], [], [post('udgift', 50, 'k2'), post('udgift', 25, 'k2'), post('betaling', 900, 'k1')]);
  assert.deepEqual(s.kunder.map((x) => [x.navn, x.kr, x.poster]), [
    ['A', 0, [{ type: 'udgift', navn: 'Udgift', kr: 75 }]],
    ['B', 800, [{ type: 'betaling', navn: 'Betaling', kr: 900 }]],
  ]);
  assert.equal(s.kr, 800);
});

test('toCSV skriver poster som linjer med fortegn sorteret efter dato', () => {
  const linjer = toCSV([time('k1', 800)], [k('k1', 'A')], [], [post('betaling', 900, 'k1', '2026-10-09', 'MobilePay'), post('udgift', 120.5, 'k1', '2026-10-07')]).split('\r\n');
  assert.equal(linjer[1], '07-10-2026;;;A;Udgift;;;120,50;;');
  assert.equal(linjer[3], '09-10-2026;;;A;Betaling;;;-900,00;;MobilePay');
  const medMoms = toCSV([], [k('k1', 'A')], [], [{ ...post('udgift', 125, 'k1', '2026-10-07'), moms: 25 }]).split('\r\n');
  assert.equal(medMoms[1], '07-10-2026;;;A;Udgift;;;125,00;25,00;');
});

test('kvitteringNote giver butik og varer med pris', () => {
  assert.equal(kvitteringNote({ butik: 'Netto', varer: [{ navn: 'Mælk', beloeb: 12.5 }, { navn: 'Pose', beloeb: 0 }] }), 'Netto: Mælk 12,50, Pose');
  assert.equal(kvitteringNote({ butik: '', varer: [] }), '');
});

test('validateBackup giver tomme poster for gammel backup og afviser ugyldige poster', () => {
  const base = { version: 1, kunder: [], opgavetyper: [], registreringer: [] };
  assert.deepEqual(validateBackup(base).data.poster, []);
  assert.equal(validateBackup({ ...base, poster: [post('udgift', 10)] }).ok, true);
  assert.equal(validateBackup({ ...base, poster: [{ ...post('udgift', 10), bilag: true }] }).ok, true);
  for (const p of [post('udgift', 0), post('gave', 10), { ...post('udgift', 10), dato: '8/10' }, { ...post('udgift', 10), bilag: 'ja' }, { ...post('udgift', 10), moms: 11 }]) {
    assert.equal(validateBackup({ ...base, poster: [p] }).ok, false, JSON.stringify(p));
  }
});

test('forskel skriver og sletter poster og udfylder note', () => {
  const p = { ...post('udgift', 10), note: undefined };
  assert.deepEqual(forskel(tom(), { ...tom(), poster: [p] }), [
    { type: 'set', samling: 'poster', id: p.id, data: { kundeId: 'k1', type: 'udgift', dato: '2026-10-08', beloeb: 10, note: '' } },
  ]);
  assert.deepEqual(forskel({ ...tom(), poster: [p] }, { ...tom(), poster: [] }), [{ type: 'slet', samling: 'poster', id: p.id }]);
});

test('flet tager telefonens poster med og omskriver kundeId', () => {
  const lokal = { ...tom(), kunder: [k('l1', 'acme')], poster: [post('udgift', 10, 'l1')] };
  const konto = { ...tom(), kunder: [k('k1', 'ACME')], poster: [post('betaling', 5, 'k1')] };
  const r = flet(lokal, konto);
  assert.deepEqual(r.poster.map((p) => [p.type, p.kundeId]), [['betaling', 'k1'], ['udgift', 'k1']]);
});

test('flet giver ikke poster et opgavetypeId-felt', () => {
  const r = flet({ ...tom(), poster: [post('udgift', 10, 'l1')] }, tom());
  assert.equal('opgavetypeId' in r.poster[0], false);
});

test('parseNumber forstår tusindtalspunktum, når der også er decimalkomma', async () => {
  const { parseNumber } = await import('../core.js');
  assert.equal(parseNumber('1.250,50'), 1250.5);
  assert.equal(parseNumber('12.500.000,00'), 12500000);
  // Kun tusindtalspunktum er tvetydigt (1,25 eller 1250) og afvises.
  assert.equal(parseNumber('1.250'), null);
  assert.equal(parseNumber('12.500.000'), null);
  assert.equal(parseNumber('8.5'), 8.5);
  assert.equal(parseNumber('1,250.5'), null);
});

// --- Teams -----------------------------------------------------------------------

import { registreringerFraUr, forPersoner, medPerson, personNavn, flytTilTeam, flytUdvalgtTilTeam } from '../core.js';

const tael = () => { let n = 0; return () => `id${++n}`; };
const urT = { kundeId: 'a', opgavetypeId: 't', start: '2026-10-08T08:00:00.000Z', note: 'n' };
const urValg = (person, nyId = tael()) => ({ slut: '2026-10-08T09:00:00.000Z', timepris: 800, opgavetypeId: 't', note: 'n', person, nyId });

test('registreringerFraUr laver én registrering pr. deltager med samme tider', () => {
  const regs = registreringerFraUr({ ...urT, deltagere: ['u1', 'u2'] }, urValg('u1'));
  assert.deepEqual(regs.map((r) => [r.id, r.person, r.start, r.slut, r.timepris]), [
    ['id1', 'u1', urT.start, '2026-10-08T09:00:00.000Z', 800],
    ['id2', 'u2', urT.start, '2026-10-08T09:00:00.000Z', 800],
  ]);
});

test('registreringerFraUr uden deltagere giver én for personen, og intet person-felt i Mig', () => {
  assert.deepEqual(registreringerFraUr(urT, urValg('u1')).map((r) => r.person), ['u1']);
  const mig = registreringerFraUr({ ...urT, deltagere: [] }, urValg(null));
  assert.equal(mig.length, 1);
  assert.equal('person' in mig[0], false);
});

test('skiftUr i et team gemmer for alle deltagere, og det nye ur har samme deltagere', () => {
  const tilstand = { registreringer: [], ur: { ...urT, deltagere: ['u1', 'u2'] } };
  const ny = skiftUr(tilstand, { kundeId: 'b', opgavetypeId: '' }, '2026-10-08T09:00:00.000Z', 800, 'r9', { person: 'u1', nyId: tael() });
  assert.deepEqual(ny.registreringer.map((r) => [r.id, r.person, r.kundeId]), [['r9', 'u1', 'a'], ['id1', 'u2', 'a']]);
  assert.deepEqual(ny.ur.deltagere, ['u1', 'u2']);
});

test('skiftUr i Mig er uændret: intet person-felt og ingen deltagere', () => {
  const ny = skiftUr({ registreringer: [], ur: urT }, { kundeId: 'b', opgavetypeId: '' }, '2026-10-08T09:00:00.000Z', 800, 'r9');
  assert.equal('person' in ny.registreringer[0], false);
  assert.equal('deltagere' in ny.ur, false);
});

test('forPersoner laver én registrering pr. person og ingen person uden personer', () => {
  const base = { kundeId: 'a', opgavetypeId: '', start: 's', slut: 'u', timepris: 1, note: '' };
  assert.deepEqual(forPersoner(base, ['u1', 'u2', 'u3'], tael()).map((r) => [r.id, r.person]), [['id1', 'u1'], ['id2', 'u2'], ['id3', 'u3']]);
  const mig = forPersoner(base, [], tael());
  assert.deepEqual(mig.map((r) => r.id), ['id1']);
  assert.equal('person' in mig[0], false);
});

test('medPerson filtrerer på person, og null giver alle', () => {
  const regs = [{ person: 'u1' }, { person: 'u2' }];
  assert.deepEqual(medPerson(regs, 'u2'), [{ person: 'u2' }]);
  assert.equal(medPerson(regs, null).length, 2);
});

test('personNavn giver gemt navn eller (tidligere medlem)', () => {
  const team = { navne: { u1: 'Nikolaj' } };
  assert.equal(personNavn(team, 'u1'), 'Nikolaj');
  assert.equal(personNavn(team, 'u9'), '(tidligere medlem)');
});

test('toCSV med personNavn tilføjer Person-kolonnen sidst, også tom for poster', () => {
  const reg = { ...time('k1', 800), person: 'u1' };
  const linjer = toCSV([reg], [k('k1', 'A')], [], [post('udgift', 10, 'k1', '2026-10-09')], (uid) => (uid === 'u1' ? 'Nikolaj' : '')).split('\r\n');
  assert.ok(linjer[0].endsWith('Dato;Start;Slut;Kunde;Opgavetype;Timer;Timepris;Beløb;Heraf moms;Note;Person'));
  assert.ok(linjer[1].endsWith(';Nikolaj'));
  assert.ok(linjer[2].endsWith('10,00;;;'));
});

test('flytTilTeam fletter efter navn, sætter person og giver ingen dubletter ved anden kørsel', () => {
  const reg = (id, kundeId) => ({ id, kundeId, opgavetypeId: 'lt', start: 's', slut: 'u', timepris: 1, note: '' });
  const mig = { ...tom(), kunder: [k('l1', 'acme'), k('l2', 'Ny')], opgavetyper: [{ id: 'lt', navn: 'Møde', arkiveret: false }],
    registreringer: [reg('r1', 'l1'), reg('r2', 'l2')], poster: [post('udgift', 10, 'l1')], ur: urT, skjult: { x: 'y' } };
  const team = { ...tom(), kunder: [k('k1', 'ACME')], opgavetyper: [], registreringer: [], poster: [], ur: null, skjult: {} };
  const { tilstand, antal } = flytTilTeam(mig, team, 'u1');
  assert.equal(antal, 2);
  assert.deepEqual(tilstand.kunder.map((x) => x.id), ['k1', 'l2']);
  assert.deepEqual(tilstand.registreringer.map((r) => [r.id, r.kundeId, r.person]), [['r1', 'k1', 'u1'], ['r2', 'l2', 'u1']]);
  assert.equal(tilstand.poster[0].kundeId, 'k1');
  assert.equal(tilstand.ur, null);
  assert.deepEqual(tilstand.skjult, {});
  const igen = flytTilTeam(mig, tilstand, 'u1');
  assert.equal(igen.antal, 0);
  assert.equal(igen.tilstand.registreringer.length, 2);
  assert.equal(igen.tilstand.kunder.length, 2);
  assert.equal(igen.tilstand.poster.length, 1);
});

test('flytUdvalgtTilTeam flytter kunden med historik og kopierer opgaver', () => {
  const reg = (id, kundeId, opgavetypeId) => ({ id, kundeId, opgavetypeId, start: 's', slut: 'u', timepris: 1, note: '' });
  const typer = [{ id: 't1', navn: 'Møde', arkiveret: false }, { id: 't2', navn: 'Kørsel', arkiveret: false }, { id: 't3', navn: 'Andet', arkiveret: false }];
  const mig = { ...tom(), kunder: [k('l1', 'acme'), k('l2', 'Bliver')], opgavetyper: typer,
    registreringer: [reg('r1', 'l1', 't1'), reg('r2', 'l2', 't2')], poster: [post('udgift', 10, 'l1'), post('udgift', 20, 'l2')], ur: null, skjult: {} };
  const team = { ...tom(), kunder: [k('k1', 'ACME')], opgavetyper: [], registreringer: [], poster: [], ur: null, skjult: {} };
  const r = flytUdvalgtTilTeam(mig, team, 'u1', { kunder: ['l1'], opgavetyper: ['t3'] });
  assert.equal(r.antal, 1);
  assert.deepEqual(r.team.kunder.map((x) => x.id), ['k1']);
  // Opgaven, som den flyttede tid bruger, følger med, og den valgte kopieres.
  assert.deepEqual(r.team.opgavetyper.map((x) => x.navn), ['Møde', 'Andet']);
  assert.deepEqual(r.team.registreringer.map((x) => [x.id, x.kundeId, x.person]), [['r1', 'k1', 'u1']]);
  assert.deepEqual(r.team.poster.map((x) => [x.beloeb, x.kundeId]), [[10, 'k1']]);
  assert.deepEqual(r.mig.kunder.map((x) => x.id), ['l2']);
  assert.deepEqual(r.mig.registreringer.map((x) => x.id), ['r2']);
  assert.deepEqual(r.mig.poster.map((x) => x.beloeb), [20]);
  assert.equal(r.mig.opgavetyper.length, 3);
  // Afbrudt efter teamet blev skrevet: en ny kørsel giver ingen dubletter.
  const igen = flytUdvalgtTilTeam(mig, r.team, 'u1', { kunder: ['l1'], opgavetyper: ['t3'] });
  assert.equal(igen.antal, 0);
  assert.equal(igen.team.registreringer.length, 1);
  assert.equal(igen.team.opgavetyper.length, 2);
});

test('flytUdvalgtTilTeam med kun opgaver lader Mig være uændret', () => {
  const mig = { ...tom(), kunder: [k('l1', 'A')], opgavetyper: [{ id: 't1', navn: 'Møde', arkiveret: false }], registreringer: [], poster: [], ur: null, skjult: {} };
  const team = { ...tom(), kunder: [], opgavetyper: [], registreringer: [], poster: [], ur: null, skjult: {} };
  const r = flytUdvalgtTilTeam(mig, team, 'u1', { kunder: [], opgavetyper: ['t1'] });
  assert.deepEqual(r.team.opgavetyper.map((x) => x.navn), ['Møde']);
  assert.deepEqual(r.team.kunder, []);
  assert.deepEqual(r.mig, mig);
});

test('registreringerFraUr springer deltagere over, der ikke længere er medlemmer', () => {
  const regs = registreringerFraUr({ ...urT, deltagere: ['u1', 'u2'] }, { ...urValg('u1'), medlemmer: ['u1'] });
  assert.deepEqual(regs.map((r) => r.person), ['u1']);
  const ingen = registreringerFraUr({ ...urT, deltagere: ['u2'] }, { ...urValg('u1'), medlemmer: ['u1'] });
  assert.deepEqual(ingen.map((r) => r.person), ['u1']);
});

test('skiftUr fjerner deltagere, der ikke længere er medlemmer, fra både registreringer og det nye ur', () => {
  const ny = skiftUr({ registreringer: [], ur: { ...urT, deltagere: ['u1', 'u2'] } }, { kundeId: 'b', opgavetypeId: '' }, '2026-10-08T09:00:00.000Z', 800, 'r9', { person: 'u1', nyId: tael(), medlemmer: ['u1'] });
  assert.deepEqual(ny.registreringer.map((r) => r.person), ['u1']);
  assert.equal('deltagere' in ny.ur, false);
});

import { invitationsMail } from '../core.js';

test('invitationsMail bygger et mailto-link med appens adresse', () => {
  const url = new URL(invitationsMail('ven@mail.dk', 'https://x.dk/app/'));
  assert.equal(url.protocol, 'mailto:');
  assert.equal(url.pathname, 'ven@mail.dk');
  const tekst = url.searchParams.get('body');
  assert.match(url.searchParams.get('subject'), /Arbejdstid/);
  assert.match(tekst, /https:\/\/x\.dk\/app\//);
  assert.match(tekst, /ven@mail\.dk/);
  assert.doesNotMatch(url.href, /\+/, 'mellemrum skal være %20, ikke +');
});

test('invitationsMail nævner teamet, når der er et', () => {
  const url = new URL(invitationsMail('ven@mail.dk', 'https://x.dk/', 'Kontoret & Co'));
  assert.match(url.searchParams.get('subject'), /Kontoret & Co/);
  assert.match(url.searchParams.get('body'), /Kontoret & Co/);
});

import { afregning } from '../core.js';

const reg = (id, dag, kundeId = 'k1') => ({ id, kundeId, opgavetypeId: '', start: `${dag}T08:00:00`, slut: `${dag}T09:00:00`, timepris: 800, note: '' });
const pst = (id, type, beloeb, dato, kundeId = 'k1') => ({ id, kundeId, type, dato, beloeb, note: '' });

test('afregning dækker det ældste først og markerer det næste delvist', () => {
  const { status, afregnetTil } = afregning(
    [reg('r2', '2026-10-02'), reg('r1', '2026-10-01'), reg('r3', '2026-10-03')],
    [pst('b', 'betaling', 1000, '2026-10-05'), pst('u', 'udgift', 100, '2026-10-01')],
  );
  assert.equal(status.get('u'), 'afregnet');
  assert.equal(status.get('r1'), 'afregnet');
  assert.equal(status.get('r2'), 'delvis');
  assert.equal(status.has('r3'), false);
  assert.equal(status.has('b'), false);
  assert.equal(afregnetTil.get('k1'), '2026-10-01');
});

test('afregning holder kunder adskilt og tæller kontantudlæg som betaling', () => {
  const { status, afregnetTil } = afregning([reg('a', '2026-10-01'), reg('b', '2026-10-01', 'k2')], [pst('k', 'kontant', 800, '2026-10-01')]);
  assert.equal(status.get('a'), 'afregnet');
  assert.equal(status.has('b'), false);
  assert.equal(afregnetTil.has('k2'), false);
});

test('afregnetTil springer en dag over, der også har noget åbent', () => {
  const r = [reg('a', '2026-10-01'), reg('b', '2026-10-02'), { ...reg('c', '2026-10-02'), start: '2026-10-02T10:00:00', slut: '2026-10-02T11:00:00' }];
  const { afregnetTil } = afregning(r, [pst('p', 'betaling', 1600, '2026-10-03')]);
  assert.equal(afregnetTil.get('k1'), '2026-10-01');
});

import { kundeOversigt } from '../core.js';

test('afregning giver resten på den delvist afregnede', () => {
  const { rest } = afregning([reg('a', '2026-10-01'), reg('b', '2026-10-02')], [pst('p', 'betaling', 1000, '2026-10-03')]);
  assert.equal(rest.get('b'), 600);
});

test('kundeOversigt samler saldo, opgaver, udestående og betalinger for én kunde', () => {
  const typer = [{ id: 't1', navn: 'Have' }];
  const o = kundeOversigt(
    'k1',
    [{ ...reg('a', '2026-10-01'), opgavetypeId: 't1' }, reg('b', '2026-10-02'), reg('c', '2026-10-03'), reg('x', '2026-10-03', 'k2')],
    [pst('u', 'udgift', 200, '2026-10-04'), pst('p', 'betaling', 1000, '2026-10-05'), pst('k', 'kontant', 100, '2026-10-06'), pst('y', 'betaling', 50, '2026-10-06', 'k2')],
    typer,
  );
  assert.equal(o.saldo, 3 * 800 + 200 - 1100);
  assert.equal(o.betalt, 1100);
  assert.deepEqual(o.afregninger.map((p) => p.id), ['k', 'p']);
  assert.deepEqual(o.afregnet.map((l) => l.x.id), ['a']);
  assert.deepEqual(o.udestaaende.map((l) => [l.x.id, l.aabent]), [['b', 500], ['c', 800], ['u', 200]]);
  assert.equal(o.udestaaendeKr, o.saldo);
  assert.equal(o.afregnetTil, '2026-10-01');
  assert.deepEqual(o.opgaver.map((x) => [x.navn, x.kr, x.aabent]), [['Have', 800, 0], ['Uden opgave', 1600, 1300]]);
});

test('kundeOversigt uden noget giver nul og tomme lister', () => {
  const o = kundeOversigt('k9', [reg('a', '2026-10-01')], [], []);
  assert.equal(o.saldo, 0);
  assert.equal(o.afregnetTil, null);
  assert.equal(o.udestaaende.length + o.afregnet.length + o.afregninger.length + o.opgaver.length, 0);
});

// --- Godkendelse -------------------------------------------------------------

import { godkendte, ventende, markerRettelse, godkend, nyeBeskeder } from '../core.js';

const godkIds = () => { let i = 0; return () => `n${++i}`; };
const godkBase = { kundeId: 'k1', opgavetypeId: '', start: '2026-10-19T08:00:00.000Z', slut: '2026-10-19T09:00:00.000Z', timepris: 500, note: '' };

test('godkendte udelader ventende, ventende giver kun dem til uid', () => {
  const l = [{ id: 'a' }, { id: 'b', afventer: true, person: 'x' }, { id: 'c', afventer: true, person: 'y' }];
  assert.deepEqual(godkendte(l).map((x) => x.id), ['a']);
  assert.deepEqual(ventende(l, 'x').map((x) => x.id), ['b']);
});

test('forPersoner markerer andres registreringer, ikke ens egen', () => {
  const r = forPersoner(godkBase, ['mig', 'ven'], godkIds(), 'mig');
  assert.equal(r[0].afventer, undefined);
  assert.equal(r[0].oprettetAf, undefined);
  assert.deepEqual([r[1].afventer, r[1].oprettetAf], [true, 'mig']);
  assert.deepEqual(forPersoner(godkBase, null, godkIds()), [{ id: 'n1', ...godkBase }]);
});

test('registreringerFraUr og skiftUr markerer deltagerne', () => {
  const ur = { kundeId: 'k1', opgavetypeId: '', start: godkBase.start, deltagere: ['mig', 'ven'] };
  const r = registreringerFraUr(ur, { slut: godkBase.slut, timepris: 500, person: 'mig', nyId: godkIds(), medlemmer: ['mig', 'ven'] });
  assert.deepEqual(r.map((x) => x.afventer ?? false), [false, true]);
  const s = skiftUr({ registreringer: [], ur }, { kundeId: 'k2' }, godkBase.slut, 500, 'id1', { person: 'mig', nyId: godkIds(), medlemmer: ['mig', 'ven'] });
  assert.deepEqual(s.registreringer.map((x) => x.afventer ?? false), [false, true]);
});

test('markerRettelse: andens rettelse venter, personens egen godkender', () => {
  const x = { id: 'a', person: 'ven' };
  assert.deepEqual(markerRettelse(x, 'mig'), { id: 'a', person: 'ven', afventer: true, oprettetAf: 'mig' });
  assert.deepEqual(markerRettelse({ ...x, afventer: true, oprettetAf: 'mig' }, 'ven'), x);
  assert.deepEqual(godkend({ ...x, afventer: true, oprettetAf: 'mig' }), x);
  assert.deepEqual(markerRettelse({ id: 'b', type: 'betaling' }, 'mig'), { id: 'b', type: 'betaling' });
  assert.deepEqual(markerRettelse({ ...x, afventer: true }, null), x);
});

test('nyeBeskeder: nye ventende grupperes pr. person', () => {
  const v = (id, person) => ({ id, person, afventer: true, oprettetAf: 'mig' });
  const b = nyeBeskeder({ registreringer: [], poster: [] }, { registreringer: [v('a', 'ven'), v('b', 'ven'), v('c', 'tre')], poster: [v('p', 'ven')] }, 'mig');
  assert.deepEqual(b, [{ til: 'tre', slags: 'afventer', antal: 1 }, { til: 'ven', slags: 'afventer', antal: 3 }]);
});

test('nyeBeskeder: egen ventende rettet igen giver ingen besked', () => {
  const a = { id: 'a', person: 'ven', afventer: true, oprettetAf: 'mig', note: '' };
  assert.deepEqual(nyeBeskeder({ registreringer: [a], poster: [] }, { registreringer: [{ ...a, note: 'ny' }], poster: [] }, 'mig'), []);
});

test('nyeBeskeder: afvist går til den, der oprettede, og kun fra personen', () => {
  const a = { id: 'a', person: 'mig', afventer: true, oprettetAf: 'ven' };
  assert.deepEqual(nyeBeskeder({ registreringer: [a], poster: [] }, { registreringer: [], poster: [] }, 'mig'), [{ til: 'ven', slags: 'afvist', antal: 1 }]);
  // Ophavspersonen sletter selv sin ventende: ingen besked.
  assert.deepEqual(nyeBeskeder({ registreringer: [a], poster: [] }, { registreringer: [], poster: [] }, 'ven'), []);
  // Basislinjen mangler allerede posten (slettet på en anden enhed): ingen besked.
  assert.deepEqual(nyeBeskeder({ registreringer: [], poster: [] }, { registreringer: [], poster: [] }, 'mig'), []);
});

test('moms: kunder med moms betaler 25 % oven i tiden, udgifter er uændrede', () => {
  const kunder = [{ id: 'm', navn: 'Med', timepris: 800, moms: true }, { id: 'u', navn: 'Uden', timepris: 800, moms: false }];
  const r = (kundeId) => ({ id: kundeId, kundeId, opgavetypeId: '', start: '2026-10-07T09:00:00', slut: '2026-10-07T10:00:00', timepris: 800 });
  assert.equal(amountOf(r('m'), kunder), 1000);
  assert.equal(amountOf(r('u'), kunder), 800);
  assert.equal(amountOf(r('m')), 800);
  const udgift = { id: 'p', kundeId: 'm', type: 'udgift', dato: '2026-10-07', beloeb: 100, note: '' };
  assert.deepEqual(saldoer([r('m')], [udgift], kunder), [{ kundeId: 'm', navn: 'Med', saldo: 1100 }]);
  assert.equal(kundeOversigt('m', [r('m')], [udgift], [], kunder).saldo, 1100);
  assert.equal(summarize([r('m')], kunder, []).kr, 1000);
  assert.equal(afregning([r('m')], [{ ...udgift, type: 'betaling', beloeb: 1000 }], kunder).status.get('m'), 'afregnet');
  const linje = toCSV([r('m')], kunder, []).split('\r\n')[1];
  assert.ok(linje.endsWith(';800,00;1000,00;200,00;'));
  assert.equal(validateBackup({ version: 1, kunder: [{ ...kunder[0], moms: 'ja' }], opgavetyper: [], registreringer: [] }).ok, false);
  assert.equal(validateBackup({ version: 1, kunder, opgavetyper: [], registreringer: [] }).ok, true);
});

// --- Opgaver på en kunde: idé, godkendt, udført --------------------------------

const opg = (id, kundeId, niveau = 'ide') => ({ id, kundeId, titel: `Opgave ${id}`, niveau, dato: '2026-10-22', note: '' });

test('opgaver synkroniseres, flettes med deres kunde og følger kunden til et team', () => {
  assert.deepEqual(forskel(tom(), { ...tom(), opgaver: [{ ...opg('o1', 'a'), note: undefined }] }),
    [{ type: 'set', samling: 'opgaver', id: 'o1', data: { kundeId: 'a', titel: 'Opgave o1', niveau: 'ide', dato: '2026-10-22', note: '' } }]);
  const f = flet({ ...tom(), kunder: [k('l1', 'acme')], opgaver: [opg('o1', 'l1'), opg('o2', 'l1')] },
    { ...tom(), kunder: [k('k1', 'ACME')], opgaver: [opg('o1', 'k1', 'udfoert')] });
  assert.deepEqual(f.opgaver.map((o) => [o.id, o.kundeId, o.niveau]), [['o1', 'k1', 'udfoert'], ['o2', 'k1', 'ide']]);
  const mig = { ...tom(), kunder: [k('l1', 'acme'), k('l2', 'Bliver')], poster: [], opgaver: [opg('o1', 'l1'), opg('o2', 'l2')], skjult: {} };
  const team = { ...tom(), kunder: [k('k1', 'ACME')], poster: [], opgaver: [], skjult: {} };
  const r = flytUdvalgtTilTeam(mig, team, 'u1', { kunder: ['l1'], opgavetyper: [] });
  assert.deepEqual(r.team.opgaver.map((o) => [o.id, o.kundeId]), [['o1', 'k1']]);
  assert.deepEqual(r.mig.opgaver.map((o) => o.id), ['o2']);
});

test('validateBackup tager opgaver med og afviser et ukendt niveau', () => {
  const backup = (opgaver) => ({ version: 1, kunder: [], opgavetyper: [], registreringer: [], opgaver });
  assert.deepEqual(validateBackup({ version: 1, kunder: [], opgavetyper: [], registreringer: [] }).data.opgaver, []);
  assert.equal(validateBackup(backup([opg('o1', 'a', 'godkendt')])).ok, true);
  assert.equal(validateBackup(backup([opg('o1', 'a', 'maaske')])).ok, false);
  assert.equal(validateBackup(backup([{ ...opg('o1', 'a'), titel: '' }])).ok, false);
});

test('nyeInvitationer: kun usete vises, og kun nuværende huskes', () => {
  const r = nyeInvitationer([{ id: 'a' }, { id: 'b' }], ['a', 'gammel']);
  assert.deepEqual(r.nye, [{ id: 'b' }]);
  assert.deepEqual(r.sete, ['a', 'b']);
  assert.deepEqual(nyeInvitationer([], ['a']), { nye: [], sete: [] });
});

test('soegBrugere: filtrerer mens der skrives, udelader og sorterer', () => {
  const brugere = [
    { uid: '1', navn: 'Anders Holm', email: 'anders@firma.dk' },
    { uid: '2', navn: 'Mette Andersen', email: 'mette@firma.dk' },
    { uid: '3', navn: 'Søren', email: 'soeren@x.dk' },
    { uid: '4', navn: 'Bo', email: 'bo@firma.dk' },
  ];
  const navne = (l) => l.map((b) => b.navn);
  assert.deepEqual(navne(soegBrugere(brugere, 'and')), ['Anders Holm', 'Mette Andersen']);
  assert.deepEqual(navne(soegBrugere(brugere, 'AND', ['1'])), ['Mette Andersen']);
  assert.deepEqual(navne(soegBrugere(brugere, 'soren')), ['Søren']);
  assert.deepEqual(navne(soegBrugere(brugere, 'mette firma')), ['Mette Andersen']);
  assert.deepEqual(navne(soegBrugere(brugere, '', ['bo@firma.dk'])), ['Anders Holm', 'Mette Andersen', 'Søren']);
  assert.deepEqual(soegBrugere(brugere, 'xyz'), []);
  assert.equal(soegBrugere(brugere, '', [], 2).length, 2);
});

test('soegFaerdigheder: søger uden at vise valgte, begyndelse først', () => {
  assert.deepEqual(soegFaerdigheder('tøm'), ['Tømrer']);
  assert.deepEqual(soegFaerdigheder('tomrer'), ['Tømrer']);
  assert.deepEqual(soegFaerdigheder('kørekort c'), ['Kørekort C', 'Kørekort CE']);
  assert.deepEqual(soegFaerdigheder('kørekort c', ['Kørekort C']), ['Kørekort CE']);
  assert.deepEqual(soegFaerdigheder('vvs'), ['VVS', 'Autorisation (VVS)']);
  assert.deepEqual(soegFaerdigheder(''), []);
});

test('foreslaaFaerdigheder: det, der står sammen med de valgte, kommer først', () => {
  const andre = [['Tømrer', 'Arbejde i højden'], ['Tømrer', 'Arbejde i højden'], ['Rengøring'], ['Rengøring'], ['Rengøring']];
  const f = foreslaaFaerdigheder(['Tømrer'], andre);
  assert.equal(f[0], 'Arbejde i højden');
  assert.ok(!f.includes('Tømrer'));
  assert.equal(f[1], 'Rengøring');
  assert.ok(f.includes('Blikkenslager'));
  assert.equal(foreslaaFaerdigheder([], [])[0], 'Anlægsgartner');
  assert.equal(foreslaaFaerdigheder([], andre)[0], 'Rengøring');
  assert.ok(!foreslaaFaerdigheder([], [['Fritekst']]).includes('Fritekst'));
});

test('soegFaerdigheder: finder også andres egne færdigheder', () => {
  assert.deepEqual(soegFaerdigheder('sejl', [], 12, ['Sejlads']), ['Sejlads']);
  assert.deepEqual(soegFaerdigheder('sejl', ['Sejlads'], 12, ['Sejlads']), []);
});

test('egenFaerdighed: rydder op og genbruger kendte stavemåder', () => {
  assert.equal(egenFaerdighed('  sejlads   og  navigation '), 'Sejlads og navigation');
  assert.equal(egenFaerdighed('tomrer'), 'Tømrer');
  assert.equal(egenFaerdighed('SEJLADS', ['Sejlads']), 'Sejlads');
  assert.equal(egenFaerdighed('   '), '');
  assert.equal(egenFaerdighed('x'.repeat(60)).length, 40);
});

test('foedselsdagTekst: dato og alder', () => {
  assert.equal(foedselsdagTekst('1990-03-12', new Date(2026, 2, 11)), '12. marts 1990 · 35 år');
  assert.equal(foedselsdagTekst('1990-03-12', new Date(2026, 2, 12)), '12. marts 1990 · 36 år');
  assert.equal(foedselsdagTekst(''), '');
});

test('profilTal: egne godkendte registreringer i alt, måned og år', () => {
  const r = (start, slut, extra = {}) => ({ kundeId: 'k1', start, slut, timepris: 400, ...extra });
  const regs = [
    r('2026-10-05T08:00:00', '2026-10-05T10:00:00', { person: 'a' }),
    r('2026-03-01T08:00:00', '2026-03-01T09:00:00', { person: 'a', kundeId: 'k2' }),
    r('2025-12-01T08:00:00', '2025-12-01T09:00:00', { person: 'a' }),
    r('2026-10-06T08:00:00', '2026-10-06T09:00:00', { person: 'b' }),
    r('2026-10-07T08:00:00', '2026-10-07T09:00:00', { person: 'a', afventer: true }),
  ];
  const t = profilTal(regs, 'a', new Date(2026, 9, 22));
  assert.deepEqual(t.iAlt, { ms: 4 * 3600000, kr: 1600 });
  assert.deepEqual(t.aar, { ms: 3 * 3600000, kr: 1200 });
  assert.deepEqual(t.maaned, { ms: 2 * 3600000, kr: 800 });
  assert.equal(t.antal, 3);
  assert.equal(t.kunder, 2);
  assert.equal(t.topKundeId, 'k1');
  assert.equal(t.snitTimepris, 400);
  assert.equal(t.foerste, '2025-12-01T08:00:00');
  assert.equal(profilTal([], 'a').snitTimepris, 0);
});

import { kundeForbrug, forbrugTekst } from '../core.js';

test('kundeForbrug samler tid og poster i perioden for én kunde', () => {
  const kunder = [{ id: 'k', navn: 'Beta ApS' }, { id: 'a', navn: 'Andre' }];
  const typer = [{ id: 't', navn: 'Udvikling' }];
  const regs = [
    { kundeId: 'k', opgavetypeId: 't', timepris: 500, start: '2026-10-07T08:00:00', slut: '2026-10-07T10:00:00' },
    { kundeId: 'k', opgavetypeId: 't', timepris: 500, start: '2026-09-30T08:00:00', slut: '2026-09-30T09:00:00' },
    { kundeId: 'a', opgavetypeId: 't', timepris: 500, start: '2026-10-07T08:00:00', slut: '2026-10-07T09:00:00' },
  ];
  const poster = [
    { kundeId: 'k', type: 'braendstof', beloeb: 300, dato: '2026-10-02' },
    { kundeId: 'k', type: 'braendstof', beloeb: 200, dato: '2026-10-31' },
    { kundeId: 'k', type: 'udgift', beloeb: 120, dato: '2026-11-01' },
    { kundeId: 'k', type: 'betaling', beloeb: 1000, dato: '2026-10-15' },
  ];
  const f = kundeForbrug('k', regs, poster, typer, kunder, new Date(2026, 9, 1), new Date(2026, 10, 1));
  assert.equal(f.ms, 2 * 3600000);
  assert.equal(f.tidKr, 1000);
  assert.deepEqual(f.typer.map((x) => [x.navn, x.ms]), [['Udvikling', 2 * 3600000]]);
  assert.deepEqual(f.poster.map(({ liste, ...p }) => p), [{ type: 'braendstof', navn: 'Brændstof', kr: 500, antal: 2 }]);
  // Detaljerne: nyeste først.
  assert.deepEqual(f.poster[0].liste.map((p) => p.dato), ['2026-10-31', '2026-10-02']);
  assert.deepEqual(f.registreringer.map((r) => r.start), ['2026-10-07T08:00:00']);
  assert.deepEqual(f.betalinger.map((p) => p.beloeb), [1000]);
  assert.equal(f.udlaeg, 500);
  assert.equal(f.iAlt, 1500);
  assert.equal(f.betalt, 1000);
  // Uden periode: al tid.
  const alt = kundeForbrug('k', regs, poster, typer, kunder);
  assert.equal(alt.ms, 3 * 3600000);
  assert.equal(alt.iAlt, 1500 + 500 + 120);
});

test('forbrugTekst kan sendes til kunden', () => {
  const f = { ms: 2 * 3600000, tidKr: 1000, typer: [{ navn: 'Udvikling', ms: 2 * 3600000, kr: 1000 }], poster: [{ type: 'braendstof', navn: 'Brændstof', kr: 500, antal: 2 }], udlaeg: 500, iAlt: 1500, betalt: 1000 };
  const s = forbrugTekst('Beta ApS', 'Oktober 2026', f, 620);
  assert.equal(s, [
    'Beta ApS · Oktober 2026',
    '',
    'Tid: 2:00 timer · 1.000,00 kr',
    '  Udvikling: 2:00 · 1.000,00 kr',
    'Brændstof (2): 500,00 kr',
    '',
    'I alt: 1.500,00 kr',
    'Betalt: 1.000,00 kr',
    'Udestående i dag: 620,00 kr',
  ].join('\n'));
});

// --- Flere timepriser ---------------------------------------------------------------

import { erHelligdag, satsVed, tidsstykker } from '../core.js';

const lok = (...a) => new Date(...a).toISOString();
const kundeMedSatser = {
  timepris: 500,
  satser: [
    { navn: 'Weekend', timepris: 800, dage: [6, 0], fra: '', til: '', helligdage: true },
    { navn: 'Aften', timepris: 650, dage: [1, 2, 3, 4, 5], fra: '18:00', til: '06:00', helligdage: false },
  ],
};

test('danske helligdage', () => {
  assert.equal(erHelligdag(new Date(2026, 3, 5)), true); // påskedag 2026
  assert.equal(erHelligdag(new Date(2026, 3, 2)), true); // skærtorsdag
  assert.equal(erHelligdag(new Date(2026, 4, 14)), true); // Kr. himmelfart
  assert.equal(erHelligdag(new Date(2026, 4, 25)), true); // 2. pinsedag
  assert.equal(erHelligdag(new Date(2026, 11, 25)), true);
  assert.equal(erHelligdag(new Date(2026, 0, 1)), true);
  assert.equal(erHelligdag(new Date(2026, 4, 1)), false); // store bededag er afskaffet
  assert.equal(erHelligdag(new Date(2026, 3, 7)), false);
});

test('satsVed vælger efter ugedag, tidsrum og helligdag', () => {
  assert.equal(satsVed(kundeMedSatser, new Date(2026, 10, 13, 10)).timepris, 500); // fredag formiddag
  assert.equal(satsVed(kundeMedSatser, new Date(2026, 10, 13, 19)).timepris, 650); // fredag aften
  assert.equal(satsVed(kundeMedSatser, new Date(2026, 10, 14, 3)).timepris, 800); // lørdag nat: højeste vinder
  assert.equal(satsVed(kundeMedSatser, new Date(2026, 10, 17, 3)).timepris, 650); // tirsdag nat fra mandag aften
  assert.equal(satsVed(kundeMedSatser, new Date(2026, 3, 6, 10)).timepris, 800); // 2. påskedag, mandag
  assert.equal(satsVed({ timepris: 500 }, new Date()).timepris, 500);
  assert.equal(satsVed({ timepris: 500, satser: [{ navn: 'x', timepris: 'fejl' }] }, new Date()).timepris, 500);
});

test('tidsstykker deler ved grænserne og samler ens priser', () => {
  assert.deepEqual(tidsstykker(kundeMedSatser, lok(2026, 10, 13, 16), lok(2026, 10, 13, 20)), [
    { start: lok(2026, 10, 13, 16), slut: lok(2026, 10, 13, 18), timepris: 500 },
    { start: lok(2026, 10, 13, 18), slut: lok(2026, 10, 13, 20), timepris: 650 },
  ]);
  // Fredag aften over midnat ind i weekenden.
  assert.deepEqual(tidsstykker(kundeMedSatser, lok(2026, 10, 13, 22), lok(2026, 10, 14, 2)).map((s) => s.timepris), [650, 800]);
  // Hele lørdagen er ét stykke.
  assert.equal(tidsstykker(kundeMedSatser, lok(2026, 10, 14, 8), lok(2026, 10, 14, 17)).length, 1);
  assert.deepEqual(tidsstykker({ timepris: 500 }, lok(2026, 10, 13, 8), lok(2026, 10, 13, 9)), [
    { start: lok(2026, 10, 13, 8), slut: lok(2026, 10, 13, 9), timepris: 500 },
  ]);
});

test('et stoppet ur deles i registreringer pr. timepris og person', () => {
  let n = 0;
  const ur = { kundeId: 'k', opgavetypeId: 't', start: lok(2026, 10, 13, 17), deltagere: ['a', 'b'] };
  const nye = registreringerFraUr(ur, { slut: lok(2026, 10, 13, 19), timepris: kundeMedSatser, nyId: () => `id${n++}`, person: 'a', medlemmer: ['a', 'b'] });
  assert.equal(nye.length, 4);
  assert.deepEqual(nye.map((r) => [r.person, r.timepris]), [['a', 500], ['b', 500], ['a', 650], ['b', 650]]);
  assert.equal(nye[0].id, 'id0');
});

test('backup med satser er gyldig', () => {
  const b = { version: 1, kunder: [{ id: 'k', navn: 'A', ...kundeMedSatser }], opgavetyper: [], registreringer: [] };
  assert.equal(validateBackup(b).ok, true);
  assert.equal(validateBackup({ ...b, kunder: [{ id: 'k', navn: 'A', timepris: 1, satser: 'x' }] }).ok, false);
});

// --- Oprunding pr. arbejdsdag -----------------------------------------------------

const dagReg = (id, fra, til, ekstra = {}) => ({ id, kundeId: 'k', opgavetypeId: '', start: `2026-10-07T${fra}:00`, slut: `2026-10-07T${til}:00`, timepris: 800, note: '', ...ekstra });
const K = [{ id: 'k', navn: 'K' }];
const tillaegListe = (alle) => [...dagsAfrunding(alle)].map(([e, ms]) => [e.id, ms / 60000]);

test('hver registrering tæller sine faktiske minutter', () => {
  assert.equal(durationMs(dagReg('a', '09:00', '09:05')), 5 * 60000);
  assert.equal(amountOf(dagReg('a', '09:00', '09:06')), 80);
});

test('dagens sum rundes op én gang; tillægget ligger på dagens sidste registrering', () => {
  const alle = [dagReg('a', '09:00', '09:05'), dagReg('c', '11:00', '11:02'), dagReg('b', '10:00', '10:05')];
  assert.deepEqual(tillaegListe(alle), [['c', 3]]);
  const tider = dagsTider(alle);
  assert.deepEqual(alle.map((e) => tider.get(e) / 60000), [5, 5, 5]);
});

test('går dagens sum op i hele kvarterer, er der intet tillæg', () => {
  assert.deepEqual(tillaegListe([dagReg('a', '09:00', '09:10'), dagReg('b', '10:00', '10:05')]), []);
});

test('en enkelt kort registrering rundes op til et kvarter', () => {
  assert.deepEqual(tillaegListe([dagReg('a', '09:00', '09:01')]), [['a', 14]]);
});

test('forskellige dage, kunder, personer og afventende rundes hver for sig', () => {
  const alle = [
    dagReg('a', '09:00', '09:05'),
    dagReg('b', '09:00', '09:05', { start: '2026-10-08T09:00:00', slut: '2026-10-08T09:05:00' }),
    dagReg('c', '09:00', '09:05', { kundeId: 'x' }),
    dagReg('d', '09:00', '09:05', { person: 'p2' }),
    dagReg('e', '09:30', '09:35', { afventer: true }),
  ];
  assert.deepEqual(tillaegListe(alle).map(([, ms]) => ms), [10, 10, 10, 10, 10]);
});

test('summarize, saldoer og groupByDay tæller dagens oprunding med', () => {
  const alle = [dagReg('a', '09:00', '09:05'), dagReg('b', '10:00', '10:05')];
  assert.equal(summarize(alle, K, []).ms, 15 * 60000);
  assert.ok(Math.abs(saldoer(alle, [], K)[0].saldo - 200) < 1e-9);
  assert.equal(groupByDay(alle)[0].ms, 15 * 60000);
});

test('tillægget faktureres til den sidste registrerings timepris', () => {
  const alle = [dagReg('a', '16:55', '17:00'), dagReg('b', '17:00', '17:50', { timepris: 1000 })];
  assert.deepEqual(tillaegListe(alle), [['b', 5]]);
  assert.ok(Math.abs(saldoer(alle, [], K)[0].saldo - (5 / 60 * 800 + 55 / 60 * 1000)) < 1e-9);
});

test('toCSV viser faktisk tid og oprundingen som egen række', () => {
  const alle = [dagReg('a', '09:00', '09:05'), dagReg('b', '10:00', '10:05')];
  const r = toCSV(alle, K, []).split('\r\n');
  assert.equal(r.length, 4);
  assert.match(r[1], /;09:00;09:05;K;;0,08;800,00;66,67;/);
  assert.match(r[3], /;;;K;Afrunding til kvarter;0,08;800,00;66,67;/);
});

test('toCSV af et udsnit tager oprundingen fra hele listen', () => {
  const alle = [dagReg('a', '09:00', '09:05'), dagReg('b', '10:00', '10:05')];
  assert.equal(toCSV([alle[0]], K, [], [], null, alle).split('\r\n').length, 2);
  assert.equal(toCSV([alle[1]], K, [], [], null, alle).split('\r\n').length, 3);
});

test('markeringer: summerer ventende i ens teams og invitationer', () => {
  const teams = [{ id: 'a' }, { id: 'b' }];
  const r = markeringer({ a: 2, b: 3, gammel: 9 }, teams, [{ id: 'c' }]);
  assert.deepEqual(r, { ialt: 6, prTeam: { a: 2, b: 3 }, klar: true });
});

test('markeringer: ikke klar, før alle teams har svaret', () => {
  const r = markeringer({ a: 1 }, [{ id: 'a' }, { id: 'b' }], []);
  assert.deepEqual(r, { ialt: 1, prTeam: { a: 1, b: 0 }, klar: false });
});

// --- Løn til teamet ------------------------------------------------------------------

import { loenOversigt, saldoer as saldoerL, afregning as afregningL, toCSV as toCSVL, forskel as forskelL } from '../core.js';

const lReg = (id, person, start, slut, extra = {}) => ({ id, kundeId: 'k1', opgavetypeId: '', start, slut, timepris: 500, note: '', person, ...extra });
const lTeam = { medlemmer: ['a', 'b'] };

test('loenOversigt: rundet tid × kundens timepris + udlæg − udbetalt; kontanter fra kunder trækkes ikke fra', () => {
  const regs = [lReg('r1', 'a', '2026-11-03T08:00:00', '2026-11-03T09:10:00')];
  const poster = [
    { id: 'p1', kundeId: 'k1', type: 'udgift', dato: '2026-11-03', beloeb: 100, note: '', person: 'a' },
    { id: 'p2', kundeId: 'k1', type: 'braendstof', dato: '2026-11-03', beloeb: 50, note: '', person: 'a' },
    { id: 'p3', kundeId: 'k1', type: 'kontant', dato: '2026-11-03', beloeb: 30, note: '', person: 'a' },
    { id: 'p4', kundeId: 'k1', type: 'betaling', dato: '2026-11-03', beloeb: 999, note: '' },
  ];
  const udb = [{ id: 'u1', person: 'a', dato: '2026-11-05', beloeb: 200, note: '' }];
  const [a, b] = loenOversigt(lTeam, regs, poster, udb);
  assert.deepEqual(a, { person: 'a', ms: 75 * 60000, msAfventer: 0, linjer: [{ kundeId: 'k1', sats: 500, ms: 75 * 60000, kr: 625 }],
    optjent: 625, udlaeg: 150, udbetalt: 200, tilGode: 575, sidstTilOgMed: null });
  assert.equal(b.person, 'b');
  assert.equal(b.tilGode, 0);
});

test('loenOversigt: én linje pr. kunde og timepris; afventende tæller ikke', () => {
  const regs = [
    lReg('r1', 'a', '2026-11-09T08:00:00', '2026-11-09T09:00:00'),
    lReg('r2', 'a', '2026-11-09T18:00:00', '2026-11-09T19:00:00', { timepris: 700 }),
    lReg('r3', 'a', '2026-11-10T08:00:00', '2026-11-10T09:00:00', { kundeId: 'k2', timepris: 300 }),
    lReg('r4', 'a', '2026-11-11T08:00:00', '2026-11-11T09:00:00', { afventer: true, oprettetAf: 'b' }),
  ];
  const afv = { id: 'p1', kundeId: 'k1', type: 'udgift', dato: '2026-11-03', beloeb: 100, note: '', person: 'a', afventer: true, oprettetAf: 'b' };
  const [a] = loenOversigt(lTeam, regs, [afv], []);
  assert.equal(a.optjent, 500 + 700 + 300);
  assert.equal(a.udlaeg, 0);
  assert.equal(a.ms, 3 * 3600000);
  assert.equal(a.msAfventer, 3600000);
  assert.deepEqual(a.linjer, [
    { kundeId: 'k1', sats: 500, ms: 3600000, kr: 500 },
    { kundeId: 'k1', sats: 700, ms: 3600000, kr: 700 },
    { kundeId: 'k2', sats: 300, ms: 3600000, kr: 300 },
  ]);
});

test('loenOversigt: til og med en dato tæller kun tid og udlæg til da, men alle udbetalinger', () => {
  const regs = [
    lReg('r1', 'a', '2026-11-03T08:00:00', '2026-11-03T09:00:00'),
    lReg('r2', 'a', '2026-11-20T08:00:00', '2026-11-20T09:00:00'),
  ];
  const poster = [
    { id: 'p1', kundeId: '', type: 'udgift', dato: '2026-11-04', beloeb: 100, note: 'Boremaskine', person: 'a' },
    { id: 'p2', kundeId: 'k1', type: 'udgift', dato: '2026-11-21', beloeb: 40, note: '', person: 'a' },
  ];
  const udb = [
    { id: 'u1', person: 'a', dato: '2026-11-05', beloeb: 550, note: '', tilOgMed: '2026-11-04' },
    { id: 'u2', person: 'a', dato: '2026-11-25', beloeb: 10, note: '' },
  ];
  const [a] = loenOversigt(lTeam, regs, poster, udb, '2026-11-15');
  assert.equal(a.optjent, 500);
  assert.equal(a.udlaeg, 100);
  assert.equal(a.udbetalt, 560);
  assert.equal(a.tilGode, 40);
  assert.equal(a.sidstTilOgMed, '2026-11-04');
  assert.equal(loenOversigt(lTeam, regs, poster, udb)[0].tilGode, 1000 + 140 - 560);
});

test('saldoer, afregning og CSV: et udlæg uden kunde er teamets og faktureres ingen', () => {
  const p = { id: 'p1', kundeId: '', type: 'udgift', dato: '2026-11-04', beloeb: 100, note: '', person: 'a' };
  assert.deepEqual(saldoerL([], [p], []), []);
  assert.equal(afregningL([], [p], []).status.size, 0);
  assert.match(toCSVL([], [], [], [p]), /Teamet \(ingen kunde\)/);
});

test('loenOversigt: tidligere medlem vises kun med noget åbent', () => {
  const team = { medlemmer: ['a'] };
  const regs = [lReg('r1', 'x', '2026-11-03T08:00:00', '2026-11-03T09:00:00', { timepris: 100 })];
  assert.deepEqual(loenOversigt(team, regs, [], []).map((p) => p.person), ['a', 'x']);
  const udb = [{ id: 'u1', person: 'x', dato: '2026-11-05', beloeb: 100, note: '' }];
  assert.deepEqual(loenOversigt(team, regs, [], udb).map((p) => p.person), ['a']);
});

// Nikolajs tid i Handydamen 6/10–18/12 2026 fra CSV-eksporten (afstemt 2026-12-18):
// 53:15 timer = 9.885,00 kr til kundernes timepris + 592,15 kr udlæg.
const nikolajsTid = [
  ['2026-10-06', '09:00', '09:30', 'c', 200],
  ['2026-10-06', '09:00', '09:30', 'm', 180],
  ['2026-10-06', '09:30', '10:30', 'm', 180],
  ['2026-10-06', '10:30', '12:30', 'c', 200],
  ['2026-10-06', '12:30', '12:45', 'm', 180],
  ['2026-10-06', '12:45', '13:00', 'g', 200],
  ['2026-10-06', '13:30', '15:30', 'c', 200],
  ['2026-10-07', '09:00', '09:30', 'm', 180],
  ['2026-10-07', '11:30', '12:00', 'm', 180],
  ['2026-10-07', '12:00', '15:45', 'm', 180],
  ['2026-10-08', '09:00', '09:30', 'm', 180],
  ['2026-10-08', '09:30', '11:30', 'm', 180],
  ['2026-10-08', '11:30', '14:45', 'g', 200],
  ['2026-10-22', '12:13', '12:40', 'c', 200],
  ['2026-10-22', '12:41', '13:10', 'c', 200],
  ['2026-10-22', '13:10', '14:58', 'm', 180],
  ['2026-10-22', '14:58', '15:08', 'c', 200],
  ['2026-10-22', '15:26', '15:26', 'c', 200],
  ['2026-10-23', '09:44', '10:36', 'c', 200],
  ['2026-10-23', '10:36', '15:24', 'c', 200],
  ['2026-11-17', '12:30', '15:30:40', 'm', 180],
  ['2026-11-20', '09:45', '15:30', 'm', 180],
  ['2026-12-01', '10:15', '15:16', 'm', 180],
  ['2026-12-03', '10:00', '12:52', 'm', 180],
  ['2026-12-15', '10:45', '14:45', 'm', 180],
  ['2026-12-18', '09:30', '15:30', 'a', 180],
];

test('loenOversigt: Nikolajs tid til kundernes timepris med dagsoprunding giver 10.477,15 kr', () => {
  const regs = nikolajsTid.map(([dag, fra, til, kundeId, timepris], i) =>
    ({ ...lReg(`n${i}`, 'n', `${dag}T${fra}`, `${dag}T${til}`), kundeId, timepris }));
  const poster = [['2026-11-20', 16], ['2026-12-01', 460.3], ['2026-12-03', 115.85]]
    .map(([dato, beloeb], i) => ({ id: `u${i}`, kundeId: 'm', type: 'udgift', dato, beloeb, note: '', person: 'n' }));
  const [n] = loenOversigt({ medlemmer: ['n'] }, regs, poster, []);
  assert.equal(n.ms, (53 * 60 + 15) * 60000);
  assert.equal(Math.round(n.optjent * 100) / 100, 9885);
  assert.equal(Math.round((n.optjent + n.udlaeg) * 100) / 100, 10477.15);
  const til22 = loenOversigt({ medlemmer: ['n'] }, regs, poster, [{ id: 'b', person: 'n', dato: '2026-11-22', beloeb: 1800, note: '' }], '2026-11-22')[0];
  assert.equal(Math.round(til22.tilGode * 100) / 100, 6616 - 1800);
});

test('forskel skriver og sletter udbetalinger, og Mig uden feltet giver ingen ops', () => {
  const u = { id: 'u1', person: 'a', dato: '2026-11-05', beloeb: 200, note: '' };
  assert.deepEqual(forskelL({ udbetalinger: [] }, { udbetalinger: [u] }), [{ type: 'set', samling: 'udbetalinger', id: 'u1', data: { person: 'a', dato: '2026-11-05', beloeb: 200, note: '' } }]);
  assert.deepEqual(forskelL({ udbetalinger: [u] }, { udbetalinger: [] }), [{ type: 'slet', samling: 'udbetalinger', id: 'u1' }]);
  assert.deepEqual(forskelL({ kunder: [] }, { kunder: [] }), []);
});

// --- Detaljer bag en kundes linje i lønnen ------------------------------------------

import { loenDetaljer } from '../core.js';

test('loenDetaljer: dag for dag med faktisk tid, afrunding, rundet tid og beløb; kun personens egne', () => {
  const regs = [
    lReg('r1', 'a', '2026-11-03T08:00:00', '2026-11-03T08:50:00'),
    lReg('r2', 'a', '2026-11-03T09:00:00', '2026-11-03T09:13:00', { timepris: 700 }),
    lReg('r3', 'a', '2026-11-04T08:00:00', '2026-11-04T09:00:00'),
    lReg('r4', 'b', '2026-11-03T08:00:00', '2026-11-03T09:00:00'),
    lReg('r5', 'a', '2026-11-03T10:00:00', '2026-11-03T11:00:00', { kundeId: 'k2' }),
    lReg('r6', 'a', '2026-11-05T08:00:00', '2026-11-05T08:10:00', { afventer: true, oprettetAf: 'b' }),
  ];
  const poster = [
    { id: 'p1', kundeId: 'k1', type: 'braendstof', dato: '2026-11-04', beloeb: 50, note: '', person: 'a' },
    { id: 'p2', kundeId: 'k1', type: 'udgift', dato: '2026-11-03', beloeb: 100, note: 'Skruer', person: 'a' },
    { id: 'p3', kundeId: 'k1', type: 'kontant', dato: '2026-11-03', beloeb: 30, note: '', person: 'a' },
    { id: 'p4', kundeId: 'k1', type: 'udgift', dato: '2026-11-03', beloeb: 70, note: '', person: 'b' },
    { id: 'p5', kundeId: 'k2', type: 'udgift', dato: '2026-11-03', beloeb: 20, note: '', person: 'a' },
    { id: 'p6', kundeId: 'k1', type: 'udgift', dato: '2026-11-05', beloeb: 9, note: '', person: 'a', afventer: true, oprettetAf: 'b' },
  ];
  const d = loenDetaljer(regs, poster, 'a', 'k1');
  assert.deepEqual(d.dage.map((x) => x.dag), ['2026-11-03', '2026-11-04']);
  const [d1, d2] = d.dage;
  assert.deepEqual(d1.registreringer.map((x) => [x.r.id, x.ms / 60000, x.tillaeg / 60000, x.sats]), [['r1', 50, 0, 500], ['r2', 13, 12, 700]]);
  assert.equal(d1.faktisk, 63 * 60000);
  assert.equal(d1.afrunding, 12 * 60000);
  assert.equal(d1.rundet, 75 * 60000);
  assert.equal(Math.round(d1.kr * 100) / 100, Math.round(((50 / 60) * 500 + (25 / 60) * 700) * 100) / 100);
  assert.equal(d2.kr, 500);
  assert.deepEqual(d.udlaeg.map((x) => x.id), ['p2', 'p1']);
  assert.equal(d.udlaegKr, 150);
  assert.equal(d.msAfventer, 15 * 60000);
  assert.equal(d.rundet, 135 * 60000);
  assert.equal(d.iAlt, d.kr + 150);
});

test('loenDetaljer stemmer med loenOversigt for hver kunde (Nikolajs tid)', () => {
  const regs = nikolajsTid.map(([dag, fra, til, kundeId, timepris], i) =>
    ({ ...lReg(`n${i}`, 'n', `${dag}T${fra}`, `${dag}T${til}`), kundeId, timepris }));
  const [n] = loenOversigt({ medlemmer: ['n'] }, regs, [], []);
  for (const kundeId of ['c', 'm', 'g', 'a']) {
    const d = loenDetaljer(regs, [], 'n', kundeId);
    const linjer = n.linjer.filter((l) => l.kundeId === kundeId);
    assert.equal(Math.round(d.kr * 100), Math.round(linjer.reduce((s, l) => s + l.kr, 0) * 100), kundeId);
    assert.equal(d.rundet, linjer.reduce((s, l) => s + l.ms, 0), kundeId);
  }
});
