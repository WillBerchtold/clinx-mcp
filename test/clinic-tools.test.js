// The four tools that give a finished answer, and the short door they are listed at (/mcp/clinic).
// What matters most is held here for every answer: it is short, it says its year, and it holds
// nothing the pages leave out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CLINIC_INSTRUCTIONS, CLINIC_SERVER, CODE, DOORS, INSTRUCTIONS, SERVER, doorAt, handle } from '../src/core.js';
import { MOST_DRUGS_HERE, MOST_FOR_A_ZIP, PICTURES_UNREAD, lawsCalled } from '../src/clinic-tools.js';
import { fromFolder, localTables } from '../src/disk.js';
import { HC_FILES } from '../src/health-centers.js';
import { respond } from '../src/http.js';
import { PAGE_FILES, PAGE_UNREAD } from '../src/page-tables.js';
import { answer as workOut, read as readBoxes } from '../src/rebate-cash-engine.js';
import { boxesFrom } from '../src/rebate-cash-link.js';
import { reportOf } from '../src/rebate-cash-words.js';
import { payNote } from '../src/sliding-fee-words.js';
import { FILES, makeTables } from '../src/tables.js';
import { describeRequest } from '../src/usage.js';
import worker from '../src/worker.js';

const DATA = fileURLToPath(new URL('./data', import.meta.url));
const now = () => Date.parse('2026-12-23T12:00:00Z');
const tables = localTables({ folder: DATA, now });

/** Tables read from test/data, with files that cannot be read and files changed on the way. */
function tablesWith({ unreadable = [], change = {}, at = now } = {}) {
  const read = fromFolder(DATA);
  return makeTables({
    now: at,
    reader: async (name) => {
      if (unreadable.includes(name)) throw new Error('404');
      const file = await read(name);
      return change[name] ? change[name](file) : file;
    },
  });
}
const message = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
const run = async (name, args, held = tables, door = 'clinic') => (await handle(message(name, args), held, door)).result;
const out = async (...asked) => {
  const result = await run(...asked);
  assert.equal(result.isError, false, result.content[0].text);
  return JSON.parse(result.content[0].text);
};
const refused = async (...asked) => {
  const result = await run(...asked);
  assert.equal(result.isError, true, `${asked[0]} ${JSON.stringify(asked[1])}`);
  return result.content[0].text;
};
/** About how many tokens an assistant reads: four characters to one. */
const tokens = (value) => JSON.stringify(value).length / 4;
const wordsIn = (text) => text.split(/\s+/).length;

const TWO_DRUGS = { drugs: 'Drug A | 100 | 100 | 500; Drug B | 50 | 200 | 1200.50', days_to_send_claim: 20 };
const USUAL = [
  ['rebate_cash', TWO_DRUGS],
  ['rebate_cash', { cost_now: 20000, cost_full_price: 110000, days_to_send_claim: 20, days_to_be_paid: 10, days_to_pay_wholesaler: 15, percent_refused: 2, percent_late: 10, days_late: 30 }],
  ['poverty_level', { people: 4, income: 1150, paid: 'every two weeks', place: 'states' }],
  ['poverty_level', { people: 3, incomes: '1150 every two weeks; 300 monthly', place: 'alaska' }],
  ['health_center_picture', { health_center: '010580' }],
  ['health_center_picture', { health_center: '09E01183' }],
  ['health_center_picture', { health_center: 'Ironbound' }],
  ['health_center_picture', { zip: '06106' }],
  ['when_a_law_is_broken', { state: 'ND' }],
  ['when_a_law_is_broken', { state: 'ND', law: 'HB 1473' }],
  ['when_a_law_is_broken', { state: 'WV' }],
  ['when_a_law_is_broken', { state: 'WV', law: 'SB 325' }],
  ['when_a_law_is_broken', { state: 'AL' }],
  ['when_a_law_is_broken', { state: 'WY' }],
];

