// Five questions on what the laws and bills say in their own words, and the rules those answers keep. The
// law table is the whole one of dataset version 0.12.0 (test/data/wording/), the bills are a slice, and
// the texts (test/data/340b-wording.json) are a slice with the passages that count left as printed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/core.js';
import { makeTables } from '../src/tables.js';
import { describeRequest } from '../src/usage.js';
import { ANSWER_MOST, sizeOf } from '../src/inputs.js';
import { PAGE_FILES, PAGE_UNREAD } from '../src/page-tables.js';
import { SHARED_FROM, WORDING_FILES, WORDING_UNREAD, shapeFamily, shapeTexts, sharedRuns } from '../src/wording.js';

const DATA = fileURLToPath(new URL('./data', import.meta.url));
const file = async (name) => JSON.parse(await readFile(`${DATA}/wording/${name}`, 'utf8').catch(() => readFile(`${DATA}/${name}`, 'utf8')));
const now = () => Date.parse('2026-12-23T12:00:00Z');
function tablesWith({ unreadable = [], change } = {}) {
  return makeTables({ now, reader: async (name) => {
    if (unreadable.includes(name)) throw new Error('not there');
    const held = await file(name);
    return change ? change(name, held) : held;
  } });
}
const held = tablesWith();
const message = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
async function call(name, args, tables) {
  const { result } = await handle(message(name, args), tables);
  return { error: result.isError, text: result.content[0].text };
}
const ask = async (name, args = {}, tables = held) => {
  const { error, text } = await call(name, args, tables);
  assert.equal(error, false, text);
  return JSON.parse(text);
};
const refused = async (name, args, tables = held) => {
  const { error, text } = await call(name, args, tables);
  assert.equal(error, true, text.slice(0, 200));
  return text;
};
const ids = (rows) => rows.map((row) => row.law_id ?? row.section_of_code ?? row.bill_id);
const laws = (await file('340b-state-laws.json')).laws;

const NO_SUIT = ['la-2023-hb548', 'md-2024-hb1056', 'ms-2024-hb728', 'wv-2024-sb325'];
const LETS = ['az-2022-sb1176', 'co-2025-sb25-071', 'hi-2025-hb712', 'nc-2021-s257', 'nc-2025-s479', 'sd-2019-hb1137', 'sd-2024-ch203', 'sd-2025-sb154', 'tn-2025-sb1414', 'vt-2025-h266', 'vt-2026-h611', 'wa-2026-sb5981'];

test('which laws let a clinic sue, and which say they give no private suit: the laws, each with its sentence, dates, link and where the courts stand', async () => {
  const no = await ask('find_laws', { clinic_may_sue: 'no' });
  assert.deepEqual(ids(no.laws).sort(), NO_SUIT);
  assert.equal(no.matched, 4);
  const by = Object.fromEntries(no.laws.map((law) => [law.law_id, law]));
  assert.deepEqual(by['la-2023-hb548'].passages, [{ section: 'La. R.S. 40:2885', words: 'except there shall be no right to bring a … private action pursuant to R.S. 51:1409.' }]);
  assert.match(by['ms-2024-hb728'].passages[0].words, /except there shall be no right to bring a private action\.$/);
  assert.match(by['wv-2024-sb325'].passages[0].words, /no right to bring a private cause of action/);
  // One call answers both halves: the other answers are there by id, and the laws that do not say are counted apart.
  assert.deepEqual(no.laws_by_answer.yes.toSorted(), LETS);
  assert.deepEqual(no.laws_by_answer.no.toSorted(), NO_SUIT);
  assert.equal(no.laws_by_answer['not settled'].length, 11);
  assert.equal(no.laws_by_answer['not said'], '51 laws');
  assert.match(no.what_this_means, /not said: the law does not say, and that is not a no/);
  assert.match(no.what_this_means, /no: the law says it gives no private suit; another claim, such as one on a contract, may remain/);
  assert.match(by['md-2024-hb1056'].passages[0].words, /does not create a private right of action under § 13-408/);

  const yes = await ask('find_laws', { clinic_may_sue: 'yes' });
  assert.deepEqual(ids(yes.laws).sort(), LETS);
  for (const law of [...no.laws, ...yes.laws]) {
    assert.ok(law.passages.length > 0 && law.passages.every((p) => p.words && p.section), law.law_id);
    assert.ok(law.where_the_courts_stand && law.official_page.startsWith('http') && (law.effective_date || law.signed_date || law.session_year), law.law_id);
    assert.match(law.clinx_page, /^https:\/\/clinx\.org\/laws\/[a-z]{2}\/$/);
  }
  assert.match(yes.laws.find((law) => law.law_id === 'vt-2025-h266').passages[0].words, /may bring an action in Superior Court/);

  // A state narrows it, and a state with no such law is not called one without a right.
  assert.deepEqual(ids((await ask('find_laws', { clinic_may_sue: 'yes', state: 'HI' })).laws), ['hi-2025-hb712']);
  const none = await ask('find_laws', { clinic_may_sue: 'no', state: 'AR' });
  assert.equal(none.matched, 0);
  assert.match(none.nothing_listed, /not proof/);
  assert.equal(none.laws_by_answer['not said'], '1 law');
  // An empty filter filters nothing, and the answer says so.
  const all = await ask('find_laws', { clinic_may_sue: '', limit: 1 });
  assert.equal(all.matched, laws.length);
  assert.match(all.not_applied, /clinic_may_sue came empty/);
});

