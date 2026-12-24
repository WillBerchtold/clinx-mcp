// Writes 340b-wording.json: the words of the state 340B laws and of the bills that name 340B, for the
// wording search (src/wording.js).
//
//   node scripts/make-wording.mjs --bills <340b-bills.json> --texts <folder> [--federal <folder>]
//        --laws <340b-state-laws.json> --law-texts <the clinx-340b folder> --out <file>
//
// In plain words: the tables of laws and bills hold facts about each one and a sentence or two of its
// text. This reads the official texts those tables were made from, leaves out what is not the text
// (scripts/wording-text.mjs), and writes them in one file:
//   --bills    the table of bills, as the site serves it
//   --texts    a folder with the saved text of each state bill, named <bill_id>.txt
//   --federal  a folder with the bulk files of bill texts from govinfo.gov (BILLS-*.zip), for Congress
//   --laws     the table of laws, as the site serves it: it names the saved text of each law
//   --law-texts  the folder of the laws dataset, which holds those texts, and in laws/code-sections.csv the
//              sections of a state's code that a law leans on
//
// A bill that is about 340B is held whole. So is any short text. Of a long bill or act that is about other
// things too, only the parts that name 340B are held, each with the sections around it.
//
// One entry is one version of one text, with the version's name, what kind of version it is and its day.
// Today there is one version of each bill. An earlier version is one more entry with the same id, and a bill
// of an earlier year that the table does not list is an entry with its own stage, stage_date and session;
// nothing else in the file or the search changes.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { clean, countWords, dayOfVersion, isCodePage, namesSection, numberKey, onlyInSummary, partsAround, unreadable, versionOf } from './wording-text.mjs';

/** A text of up to this many words is held whole, whatever it is about; a law is allowed more, since each one is on the books. */
const WHOLE = { bill: 2500, law: 8000 };

const { values: given } = parseArgs({ options: { bills: { type: 'string' }, texts: { type: 'string' }, federal: { type: 'string' }, laws: { type: 'string' }, 'law-texts': { type: 'string' }, out: { type: 'string' } } });
for (const name of ['bills', 'texts', 'laws', 'law-texts', 'out']) {
  if (!given[name]) {
    console.error(`make-wording: give --${name}`);
    process.exit(1);
  }
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const cells = (value) => String(value ?? '').split('|').map((part) => part.trim()).filter(Boolean);

/** A small CSV reader: quoted cells, doubled quotation marks and line breaks inside a cell. */
function csv(path) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); } else cell += c;
  }
  if (cell !== '' || rows.at(-1).length) rows.at(-1).push(cell);
  const [head, ...rest] = rows.filter((row) => row.length > 1);
  return rest.map((row) => Object.fromEntries(head.map((name, i) => [name, row[i] ?? ''])));
}

// ---- The laws -----------------------------------------------------------------------------------

const lawTexts = given['law-texts'];
const lawsTable = readJson(given.laws);
const billsTable = readJson(given.bills);
const optional = (name) => (existsSync(join(lawTexts, 'laws', name)) ? csv(join(lawTexts, 'laws', name)) : []);
const bounds = new Map(optional('text-bounds.csv').map((row) => [row.law_id, row]));

const CODE_DAY = 'the day ClinX saved this section of the state\'s code; it can hold changes made after the act';
const texts = [];
const notHeld = [];
const flat = (words) => words.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Where a passage the table quotes stands in a text, or nothing. */
function placeOf(text, passage) {
  const want = passage.match(/[A-Za-z0-9]+/g) ?? [];
  if (want.length < 4) return -1;
  return text.search(new RegExp(want.slice(0, 14).join('[^A-Za-z0-9]+'), 'i'));
}

function entry(base, text, { whole, also = [] }) {
  const kept = whole ? [text] : partsAround(text, also);
  return { ...base, whole, words: countWords(text), ...(whole ? {} : { words_held: kept.reduce((sum, part) => sum + countWords(part), 0) }), parts: kept };
}