test('every answer has the same few parts, is short, and links to the page behind it', async () => {
  for (const [name, args] of USUAL) {
    const result = await run(name, args);
    const said = `${name} ${JSON.stringify(args)}`;
    assert.equal(result.isError, false, said);
    assert.ok(tokens(result) <= 450, `${said}: ${tokens(result)} tokens`);
    const given = JSON.parse(result.content[0].text);
    assert.deepEqual(Object.keys(given).filter((key) => key !== 'note'), ['answer', 'figures', 'page', 'source'], said);
    assert.ok(wordsIn(given.answer) <= 155, `${said}: ${wordsIn(given.answer)} words`);
    assert.match(given.page, /^https:\/\/clinx\.org\/[a-z0-9/-]+(#\S+)?$/, said);
    for (const value of Object.values(given.figures)) assert.ok(['string', 'number', 'boolean'].includes(typeof value), said);
    assert.doesNotMatch(result.content[0].text, /—|undefined|null|NaN|\bno-|  /, said);
    if (given.note) assert.equal((given.note.match(/[.](\s|$)/g) ?? []).length <= 2 && !given.note.includes('\n'), true, said);
  }
});

test('an input that cannot be used gets one plain sentence that says what to send', async () => {
  const wrong = [
    ['rebate_cash', { days_to_send_claim: 20 }, /^Send cost_now and cost_full_price: the totals for a month .* Or send drugs \(name \| packages a month/],
    ['rebate_cash', { drugs: 'Drug A 100', days_to_send_claim: 20 }, /^Send drugs as name \| packages/],
    ['rebate_cash', { ...TWO_DRUGS, cost_now: 5 }, /^Send cost_now and cost_full_price, or drugs, but not both\.$/],
    ['rebate_cash', { drugs: TWO_DRUGS.drugs }, /^Send days_to_send_claim as well/],
    ['rebate_cash', { cost_now: 20000, days_to_send_claim: 20 }, /^Send cost_full_price as well/],
    ['rebate_cash', { ...TWO_DRUGS, days_to_send_claim: -3 }, /^Check days_to_send_claim: /],
    ['rebate_cash', { ...TWO_DRUGS, days_to_send_claim: { days: 3 } }, /^days_to_send_claim must be a number\.$/],
    ['rebate_cash', { drugs: Array(MOST_DRUGS_HERE + 1).fill('A | 1 | 1 | 2').join(';'), days_to_send_claim: 1 }, /^Send cost_now and cost_full_price, the two monthly totals, or 10 drugs or fewer\./],
    ['poverty_level', {}, /^Send people: how many people are in the family\.$/],
    ['poverty_level', { people: 4 }, /^Send income: /],
    ['poverty_level', { people: 4, income: 1150 }, /^Send paid: how often it is paid: weekly, every two weeks, twice a month, monthly, yearly\.$/],
    ['poverty_level', { people: 4, income: 1150, paid: 'sometimes' }, /^Say how often it is paid as one of: weekly/],
    ['poverty_level', { people: 4, income: 15, paid: 'hourly' }, /^Say how often it is paid as one of: .* For an hourly rate, send the rate times the hours in the pay period\.$/],
    ['poverty_level', { people: 4, incomes: '15 an hour' }, /For an hourly rate, send the rate times the hours in the pay period\.$/],
    ['poverty_level', { people: 4, income: 300, paid: 'monthly', incomes: '1150 every two weeks' }, /^Send income and paid, or incomes, but not both\.$/],
    ['poverty_level', { people: 0, income: 1150, paid: 'weekly' }, /^Check people: /],
    ['poverty_level', { people: 2, income: 100, paid: 'weekly', place: 'PR' }, /not defined for Puerto Rico/],
    ['health_center_picture', {}, /^Send health_center /],
    ['health_center_picture', { zip: 'abc' }, /^Send zip as five digits/],
    ['health_center_picture', { health_center: 'no such clinic anywhere' }, /^No health center here matches/],
    ['when_a_law_is_broken', {}, /^Send state: two letters, such as ND\.$/],
    ['when_a_law_is_broken', { state: 'PR' }, /50 states and the District of Columbia/],
    ['when_a_law_is_broken', { state: 'ND', law: 'HB 1' }, /^North Dakota has no law .*It has: /],
  ];
  for (const [name, args, expected] of wrong) {
    const text = await refused(name, args);
    assert.match(text, expected, `${name} ${JSON.stringify(args)}`);
    assert.ok(text.length < 260, text);
  }
});

test('rebate_cash asks for the two monthly totals before the price of each drug', () => {
  const { description, inputSchema } = DOORS.clinic.tools.find((tool) => tool.name === 'rebate_cash');
  assert.match(description, /Send cost_now and cost_full_price: two monthly totals are enough, and keep each drug’s 340B price inside the clinic\./);
  assert.doesNotMatch(description, /send the drugs/i);
  assert.deepEqual(Object.keys(inputSchema.properties).slice(0, 3), ['cost_now', 'cost_full_price', 'drugs']);
  assert.match(inputSchema.properties.drugs.description, /^Only in place of the two totals\./);
});

test('rebate_cash: two drugs, the box the page fills in, and a link that opens the same numbers', async () => {
  const given = await out('rebate_cash', TWO_DRUGS);
  assert.deepEqual(given.figures, { cash_on_hand: 90025, reached_on_day: 30, one_more_week: 21006, month_now: 20000, month_full_price: 110025, days_to_send_claim: 20, days_to_be_paid: 10 });
  assert.match(given.answer, /^Cash to have on hand while you wait: \$90,025\./);
  assert.match(given.answer, /Days to be paid were not given, so this uses 10, the federal pilot’s limit for a complete claim\./);
  assert.match(given.answer, /Not given and counted as 0: days to pay the wholesaler, refused claims and late claims\./);
  assert.match(given.note, /Keep it inside your clinic/);
  const opened = boxesFrom(new URL(given.page).hash);
  assert.ok(opened, given.page);
  assert.equal(opened.drugs.length, 2);
  assert.equal(opened.pay, '10');
});

test('rebate_cash: the same drugs typed other ways, and names cut to plain characters', async () => {
  const first = await out('rebate_cash', TWO_DRUGS);
  const ways = [
    'Drug A, 100, $100, $500; Drug B, 50, 200, $1,200.50',
    'Drug A | 100 | $100.00 | 500\nDrug B | 50 | 200 | 1,200.50',
    [{ name: 'Drug A', packages: 100, price_now: 100, full_price: 500 }, { name: 'Drug B', packages: 50, price_now: 200, full_price: 1200.5 }],
    JSON.stringify([['Drug A', 100, 100, 500], ['Drug B', 50, 200, 1200.5]]),
  ];
  for (const drugs of ways) assert.deepEqual((await out('rebate_cash', { ...TWO_DRUGS, drugs })).figures, first.figures, JSON.stringify(drugs));
  assert.deepEqual((await out('rebate_cash', { drugs: TWO_DRUGS.drugs, days_to_send_claim: '20' })).figures, first.figures);
  const odd = await out('rebate_cash', { drugs: '<b>Drug&A=1#x</b> | 1 | 1 | 2', days_to_send_claim: 1 });
  assert.doesNotMatch(new URL(odd.page).hash, /[<>]|%3C|%3E|%23|%26/i);
});

test('rebate_cash: a pharmacy that dispenses first, and claims refused or late', async () => {
  const later = await out('rebate_cash', { cost_now: '$20,000', cost_full_price: '110,000', pharmacy_dispenses_first: true, days_to_send_claim: 5, days_to_restock: 14, percent_refused: 2 });
  assert.match(later.answer, /Refused claims cost \$1,800 a month that does not come back\./);
  assert.match(later.page, /first=dispense/);
  assert.equal(later.note, undefined);
  assert.match(await refused('rebate_cash', { cost_now: 1, cost_full_price: 2, days_to_send_claim: 5, days_to_restock: 4 }), /pharmacy_dispenses_first/);
  assert.match(await refused('rebate_cash', { cost_now: 1, cost_full_price: 2, days_to_send_claim: 5, days_late: 4 }), /percent_late/);
  assert.match(await refused('rebate_cash', { cost_now: 1, cost_full_price: 2, days_to_send_claim: 5, percent_late: 4, days_late: 0 }), /^Send days_late as well/);
});

test('rebate_cash says what uneven buying does whenever the page does, and never when it does not', async () => {
  const totals = { cost_now: 20000, cost_full_price: 110000, days_to_send_claim: 5, days_to_be_paid: 10 };
  // The wholesaler is paid on the day the rebates arrive: $0 to have on hand, but only when the buying is spread evenly.
  const even = await out('rebate_cash', { ...totals, days_to_pay_wholesaler: 15 });
  assert.match(even.answer, /^Cash to have on hand while you wait: \$0\. .* If you order or pay once a month, up to \$90,000 more can be out at once\. If once a week, up to \$21,000 more\./);
  let shown = 0, not = 0;
  for (const costs of [totals, { ...totals, ...TWO_DRUGS, cost_now: 0, cost_full_price: 0 }, { ...totals, cost_full_price: 20000 }, { ...totals, cost_now: 0, cost_full_price: 0.5 }])
    for (const more of [{}, { days_to_pay_wholesaler: 15 }, { days_to_pay_wholesaler: 60 }, { percent_refused: 2 }, { percent_refused: 100 }, { percent_late: 10, days_late: 30 }, { pharmacy_dispenses_first: true, days_to_restock: 14 }]) {
      const { answer, page } = await out('rebate_cash', { ...costs, ...more });
      const { plan } = readBoxes(boxesFrom(new URL(page).hash));
      const { uneven } = reportOf(plan, workOut(plan));
      if (uneven) { shown += 1; assert.ok(answer.includes(uneven), JSON.stringify({ ...costs, ...more })); }
      else { not += 1; assert.doesNotMatch(answer, /evenly|at once/, JSON.stringify({ ...costs, ...more })); }
      assert.doesNotMatch(answer, /The wholesaler’s bill for a month/);
    }
  assert.ok(shown > 10 && not > 5, `${shown} ${not}`);
});

test('0 is read as not given where an input only goes with another one', async () => {
  const totals = { cost_now: 20000, cost_full_price: 110000, days_to_send_claim: 5 };
  const plainly = await out('rebate_cash', totals);
  for (const zeros of [{ days_to_restock: 0 }, { days_late: 0 }, { days_to_restock: '0', days_late: '0' }]) assert.deepEqual(await out('rebate_cash', { ...totals, ...zeros }), plainly, JSON.stringify(zeros));
  assert.deepEqual((await out('rebate_cash', { ...totals, percent_late: 0, days_late: 0 })).figures, plainly.figures);
  assert.deepEqual(await out('rebate_cash', { ...TWO_DRUGS, cost_now: 0, cost_full_price: 0 }), await out('rebate_cash', TWO_DRUGS));
  assert.match(await refused('rebate_cash', { cost_now: 0, cost_full_price: 0, days_to_send_claim: 5 }), /^Send cost_now and cost_full_price/);
  const several = { people: 3, incomes: '1150 every two weeks; 300 monthly' };
  for (const zeros of [{ income: 0 }, { income: 0, paid: 'weekly' }, { income: '0' }]) assert.deepEqual(await out('poverty_level', { ...several, ...zeros }), await out('poverty_level', several), JSON.stringify(zeros));
  assert.equal((await out('poverty_level', { people: 3, income: 0, paid: 'monthly' })).figures.yearly_income, 0);
});

test('poverty_level: the year, the guideline, the percent and the three lines, and no word on what a clinic charges', async () => {
  const four = await out('poverty_level', USUAL[2][1]);
  assert.equal(four.answer, '$29,900 a year for a family of 4. The sum: 26 × $1,150 = $29,900 a year. Paid on two set dates a month, such as the 1st and the 15th? Then it is twice a month: 24 × $1,150 = $27,600. The 2026 federal poverty guideline for the 48 states and DC is $33,000, so that is 90.6% of the guideline. It is at or under 100, 138 and 200 percent.');
  assert.deepEqual(four.figures, { yearly_income: 29900, percent_of_guideline: '90.6%', guideline: 33000, guideline_year: 2026, at_or_under_100: true, at_or_under_138: true, at_or_under_200: true });
  assert.match(four.source, /91 FR 1797/);
  // A cent over a line is over it, and the percent says so.
  const over = await out('poverty_level', { people: 1, income: 15960.01, paid: 'yearly' });
  assert.equal(over.figures.at_or_under_100, false);
  assert.equal(over.figures.percent_of_guideline, 'just over 100%');
  assert.equal((await out('poverty_level', { people: 1, income: 15960, paid: 'yearly' })).figures.at_or_under_100, true);
  assert.equal((await out('poverty_level', { people: 1, income: 0, paid: 'monthly' })).figures.yearly_income, 0);
  for (const place of ['alaska', 'AK', 'Alaska']) assert.equal((await out('poverty_level', { people: 1, income: 100, paid: 'weekly', place })).figures.guideline, 19950);
  for (const paid of ['biweekly', 'every 2 weeks', 'Every other week']) assert.equal((await out('poverty_level', { people: 4, income: 1150, paid })).figures.yearly_income, 29900);
  for (const text of [four.answer, over.answer]) assert.doesNotMatch(text, /discount|charge|sliding|eligible|qualif/i);
  assert.match(DOORS.clinic.tools.find((t) => t.name === 'poverty_level').description, /no names, dates of birth or other details/);
});

test('poverty_level asks what the page asks under a pay: an hourly rate, two set dates a month, a whole year', async () => {
  for (const paid of ['weekly', 'every two weeks', 'twice a month']) {
    assert.match((await out('poverty_level', { people: 4, income: 15, paid })).answer, / Is \$15 an hourly rate\? Send the rate times the hours in the pay period\. /, paid);
    assert.doesNotMatch((await out('poverty_level', { people: 4, income: 1150, paid })).answer, /hourly/, paid);
  }
  assert.match((await out('poverty_level', { people: 4, incomes: '1150 every two weeks; 15 weekly' })).answer, / Is \$15 an hourly rate\? /);
  assert.ok((await out('poverty_level', { people: 4, income: 1150, paid: 'weekly' })).answer.length < 260);
  for (const [income, paid, often] of [[1150, 'every two weeks', 'two-weeks'], [1150, 'twice a month', 'twice-month'], [29900, 'yearly', 'year']]) {
    assert.ok((await out('poverty_level', { people: 4, income, paid })).answer.includes(payNote(BigInt(income) * 100n, often)), paid);
  }
});

test('a state is read by its name or its two letters in every tool that takes one', async () => {
  const pay = { people: 2, income: 1500, paid: 'monthly' };
  for (const place of ['Rhode Island', 'rhode island', 'RI', 'R.I.', 'New York', 'Washington, D.C.', 'District of Columbia']) assert.equal((await out('poverty_level', { ...pay, place })).figures.guideline, 21640, place);
  assert.equal((await out('poverty_level', { ...pay, place: 'Hawaii' })).figures.guideline, 24890);
  for (const place of ['Puerto Rico', 'Guam', 'U.S. Virgin Islands', 'MP']) assert.match(await refused('poverty_level', { ...pay, place }), /^The poverty guidelines are not defined for /, place);
  for (const place of ['Ontario', 'Rhode']) assert.match(await refused('poverty_level', { ...pay, place }), /^Send place as /, place);
  for (const state of ['Rhode Island', 'rhode island', 'ri', 'R.I.']) assert.equal((await out('health_center_picture', { health_center: 'Thundermist', state })).figures.grant_number, 'H80CS00454', state);
  assert.match(await refused('health_center_picture', { health_center: 'Thundermist', state: 'Rhode' }), /^Send state as two letters, such as RI\.$/);
  const file = JSON.parse(await readFile(`${DATA}/${PAGE_FILES.broken}`, 'utf8'));
  for (const { state, name } of file.states) assert.deepEqual(await out('when_a_law_is_broken', { state: name }), await out('when_a_law_is_broken', { state }), name);
});

test('poverty_level: when a new year has begun and its guideline is not held, the answer says which year it used', async () => {
  const late = await out('poverty_level', USUAL[2][1], tablesWith({ at: () => Date.parse('2027-03-01T12:00:00Z') }));
  assert.equal(late.figures.guideline_year, 2026);
  assert.match(late.note, /2027/);
});

test('health_center_picture: the page\'s own sentences, three printed counts, and no total or share as a number', async () => {
  const one = await out('health_center_picture', { health_center: '010580' });
  assert.match(one.answer, /^The Providence Community Health Centers \(Providence, RI\): about three of every four patients live in six ZIP codes: 02909, 02907/);
  assert.match(one.answer, /13 other health centers reported patients from at least one of them in 2025\./);
  assert.equal(one.page, 'https://clinx.org/health-centers/picture/010580/');
  assert.deepEqual(Object.keys(one.figures), ['grant_number', 'year', 'zip_codes', 'patients_02909', 'patients_02907', 'patients_02908', 'other_health_centers']);
  assert.doesNotMatch(JSON.stringify(one), /patients_in|total|\d%|percent/i);
  assert.match(one.note, /printed count/);
  for (const health_center of ['H80CS00057', 'h80cs00057', 'the providence community health centers', 'Providence']) {
    const given = await out('health_center_picture', { health_center, state: 'RI' });
    assert.equal(given.figures.grant_number ?? Object.keys(given.figures)[0], 'H80CS00057', health_center);
  }
});

test('health_center_picture: several matches are a short list, a ZIP code finds who reported from it, and a missing report is said', async () => {
  const list = await out('health_center_picture', { state: 'CT', health_center: 'health' });
  assert.match(list.answer, /^\d+ health centers fit\. The first 6: .* Which one\?$/);
  assert.equal(Object.keys(list.figures).length, 6);
  const near = await out('health_center_picture', { zip: '2909' });
  assert.match(near.answer, /^7 health centers reported patients from 02909 in 2025: The Providence Community Health Centers \(Providence, RI\); .*\)\.$/);
  assert.equal(near.answer.split('; ').length, 7);
  assert.equal(near.page, 'https://clinx.org/health-centers/zip-codes/#02909');
  const none = await out('health_center_picture', { health_center: 'Ironbound' });
  assert.match(none.answer, /ClinX holds no 2025 report for it; the last one is for 2021\./);
  assert.match(none.page, /\/health-centers\/records\/02e01399\/$/);
  assert.match((await out('health_center_picture', { health_center: '090730' })).answer, /Census Bureau draws no ZIP area/);
});

test('health_center_picture: a ZIP code names every health center, or the first of them and the page that lists them all', async () => {
  const held = (count) => tablesWith({ change: { [HC_FILES.pictures]: (file) => ({ ...file, zip_codes: { '00501': Array.from({ length: count }, (_, i) => i).join(' ') } }) } });
  const all = await out('health_center_picture', { zip: '00501' }, held(MOST_FOR_A_ZIP));
  assert.equal(all.answer.split('; ').length, MOST_FOR_A_ZIP);
  const some = await out('health_center_picture', { zip: '00501' }, held(MOST_FOR_A_ZIP + 1));
  assert.match(some.answer, new RegExp(`^${MOST_FOR_A_ZIP + 1} health centers reported patients from 00501 in 2025\\. The first 6: `));
  assert.match(some.answer, /\. The page lists every health center that reported patients from 00501\.$/);
  for (const { answer, page } of [all, some]) {
    assert.doesNotMatch(answer, /\?/);
    assert.equal(page, 'https://clinx.org/health-centers/zip-codes/#00501');
  }
});

/** The file of pictures with every health center there is, each with the first one's sentences: only the names are looked at. */
async function everyCenter() {
  const { health_centers } = JSON.parse(await readFile(`${DATA}/health-centers/names.json`, 'utf8'));
  const rows = health_centers.map(([key, grant_number, official, name, city, state]) => ({ key, grant_number, official, name, city, state }));
  const held = tablesWith({ change: { [HC_FILES.pictures]: (file) => ({ ...file, zip_codes: {}, without: [], centers: rows.map(({ official, ...c }) => ({ ...file.centers[0], ...c })) }) } });
  return { rows, held };
}

test('health_center_picture: every health center is found by the name HRSA prints for it, and none by the name of another', async () => {
  const { rows, held } = await everyCenter();
  assert.equal(rows.length, 1377);
  const ways = {
    'the name HRSA prints': [(c) => ({ health_center: c.official }), { right: 1349, several: 28, 'not found': 0, wrong: 0 }],
    'that name and the state': [(c) => ({ health_center: c.official, state: c.state }), { right: 1375, several: 2, 'not found': 0, wrong: 0 }],
    'the name on clinx.org, its city and its state in one': [(c) => ({ health_center: `${c.name}, ${c.city}, ${c.state}` }), { right: 1375, several: 2, 'not found': 0, wrong: 0 }],
    'the name on clinx.org': [(c) => ({ health_center: c.name }), { right: 1349, several: 28, 'not found': 0, wrong: 0 }],
  };
  for (const [way, [asked, expected]] of Object.entries(ways)) {
    const counts = { right: 0, several: 0, 'not found': 0, wrong: 0 };
    for (const c of rows) {
      const result = await run('health_center_picture', asked(c), held);
      if (result.isError) { counts['not found'] += 1; continue; }
      const { figures } = JSON.parse(result.content[0].text);
      const ending = figures.grant_number === c.grant_number ? 'right' : figures.grant_number === undefined && c.grant_number in figures ? 'several' : 'wrong';
      assert.notEqual(ending, 'wrong', `${way}: ${JSON.stringify(asked(c))} gave ${JSON.stringify(figures)}`);
      counts[ending] += 1;
    }
    assert.deepEqual(counts, expected, way);
  }
});

test('health_center_picture: a name that is not held is said, and never answered with another health center', async () => {
  const { held } = await everyCenter();
  const grant = async (args) => (await out('health_center_picture', args, held)).figures.grant_number;
  for (const args of [{ health_center: 'Community Health Center, Inc.' }, { health_center: 'Community Health Center, Inc.', state: 'CT' }, { health_center: 'Community Health Ctr', city: 'Middletown' }, { health_center: 'Community Health Center, Middletown, CT' }]) assert.equal(await grant(args), 'H80CS00326', JSON.stringify(args));
  for (const health_center of ['The Providence Community Health Centers, Inc.', 'Providence Community Hlth Ctrs', 'Thundermist']) assert.equal(await grant({ health_center }), health_center === 'Thundermist' ? 'H80CS00454' : 'H80CS00057', health_center);
  // A full name in a state where it is not: said, with where that name is.
  assert.equal(
    await refused('health_center_picture', { health_center: 'Community Health Center, Inc.', state: 'CA' }, held),
    'No health center here has the full name Community Health Center, Inc. in CA. The one with that name: Community Health Center (Middletown, CT), grant number H80CS00326. Ask again with the grant number if it is the one meant.',
  );
  // The same words in another order are another name.
  assert.equal(await grant({ health_center: 'Health Access Network' }), await grant({ health_center: 'HEALTH ACCESS NETWORK, INC.' }));
  const other = await run('health_center_picture', { health_center: 'Access Health Network' }, held);
  assert.ok(other.isError || JSON.parse(other.content[0].text).figures.grant_number === undefined);
  // A full name nobody has, though its words stand in the name of one or more.
  for (const health_center of ['Primary Care, LLC', 'Bristol Bay Health Corporation', 'Thundermist, Inc.', 'Street Health Center Corp.']) assert.match(await refused('health_center_picture', { health_center }, held), /^No health center here has the full name .* Send the words that set the name apart, or its city and state\.$/, health_center);
  // Words that many names share leave one health center: it is named, and its picture is not given.
  assert.equal(
    await refused('health_center_picture', { health_center: 'Community Health Center', city: 'Burbank' }, held),
    'No health center here has the name Community Health Center in Burbank. The one with that name: Community Health Center (Middletown, CT), grant number H80CS00326. The nearest there: All-Inclusive Community Health Center (Burbank, CA), grant number H80CS26612. Ask again with the grant number of the one meant.',
  );
  assert.match(await refused('health_center_picture', { health_center: 'County of Lake' }, held), /^No health center here has the name County of Lake\. The nearest: Citizens of Lake County for Health \(Tiptonville, TN\), grant number /);
  assert.match(await refused('health_center_picture', { health_center: 'Inc.' }, held), /^Send more of the health center’s name/);
});

test('a file with a patient count of 1 to 15 is not read', async () => {
  const held = tablesWith({ change: { [HC_FILES.pictures]: (file) => { file.centers[0].first[0][2] = 15; return file; } } });
  assert.equal(await refused('health_center_picture', { health_center: '010580' }, held), PICTURES_UNREAD);
});

test('when_a_law_is_broken: "not said" is never "no", and where the courts stand is always there', async () => {
  const north = await out('when_a_law_is_broken', { state: 'ND' });
  assert.match(north.answer, /HB 1473 \(2025\), about drug makers\. May the clinic sue: not said\./);
  assert.match(north.answer, /A court ruled against this law, and its order is reported to be on hold\./);
  const one = await out('when_a_law_is_broken', { state: 'north dakota', law: 'hb1473' });
  assert.equal(one.figures.clinic_may_sue, 'not said');
  assert.match(one.answer, /an appeals court put that order on hold on 17 August 2026\. We have not seen the appeals court's order\./);
  assert.equal(one.note, 'Where a law does not say, someone may still be able to act.');
  assert.equal(one.page, 'https://clinx.org/laws/nd/#broken-nd-2025-hb1473');

  const file = JSON.parse(await readFile(`${DATA}/${PAGE_FILES.broken}`, 'utf8'));
  for (const law of file.laws) {
    const { answer, source } = await out('when_a_law_is_broken', { state: law.state, law: law.law_id });
    const standing = law.court?.says ?? file.no_ruling.says;
    assert.ok(answer.endsWith(standing.slice(1)), law.law_id);
    assert.match(source, /Not legal advice\.$/);
    if (law.clinic_may_sue === 'not said') assert.doesNotMatch(answer, /gives neither|may not sue|cannot sue/, law.law_id);
    if (['WV', 'MD'].includes(law.state)) assert.doesNotMatch(answer, /upheld/i, law.law_id);
  }
  for (const { state } of file.states) {
    const laws = file.laws.filter((law) => law.state === state);
    const { answer, figures } = await out('when_a_law_is_broken', { state });
    if (laws.length === 0) { assert.match(answer, /no 340B law in ClinX’s table\./); assert.equal(figures.laws, 0); }
    else for (const law of laws) assert.ok(answer.toLowerCase().includes((law.court ?? file.no_ruling).lead.replace(/\.$/, '').toLowerCase()), `${state} ${law.law_id}`);
  }
});

test('when_a_law_is_broken: what a suit gives or why there is none, and who a complaint office serves, are in the answer about every law', async () => {
  const file = JSON.parse(await readFile(`${DATA}/${PAGE_FILES.broken}`, 'utf8'));
  assert.equal(file.laws.length, 78);
  let longest = 0;
  for (const law of file.laws) {
    const result = await run('when_a_law_is_broken', { state: law.state, law: law.law_id });
    const { answer } = JSON.parse(result.content[0].text);
    for (const part of ['sue', 'sue_more', 'complaint', 'complaint_note']) if (law[part]) assert.ok(answer.includes(law[part]), `${law.law_id}: ${part}`);
    for (const agency of law.agencies) assert.ok(answer.includes(agency.says) || answer.toLowerCase().includes(agency.name.replace(/^the /i, '').toLowerCase()), `${law.law_id}: ${agency.name}`);
    if (law.amounts.length > 0) assert.ok(answer.includes(law.amounts[0]), law.law_id);
    if (law.amounts.some((amount) => !answer.includes(amount))) assert.match(answer, /The page has the other amounts\./, law.law_id);
    assert.ok(tokens(result) <= 450, `${law.law_id}: ${tokens(result)} tokens`);
    longest = Math.max(longest, wordsIn(answer));
  }
  assert.ok(longest <= 155, `${longest} words`);
  // "No right to sue" always stands with what it leaves open.
  assert.match((await out('when_a_law_is_broken', { state: 'CO', law: 'HB 22-1122' })).answer, /gives neither the clinic nor the pharmacy a right to sue\. The words that rule out a suit leave out two sections we did not read/);
});

test('when_a_law_is_broken: a law is found by every name the table has for it, and by no other', async () => {
  const { laws } = JSON.parse(await readFile(`${DATA}/${PAGE_FILES.broken}`, 'utf8'));
  const inState = (state) => laws.filter((law) => law.state === state);
  for (const law of laws) for (const name of [law.law, law.law_id, ...law.other_names]) assert.ok(lawsCalled(inState(law.state), name).some((found) => found.law === law), `${law.law_id}: ${name}`);

  const ids = (state, asked) => lawsCalled(inState(state), asked).map(({ law }) => law.law_id);
  for (const asked of ['act 1103', 'Act 1103 (2021)', 'Act No. 1103 of 2021', '1103', 'House Bill 1881', 'H.B. 1881', 'drug pricing nondiscrimination act', 'Ark. Code 23-92-601']) assert.deepEqual(ids('AR', asked), ['ar-2021-hb1881'], asked);
  for (const asked of ['act 1104', 'Act 1103 of 2019', 'HB 1103', 'HB 23', 'act 601']) assert.deepEqual(ids('AR', asked), [], asked);
  assert.deepEqual(ids('IL', 'P.A. 104-0758'), ['il-2026-hb2371']);
  assert.deepEqual(ids('MD', 'ch. 962'), ['md-2024-hb1056']);
  assert.deepEqual(ids('RI', 'chapter 290'), ['ri-2025-s114']);
  assert.deepEqual(ids('RI', 'H 5634'), ['ri-2025-s114']);
  // The number the table goes by comes first, and a law's number is never put together from two of its names.
  assert.deepEqual(ids('WV', 'HB 2263'), ['wv-2021-hb2263']);
  assert.deepEqual(ids('WV', 'HB 164'), []);
  assert.deepEqual(ids('WV', '33-51-9').sort(), ['wv-2019-sb489', 'wv-2021-hb2263', 'wv-2022-hb4112']);

  // The answer says both names, so a person who asked by one sees it is the same law.
  const { answer, figures } = await out('when_a_law_is_broken', { state: 'AR', law: 'act 1103' });
  assert.match(answer, /^ClinX on Arkansas’s HB 1881 \(2021\), Act 1103 of 2021, about /);
  assert.equal(figures.law_id, 'ar-2021-hb1881');
  assert.match((await out('when_a_law_is_broken', { state: 'AR', law: 'HB 1881' })).answer, /^ClinX on Arkansas’s HB 1881 \(2021\), about /);
});

test('get_law gives who can act only beside where the courts stand', async () => {
  const id = 'md-2024-hb1056';
  const who = { clinic: 'no', pharmacy: 'no' };
  const change = { [FILES.laws]: (laws) => { const list = Array.isArray(laws) ? laws : laws.laws; for (const law of list) law.who_can_act = who; list[0].law_id = id; return laws; } };
  const given = await out('get_law', { law_id: id }, tablesWith({ change }), 'full');
  assert.deepEqual(given.law.who_can_act, who);
  assert.match(given.law.where_the_courts_stand, /^Case open\. On 14 April 2026/);
  for (const held of [
    tablesWith({ change, unreadable: [PAGE_FILES.broken] }),
    tablesWith({ change: { ...change, [PAGE_FILES.broken]: (file) => ({ ...file, laws: file.laws.filter((law) => law.law_id !== id) }) } }),
    tablesWith({ change: { ...change, [PAGE_FILES.broken]: (file) => { for (const law of file.laws) delete law.court; return file; } } }),
  ]) {
    const { law } = await out('get_law', { law_id: id }, held, 'full');
    assert.equal(law.who_can_act, undefined);
    assert.equal(law.where_the_courts_stand, undefined);
    assert.equal(law.law_id, id);
  }
});

test('the four need none of the main tables, and say so plainly when their own file cannot be read', async () => {
  const noMain = tablesWith({ unreadable: Object.values(FILES) });
  for (const [name, args] of [...USUAL, ['medicare_health_center_rate', { year: 2026 }]]) await out(name, args, noMain);
  const without = tablesWith({ unreadable: [PAGE_FILES.broken, PAGE_FILES.poverty, HC_FILES.pictures] });
  await out('rebate_cash', TWO_DRUGS, without);
  for (const [name, args, text] of [
    ['poverty_level', USUAL[2][1], PAGE_UNREAD.poverty],
    ['health_center_picture', { health_center: '010580' }, PICTURES_UNREAD],
    ['when_a_law_is_broken', { state: 'ND' }, PAGE_UNREAD.broken],
  ]) {
    assert.equal(await refused(name, args, without), text);
    const asked = message(name, args);
    assert.equal(describeRequest(asked, await handle(asked, without, 'clinic'), 'clinic').outcome, 'tables unreachable', name);
  }
});

test('the short door: five tools, at most 1,800 tokens of list, and an introduction of its own', async () => {
  const { result } = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, tables, 'clinic');
  assert.deepEqual(result.tools.map((t) => t.name), ['rebate_cash', 'poverty_level', 'health_center_picture', 'when_a_law_is_broken', 'medicare_health_center_rate']);
  assert.ok(tokens(result) <= 1800, `${tokens(result)} tokens`);
  assert.ok(tokens(CLINIC_INSTRUCTIONS) <= 120);
  for (const tool of result.tools) {
    assert.match(tool.description, /^Use this (when|for|to) /, tool.name);
    const { title, ...hints } = tool.annotations;
    assert.equal(title, tool.title);
    assert.deepEqual(hints, DOORS.full.tools.find((t) => t.name === tool.name).annotations);
    // Some programs that connect assistants take only simple inputs: one plain type each.
    for (const [name, input] of Object.entries(tool.inputSchema.properties)) assert.ok(['string', 'number', 'integer', 'boolean'].includes(input.type), `${tool.name}.${name}`);
  }
  const hello = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } }, tables, 'clinic');
  assert.equal(hello.result.serverInfo.name, CLINIC_SERVER.name);
  assert.equal(hello.result.serverInfo.version, SERVER.version);
  assert.equal(hello.result.instructions, CLINIC_INSTRUCTIONS);
  const found = await handle({ jsonrpc: '2.0', id: 1, method: 'server/discover' }, tables, 'clinic');
  assert.equal(found.result.instructions, CLINIC_INSTRUCTIONS);
  // A tool of the other door is not here, and every tool here is there.
  assert.equal((await handle(message('find_bills', {}), tables, 'clinic')).error.code, CODE.params);
  for (const tool of result.tools) assert.match(INSTRUCTIONS, new RegExp(tool.name));
});