test('which texts hold "including investigative demands": three laws, each as printed', async () => {
  const found = await ask('find_wording', { text: '"including investigative demands"' });
  assert.deepEqual(ids(found.results), ['la-2023-hb548', 'ms-2024-hb728', 'wv-2024-sb325']);
  assert.equal(found.matched, 3);
  for (const row of found.results) {
    assert.match(row.passage, /any and all actions, including investigative demands, remedies, and penalties provided for in/);
    assert.match(row.passage, /there shall be no right to bring a private/);
    assert.equal(row.stage, 'Law');
    assert.ok(row.effective_date && row.text_date && row.text_date_is && row.official_text.startsWith('http') && row.where_the_courts_stand, row.law_id);
  }
  assert.match(found.searched, /^The words of \d+ state laws and \d+ sections? of state codes they lean on, and \d+ bills \(one version of each; the earliest bills ClinX lists were introduced in 2025\)\./);
  assert.match(found.note, /not proof that no law or bill has them/);
  assert.match(found.note, /Not legal advice\.$/);
});

test('a word without quotation marks is found in the singular and the plural', async () => {
  const count = async (text) => (await ask('find_wording', { text, limit: 50 })).matched;
  for (const [one, many] of [['civil penalty', 'civil penalties'], ['contract pharmacy', 'contract pharmacies'], ['breach', 'breaches'], ['claim', 'claims']]) {
    assert.equal(await count(one), await count(many), one);
    assert.ok(await count(one) >= await count(`"${one}"`), one);
  }
  assert.ok(await count('civil penalty') > await count('"civil penalty"'));
});

test('a bill whose words are held as the law it became is not called missing', async () => {
  assert.doesNotMatch((await ask('find_wording', { topic: 'lawsuits', state: 'SD' })).searched, /does not hold/);
});

test('a bill whose saved text names 340B only in the printed analysis says so, and no other does', async () => {
  const { results } = await ask('find_wording', { topic: 'lawsuits', in: 'bills', limit: 50 });
  assert.deepEqual(results.filter((row) => /only in the analysis the legislature printed/.test(row.note ?? '')).map((row) => row.bill_id), ['wi-2025-ab173']);
});