/** The passages a law's row quotes from a file, so that a long act keeps the part each of them stands in. */
function quotesFrom(law, path) {
  const who = law.who_can_act ?? {};
  const pairs = [['sue_quote', 'sue_text'], ['penalty_quote', 'penalty_text']].flatMap(([quote, file]) => {
    const files = cells(who[file]);
    return cells(who[quote]).map((passage, i) => [passage, files[i] ?? files[0]]);
  });
  return [...pairs.filter(([, file]) => file === path).map(([passage]) => passage), ...(law.source_text === path ? cells(law.quote) : [])];
}

const billsOf = (law) => String(law.bill ?? '').split(';').map((one) => one.trim()).filter(Boolean);
const lawNumbers = new Map();
for (const law of lawsTable.laws) {
  for (const one of billsOf(law)) lawNumbers.set(`${law.state}|${numberKey(one)}|${law.session_year}`, law.law_id);
  const path = law.source_text;
  if (!path || !existsSync(join(lawTexts, path))) {
    notHeld.push({ id: law.law_id, of: 'law', state: law.state, why: 'no text was saved' });
    continue;
  }
  const [day, dayIs] = law.signed_date ? [law.signed_date, 'the day the law was signed'] : law.effective_date ? [law.effective_date, 'the day the law took effect'] : ['', 'the table holds no day for this text'];
  // A second saved page is held only where the table quotes from it: it is then the act as passed, beside the section of the code.
  const second = quotesFrom(law, law.more_text).length > 0 && existsSync(join(lawTexts, law.more_text));
  for (const [file, url, cut] of [[path, law.source_url, bounds.get(law.law_id)], ...(second ? [[law.more_text, law.more_url]] : [])]) {
    const text = clean(readFileSync(join(lawTexts, file), 'utf8'), law.state, cut);
    const code = isCodePage(url);
    const also = quotesFrom(law, file).map((passage) => placeOf(text, passage)).filter((at) => at >= 0);
    texts.push(entry({
      id: law.law_id, of: 'law', state: law.state, name: [law.citation, law.act].filter(Boolean).join('; '),
      version: 'law', version_name: law.act || law.citation,
      ...(code ? { code_page: true, version_day: law.retrieved ?? '', version_day_is: CODE_DAY } : { version_day: day, version_day_is: dayIs }), url,
    }, text, { whole: countWords(text) <= WHOLE.law, also }));
  }
}

// A section of a state's code that a law leans on: one a passage in the table is quoted from, or one that the
// table names where it says how the law is enforced and what is still open. The section that is the law itself is
// not held a second time, unless a passage is quoted from it.
const leansOn = (law, row) => {
  const who = law.who_can_act ?? {};
  if ([who.sue_text, who.penalty_text].some((files) => cells(files).includes(row.text))) return true;
  return !namesSection(law.citation ?? '', row.section) && [who.agency_can, who.open_point, law.enforcement].some((words) => namesSection(words ?? '', row.section));
};
for (const row of optional('code-sections.csv')) {
  const leaning = lawsTable.laws.filter((law) => law.state === row.state && leansOn(law, row));
  const path = join(lawTexts, row.text);
  if (!existsSync(path) || leaning.length === 0) continue;
  const text = clean(readFileSync(path, 'utf8'), 'code');
  texts.push(entry({
    id: `${row.state.toLowerCase()} ${row.section}`, of: 'section', state: row.state, name: row.section, for_laws: leaning.map((law) => law.law_id),
    version: 'law', version_name: row.section, version_day: row.read_on, version_day_is: 'the day ClinX read the section, which stands here as it was then', url: row.url,
  }, text, { whole: true }));
}

// ---- The bills ----------------------------------------------------------------------------------