test('each address opens its own door, on the web and on a Worker', async () => {
  assert.equal(doorAt('/mcp'), 'full');
  assert.equal(doorAt('/mcp/clinic'), 'clinic');
  for (const path of ['/', '/mcp/', '/mcp/clinic/', '/mcp/other']) assert.equal(doorAt(path), undefined, path);
  const list = (path) => new Request(`https://example.test${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  for (const [path, count] of [['/mcp', 26], ['/mcp/clinic', 5]]) {
    assert.equal((await (await worker.fetch(list(path), {}, {})).json()).result.tools.length, count, path);
    const counted = [];
    const reply = await respond(list(path), { tables, origins: 'any', door: doorAt(path), counted: (asked) => counted.push(asked) });
    assert.equal((await reply.json()).result.tools.length, count, path);
    assert.deepEqual(counted.map((asked) => [asked.method, asked.door]), [['tools/list', doorAt(path)]]);
  }
  assert.equal((await worker.fetch(list('/mcp/other'), {}, {})).status, 404);
});

test('what is counted: the door and the tool, and of the two sums not even which boxes were filled', async () => {
  const count = async (name, args, door = 'clinic') => describeRequest(message(name, args), await handle(message(name, args), tables, door), door);
  assert.deepEqual(await count('poverty_level', { people: 4, income: 1150, paid: 'weekly', place: 'alaska' }), { method: 'tools/call', tool: 'poverty_level', outcome: 'answered', place: '', filters: '', looked_up: '', client: '', version: '', door: 'clinic' });
  const cash = await count('rebate_cash', { ...TWO_DRUGS, percent_refused: 3 }, 'full');
  assert.deepEqual([cash.tool, cash.filters, cash.door], ['rebate_cash', '', 'full']);
  const picture = await count('health_center_picture', { health_center: 'Providence', state: 'RI', zip: '02909' });
  assert.deepEqual([picture.place, picture.filters], ['RI', 'health_center zip']);
  const law = await count('when_a_law_is_broken', { state: 'ND', law: 'HB 1473' });
  assert.deepEqual([law.place, law.filters, law.looked_up], ['ND', 'law', '']);
  assert.equal((await count('find_bills', {})).tool, 'unknown');
  assert.equal(describeRequest({ method: 7 }, null, 'clinic').door, 'clinic');
});