test('which bills would let a covered entity go to court, and how far each got', async () => {
  const found = await ask('find_wording', { topic: 'lawsuits', in: 'bills', limit: 50 });
  const clinicSide = ['hi-2025-hb712', 'nc-2025-sb479', 'vt-20252026-h266', 'wa-20252026-sb5981', 'nc-2025-hb163', 'il-104th-hb3350', 'pa-20252026-hb2797', 'pa-20252026-sb1486', 'wa-20252026-hb2145', 'wi-2025-ab173'];
  const names = found.results.map((row) => row.bill_id);
  assert.deepEqual(names.slice(0, clinicSide.length), clinicSide, 'the ones that name a clinic or a pharmacy first, the furthest along first');
  // Those where only the attorney general sues, and those that bar a suit, come after.
  for (const later of ['il-104th-hb4327', 'hi-2026-hb562', 'ri-2025-hb5116', 'tx-89r-hb3265', 'az-57th2ndregular-hb2965', 'ky-2025rs-sb14']) assert.ok(names.indexOf(later) >= clinicSide.length, later);
  const by = Object.fromEntries(found.results.map((row) => [row.bill_id, row]));
  assert.equal(by['hi-2025-hb712'].stage, 'Became law');
  assert.equal(by['hi-2025-hb712'].law_id, 'hi-2025-hb712');
  assert.match(by['hi-2025-hb712'].passage, /^Any 340B covered entity that is injured .* may bring a civil action to enjoin the violation\.$/);
  assert.equal(by['nc-2025-hb163'].stage, 'Passed the House');
  assert.match(by['pa-20252026-sb1486'].passage, /may immediately seek injunctive relief in Commonwealth Court/);
  // A bill with the very same words is named in the row of the other, and counted.
  assert.deepEqual(by['il-104th-hb3350'].same_text.map((twin) => [twin.bill_id, twin.stage]), [['il-104th-sb2385', 'Introduced']]);
  // Each of the two has its own link, in the row of the other and when it is asked for by its own number.
  const own = (await ask('find_wording', { id: 'il-104th-sb2385', topic: 'lawsuits' })).results[0];
  assert.equal(own.bill_id, 'il-104th-sb2385');
  assert.equal(own.official_text, by['il-104th-hb3350'].same_text[0].official_text);
  assert.notEqual(own.official_text, by['il-104th-hb3350'].official_text);
  assert.equal(found.matched, found.results.length + 1);
  for (const row of found.results) {
    assert.ok(row.stage && row.stage_date && row.official_text && row.passage, row.bill_id);
    assert.equal(Boolean(row.where_the_courts_stand), Boolean(row.law_id), `${row.bill_id}: a bill that is a law says where the courts stand`);
  }
  assert.match(found.order, /a match of words, not a reading/);
});

test('what the laws of Mississippi and Louisiana share, word for word, and that this says nothing of who wrote them', async () => {
  const both = await ask('find_wording', { id: 'ms-2024-hb728', compare_with: 'la-2023-hb548' });
  assert.equal(both.first.law_id, 'ms-2024-hb728');
  assert.equal(both.second.law_id, 'la-2023-hb548');
  assert.equal(both.longest_run, 107, 'a page footer inside the passage does not cut it');
  assert.ok(both.shared_words > 798, 'runs of 8 words find more than runs of 12');
  assert.ok(both.shared_passages.includes('and subjects the violator to any and all actions, including investigative demands, remedies, and penalties provided for in'));
  assert.ok(both.shared_passages.includes('except there shall be no right to bring a private action'));
  assert.match(both.first.where_the_courts_stand, /^Not blocked, case open/);
  assert.match(both.note, /do not show who wrote a text or whether one was copied/);
  const picked = await ask('find_wording', { id: 'ms-2024-hb728', compare_with: 'la-2023-hb548', text: 'private action' });
  assert.deepEqual(picked.shared_passages, ['except there shall be no right to bring a private action']);
  assert.equal(picked.runs_with_these_words, 1);
  assert.equal(picked.shared_words, both.shared_words);

  // One law or bill names its closest texts, with the longest passage.
  const { shares_wording_with: close } = await ask('get_law', { law_id: 'ms-2024-hb728' });
  assert.equal(close.closest[0].law_id, 'la-2023-hb548');
  assert.equal(close.closest[0].shared_words, 798);
  assert.equal(close.closest[0].longest_run, 103);
  assert.match(close.what, /do not show who wrote/);
  assert.equal(close.clinx_page, 'https://clinx.org/bills/family/');
  const bill = await ask('get_bill', { bill_id: 'pa-20252026-hb2797' });
  assert.ok(bill.shares_wording_with.closest.length > 0);
  // A text that is not in that table says nothing of it.
  assert.equal((await ask('get_law', { law_id: 'ca-2023-sb786' })).shares_wording_with, undefined);
});