/** The texts of bills in Congress, read from govinfo's bulk files by the name in each bill's text link. */
const archives = given.federal ? readdirSync(given.federal).filter((name) => /^BILLS-.*\.zip$/.test(name)).map((name) => join(given.federal, name)) : [];
const unzip = (...args) => execFileSync('unzip', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
const inside = new Map(archives.flatMap((path) => unzip('-Z1', path).split('\n').filter(Boolean).map((name) => [name.replace(/^.*\//, ''), [path, name]])));
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function federalText(bill) {
  const name = String(bill.text_url).match(/(BILLS-\d+[a-z]+\d+[a-z]+)/)?.[1];
  const found = name && inside.get(`${name}.xml`);
  if (!found) return null;
  const xml = unzip('-p', found[0], found[1]);
  // The words of the bill, not the catalogue block at the head of the file.
  return xml.split('</metadata>').at(-1).replace(/<[^>]+>/g, ' ').replace(/&(amp|lt|gt|quot|apos);/g, (_, one) => ENTITIES[one]);
}

const NAMED_340B = /\b340\s?\(?B\)?\b/i;
const byWords = new Map();
for (const bill of billsTable.bills) {
  const path = join(given.texts, `${bill.bill_id}.txt`);
  const raw = bill.jurisdiction === 'US' ? federalText(bill) : existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (raw === null || unreadable(raw)) {
    notHeld.push({ id: bill.bill_id, of: 'bill', state: bill.jurisdiction, why: raw === null ? 'no text was saved' : 'the saved text cannot be read as words' });
    continue;
  }
  const text = clean(raw, bill.jurisdiction);
  const version = versionOf(bill.text_version, bill);
  const [day, dayIs] = dayOfVersion(version, bill.text_version, bill);
  const year = Number((bill.stage === 'Became law' ? bill.stage_date : '').slice(0, 4));
  const law = year ? lawNumbers.get(`${bill.jurisdiction}|${numberKey(bill.bill)}|${year}`) : undefined;
  const whole = bill.role === 'main' || countWords(text) <= WHOLE.bill;
  const facts = {
    ...(law ? { law_id: law } : {}), version, version_name: String(bill.text_version ?? '').replace(/Opens in a new window/i, '').trim(), version_day: day, version_day_is: dayIs, url: bill.text_url,
  };
  // A text that names the program only by its section of federal law keeps the parts that do.
  const bySection = NAMED_340B.test(text) ? [] : [...text.matchAll(/\b256b\b/g)].map((m) => m.index);
  const summaryOnly = onlyInSummary(text, bill.jurisdiction) ? { only_in_summary: true } : {};
  const made = entry({ id: bill.bill_id, of: 'bill', state: bill.jurisdiction, name: bill.bill, ...facts, ...summaryOnly }, text, { whole, also: bySection });
  if (made.parts.length === 0) {
    notHeld.push({ id: bill.bill_id, of: 'bill', state: bill.jurisdiction, why: 'this version of its text does not name 340B' });
    continue;
  }
  // The same words under two numbers of one place, from the first to the last, are held once. Each number keeps its own version, day and link.
  const key = `${bill.jurisdiction}|${flat(text)}`;
  const twin = byWords.get(key);
  if (twin) (twin.same_text_as ??= []).push({ id: bill.bill_id, name: bill.bill, ...facts });
  else {
    byWords.set(key, made);
    texts.push(made);
  }
}

const count = (of) => texts.filter((one) => one.of === of);
const file = {
  about: 'The words of the state 340B laws, of the bills that name 340B or its section of federal law, and of the sections of state codes that those laws lean on, as the legislatures published them. Rules for each place take out the menus, page headers, page numbers and line numbers of the saved pages, and the summary a legislature prints with a bill. Four Wisconsin bills keep that summary, because the page saved holds only the opening of each bill and names 340B nowhere else.',
  license: 'The laws and bills are public texts. ClinX\'s choice and arrangement of them is CC BY 4.0.',
  laws_version: lawsTable.dataset_version ?? '',
  bills_retrieved: billsTable.retrieved ?? '',
  bills_since: billsTable.bills.map((bill) => String(bill.introduced_date ?? '').slice(0, 4)).filter(Boolean).sort()[0] ?? '',
  whole: 'A bill that is about 340B, and any short text, is held whole. Of a long text on other subjects too, only the parts that name 340B or its section of federal law are held, with the sections around them. Of a law, the page that ClinX\'s table links is held. For some that is a section of the state\'s code (code_page), as it stood on the day it was saved: it can hold later changes, and the act can hold more.',
  not_held: notHeld,
  texts,
};
writeFileSync(given.out, `${JSON.stringify(file)}\n`);
const words = texts.reduce((sum, one) => sum + (one.words_held ?? one.words), 0);
console.log(`make-wording: ${count('law').length} laws, ${count('section').length} code sections, ${count('bill').length} bills (${texts.filter((one) => !one.whole).length} of all in parts), ${words} words, ${(readFileSync(given.out).length / 1e6).toFixed(2)} MB; not held: ${notHeld.length}`);