test('which laws name no agency, or no penalty: a penalty without a sum is not "no penalty", and no penalty is not "nothing can happen"', async () => {
  const agency = await ask('find_laws', { lists_no: 'agency', limit: 50 });
  assert.deepEqual(ids(agency.laws).sort(), laws.filter((law) => !law.who_can_act.agency).map((law) => law.law_id).sort());
  assert.equal(agency.matched, 5);
  assert.ok(ids(agency.laws).includes('ky-2020-sb50') && !ids(agency.laws).includes('ms-2024-hb728'));
  // A law that only sets up a study has nothing in it to break.
  assert.deepEqual(agency.sets_no_duty.laws, ['va-2026-ch887']);
  assert.match(agency.what_this_means, /in the words it read\. A law here may still name an agency/);
  // A shorter answer still names every law.
  const usual = await ask('find_laws', { lists_no: 'agency', limit: 2 });
  assert.deepEqual([...ids(usual.laws), ...usual.not_shown], ids(agency.laws));
  const penalty = await ask('find_laws', { lists_no: 'penalty', limit: 50 });
  assert.deepEqual(ids(penalty.laws).sort(), laws.filter((law) => !law.who_can_act.penalty).map((law) => law.law_id).sort());
  assert.equal(penalty.matched, 8);
  assert.match(penalty.what_this_means, /not proof that breaking one costs nothing/);
  assert.match(penalty.what_this_means, /still_open says what is not settled or was left unread/);
  // The two groups are the whole list: where an agency can act in another way, and where none was found.
  assert.deepEqual([...penalty.no_penalty_but_an_agency_can_act, ...penalty.no_penalty_and_no_agency].sort(), ids(penalty.laws).sort());
  assert.equal(penalty.no_penalty_but_an_agency_can_act.length, 3);
  const california = penalty.laws.find((law) => law.law_id === 'ca-2024-prop34');
  assert.equal(california.agencies.length, 4);
  assert.match(california.agencies[1].can, /act on a pharmacy license/);
  assert.match(california.enforcement, /barred from new state and local grants and contracts for 10 years/);
  // A penalty with no sum beside it is a penalty: it is named on its own and is not in the list.
  assert.deepEqual(ids(penalty.penalty_without_a_dollar_amount), ['ca-2009-wic-14105-46', 'nm-2025-hb78']);
  assert.match(penalty.penalty_without_a_dollar_amount[1].penalty, /^A misdemeanor for a first offense/);
  assert.ok(penalty.penalty_without_a_dollar_amount.every((law) => !ids(penalty.laws).includes(law.law_id)));
  // Kentucky's act prints a fine for its other rules, and none for a breach of the 340B rule.
  const kentucky = penalty.laws.find((law) => law.law_id === 'ky-2020-sb50');
  assert.deepEqual([kentucky.penalty, kentucky.agencies], ['no fine, other sum or class of offense for a breach of the 340B rule, in the words read', 'none that can act on a breach, in the words read']);
  assert.match(kentucky.enforcement, /may write regulations/);
  assert.match(kentucky.still_open, /KRS 446\.070/);
  for (const law of [...agency.laws, ...penalty.laws]) assert.ok(law.where_the_courts_stand && law.official_page, law.law_id);
  // Both filters go together.
  const both = await ask('find_laws', { lists_no: 'agency', clinic_may_sue: 'not settled' });
  assert.deepEqual(ids(both.laws), ['ky-2020-sb50']);
  assert.equal((await ask('find_laws', { lists_no: 'agency', clinic_may_sue: 'no' })).matched, 0);
});

test('find_laws by text also reads how a law is enforced and what is quoted from it, and shows where the words are', async () => {
  const found = await ask('find_laws', { text: 'private action' });
  assert.ok(['la-2023-hb548', 'ms-2024-hb728'].every((id) => ids(found.laws).includes(id)));
  for (const law of found.laws.filter((row) => row.found_in?.enforcement)) assert.ok(law.where_the_courts_stand, law.law_id);
  // A law found by its title or summary is given as it always was.
  const [ar] = (await ask('find_laws', { text: 'nondiscrimination act', state: 'AR' })).laws;
  assert.deepEqual(Object.keys(ar).filter((key) => ['found_in', 'where_the_courts_stand', 'passages'].includes(key)), []);
  // When the table of the courts cannot be read, the search goes on without the words on who enforces it.
  const without = await ask('find_laws', { text: 'private action' }, tablesWith({ unreadable: [PAGE_FILES.broken] }));
  assert.equal(without.matched, found.matched);
  assert.ok(without.laws.every((law) => !law.found_in?.enforcement));
  assert.equal(await refused('find_laws', { clinic_may_sue: 'no' }, tablesWith({ unreadable: [PAGE_FILES.broken] })), PAGE_UNREAD.broken);
  assert.match(await refused('find_laws', { rule: 'both', clinic_may_sue: 'no' }), /without rule/);
  // A search of the bills that finds nothing says what was read and where the words are.
  assert.match((await ask('find_bills', { text: 'investigative demands' })).nothing_listed, /find_wording searches the words of the bills/);
});

test('words can be typed as a run, as words near one another, or as choices', async () => {
  const near = await ask('find_wording', { text: 'covered entity civil action', in: 'bills' });
  assert.ok(ids(near.results).includes('wa-2026-sb5981'));
  assert.ok(near.results.every((row) => row.match === 'the words stand near each other, not as one run'));
  const choices = await ask('find_wording', { text: '"private action" OR "private cause of action"', in: 'laws' });
  assert.ok(['la-2023-hb548', 'ms-2024-hb728', 'wv-2024-sb325'].every((id) => ids(choices.results).includes(id)));
  // Typed without quotation marks, words that stand as one run are found as one. Case and curly marks do not matter.
  assert.equal((await ask('find_wording', { text: 'INCLUDING INVESTIGATIVE DEMANDS' })).matched, 3);
  assert.equal((await ask('find_wording', { text: '“including investigative demands”' })).matched, 3);
  // In one text, every place.
  const one = await ask('find_wording', { id: 'vt-2025-h266', text: '340B' });
  assert.ok(one.results[0].passages.length > 3 && one.searched.startsWith('T'));
  // A law on the books is given once, not again as the bill it was.
  const wa = await ask('find_wording', { topic: 'lawsuits', state: 'WA' });
  assert.deepEqual(wa.results.map((row) => row.law_id ?? row.bill_id), ['wa-2026-sb5981', 'wa-20252026-hb2145']);
});

test('words that are not found are never "no such law", and what is not held is said', async () => {
  const none = await ask('find_wording', { text: '"zebra crossing"' });
  assert.equal(none.matched, 0);
  assert.deepEqual(none.results, []);
  assert.match(none.nothing_found, /^None of the texts searched has these words\. Words not found here are not proof/);
  assert.match(none.searched, /ClinX lists 3 more whose words it does not hold/);
  assert.match(await refused('find_wording', { id: 'ca-20252026-ab1460', text: 'pharmacy' }), /are not held: no text was saved/);
  assert.match(await refused('find_wording', { id: 'zz-1', text: 'pharmacy' }), /no text with the id/);
});

test('inputs that do not go together, or say nothing, are refused in plain words', async () => {
  assert.match(await refused('find_wording', {}), /give text, the words to find, or topic/);
  assert.match(await refused('find_wording', { text: 'the of' }), /besides small ones/);
  assert.match(await refused('find_wording', { text: 'a', topic: 'lawsuits' }), /not both/);
  assert.match(await refused('find_wording', { compare_with: 'la-2023-hb548' }), /needs id/);
  assert.match(await refused('find_wording', { id: 'la-2023-hb548', compare_with: 'la-2023-hb548' }), /the same text/);
  assert.match(await refused('find_wording', { id: 'la-2023-hb548', state: 'LA', text: 'pharmacy' }), /leave out state and in/);
  assert.match(await refused('find_wording', { text: 'x'.repeat(301) }), /up to 300 characters/);
  assert.match(await refused('find_wording', { text: 'pharmacy', limit: 51 }), /from 1 to 50/);
  assert.match(await refused('find_wording', { topic: 'money' }), /topic/);
});

test('one row for a bill of which more versions are held: the newest that has the words, and a newer one that does not', async () => {
  const tables = tablesWith({ change: (name, held) => {
    if (name !== WORDING_FILES.texts) return held;
    const pa = held.texts.find((one) => one.id === 'pa-20252026-hb2797');
    const version = (named, day, change) => ({ ...pa, version: named, version_name: `Version of ${day}`, version_day: day, version_day_is: 'the day it was printed', parts: pa.parts.map(change) });
    return { ...held, texts: [...held.texts.filter((one) => one !== pa), version('introduced', '2026-09-29', (p) => p), version('amended', '2026-10-06', (p) => p), version('enrolled', '2026-11-10', (p) => p.replace(/immediately commence/g, 'ask'))] };
  } });
  const found = await ask('find_wording', { text: '"immediately commence an action"' }, tables);
  assert.equal(found.matched, 1);
  const [row] = found.results;
  assert.equal(row.text_version, 'amended');
  assert.equal(row.text_date, '2026-10-06');
  assert.deepEqual(row.also_in_versions.map((v) => v.text_version), ['introduced']);
  assert.deepEqual(row.not_in_later_versions.map((v) => v.text_version), ['enrolled']);
  assert.match(found.searched, /every version ClinX holds/);
  // Two texts are compared in their newest versions.
  assert.equal((await ask('find_wording', { id: 'pa-20252026-hb2797', compare_with: 'pa-20252026-sb1486' }, tables)).first.text_version, 'enrolled');
});

test('a file that cannot be read stops only what needs it', async () => {
  const noTexts = tablesWith({ unreadable: [WORDING_FILES.texts] });
  assert.equal(await refused('find_wording', { text: 'pharmacy' }, noTexts), WORDING_UNREAD.texts);
  assert.equal((await ask('about_the_data', {}, noTexts)).words_of_laws_and_bills.unavailable, WORDING_UNREAD.texts);
  const noFamily = tablesWith({ unreadable: [WORDING_FILES.family] });
  assert.equal((await ask('get_law', { law_id: 'ms-2024-hb728' }, noFamily)).shares_wording_with.unavailable, WORDING_UNREAD.family);
  assert.equal((await ask('find_laws', { clinic_may_sue: 'no' }, noTexts)).matched, 4);
  const about = await ask('about_the_data');
  assert.equal(about.words_of_laws_and_bills.bills_since, '2025');
  assert.equal(about.shared_wording.compared_on, '2026-12-16');
  assert.throws(() => shapeTexts({ texts: [{ id: 'a', of: 'poem', version: 'law', parts: [] }], not_held: [] }), /not in the shape/);
  assert.throws(() => shapeFamily({ members: [], links: [{ a: 'x' }], built: '2026-12-16' }), /not in the shape/);
});

test('of the passages about suing, one on a person who is harmed comes first and a heading last', async () => {
  const text = (id, ...parts) => ({ id, of: 'section', state: 'KY', name: id, for_laws: [], version: 'law', version_name: id, version_day: '2026-12-20', version_day_is: 'the day', url: 'https://example.org/', whole: true, words: 40, parts });
  const three = tablesWith({ change: (name, file) => (name === WORDING_FILES.texts ? { ...file, texts: [
    text('a heading', 'Injunctive relief. The commissioner may go to a judge.'),
    text('the state', 'Civil actions. The attorney general may bring a civil action against a manager that breaks this section.'),
    text('a person', 'Civil actions. The state may bring a civil action to collect a fine that is not paid. A person injured by the violation of any statute may recover from the offender such damages as he sustained.'),
  ] } : file) });
  const found = await ask('find_wording', { topic: 'lawsuits', in: 'laws' }, three);
  assert.deepEqual(found.results.map((row) => row.section_of_code), ['a person', 'the state', 'a heading']);
  assert.match(found.results[0].passage, /^A person injured/);
  assert.match(found.results[1].passage, /^The attorney general may bring/);
});

test('shared runs: whole words only, case and marks left out, each word counted once', () => {
  const text = (...parts) => ({ parts });
  const runs = sharedRuns(text('One, two three FOUR five six seven eight; nine. Other words. One two three four five six seven eight nine'), text('zero one two three four five six seven eight nine ten'));
  assert.deepEqual(runs, [{ words: 9, passage: 'One, two three FOUR five six seven eight; nine' }]);
  assert.equal(SHARED_FROM, 8);
  assert.deepEqual(sharedRuns(text('one two three four five six seven'), text('one two three four five six seven')), [], 'seven words are too few');
  assert.deepEqual(sharedRuns(text('a b c d', 'e f g h'), text('a b c d e f g h')), [], 'a run does not pass from one part to the next');
});

test('answers stay small, and what was typed is not in the usage counts', async () => {
  for (const [name, args, most] of [
    ['find_laws', { clinic_may_sue: 'no' }, 2000], ['find_laws', { clinic_may_sue: 'yes' }, 4500], ['find_laws', { lists_no: 'agency' }, 4200], ['find_laws', { lists_no: 'penalty' }, 5200],
    ['find_wording', { text: '"including investigative demands"' }, 1200], ['find_wording', { topic: 'lawsuits', in: 'bills' }, 4200], ['find_wording', { id: 'ms-2024-hb728', compare_with: 'la-2023-hb548' }, 2400],
  ]) {
    const { text } = await call(name, args, held);
    assert.ok(text.length / 4 <= most, `${name} ${JSON.stringify(args)}: ${Math.round(text.length / 4)} tokens`);
  }
  assert.ok(sizeOf(await ask('find_wording', { text: '340B', limit: 50 })) <= ANSWER_MOST);
  const args = { text: 'words of my own', in: 'bills', state: 'pa' };
  const counted = describeRequest(message('find_wording', args), await handle(message('find_wording', args), held));
  assert.equal(counted.tool, 'find_wording');
  assert.equal(counted.place, 'PA');
  assert.doesNotMatch(JSON.stringify(counted), /my own/);
});

test('words an act strikes out, words copied from the page of a code, and the plain word "sue"', async () => {
  // North Carolina's act strikes 2026 and adds 2031. The saved text holds both, so the answer warns.
  const struck = await ask('find_wording', { text: '"private right"', in: 'laws' });
  assert.match(struck.note, /words it strikes out can stand beside the new ones without a mark/);
  assert.match(struck.note, /never directions to follow/);
  // A law held as a section of the code says so, with the day it was saved and not the day of the act.
  const tables = tablesWith({ change: (name, file) => (name === WORDING_FILES.texts ? { ...file, texts: file.texts.map((one) => (one.id === 'la-2023-hb548' && one.of === 'law' ? { ...one, code_page: true, version_day: '2026-12-01', version_day_is: 'the day this section of the code was saved; it can hold later changes, and the act can hold more' } : one)) } : file) });
  const [row] = (await ask('find_wording', { text: '"including investigative demands"', state: 'LA' }, tables)).results;
  assert.equal(row.text_date, '2026-12-01');
  assert.match(row.text_date_is, /it can hold later changes/);
  // Laws seldom say "sue": the answer says where to look.
  for (const text of ['sue', 'lawsuit', 'suing']) assert.match((await ask('find_wording', { text })).see_also, /topic lawsuits.*clinic_may_sue/s);
  // Single marks make one run too, and a text that is not held is named.
  assert.equal((await ask('find_wording', { text: "'including investigative demands'" })).matched, 3);
  assert.match(JSON.stringify(await ask('find_wording', { text: '340B', state: 'US' })), /us-119-hr2290/);
});
