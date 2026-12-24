// Answers that a test of fifty clinic questions found wanting: what they left out, and what they said too plainly.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/core.js';
import { fromFolder } from '../src/disk.js';
import { makeTables } from '../src/tables.js';
import { PAGE_FILES, PAGE_UNREAD, shapePilot } from '../src/page-tables.js';

const DATA = fileURLToPath(new URL('./data', import.meta.url));
const NEVER = /\b(best|highest|lowest|worst)\b|\btop\b|—|!/i;
const file = async (name) => JSON.parse(await readFile(`${DATA}/${name}`, 'utf8'));
function tablesWith({ unreadable = [], change = {} } = {}) {
  const read = fromFolder(DATA);
  return makeTables({
    now: () => Date.parse('2026-12-24T12:00:00Z'),
    reader: async (name) => {
      if (unreadable.includes(name)) throw new Error('404');
      const held = await read(name);
      return change[name] ? change[name](held) : held;
    },
  });
}
const tables = tablesWith();
const out = async (name, args, held = tables) => {
  const { result } = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, held);
  assert.equal(result.isError, false, result.content[0].text);
  return JSON.parse(result.content[0].text);
};

test('get_notice gives the rebate pilot as its page has it, and no other notice carries it', async () => {
  const pilot = await file(PAGE_FILES.pilot);
  const { rebate_pilot: said } = await out('get_notice', { notice_id: pilot.notice_id });
  for (const part of ['starts', 'checked', 'calendar_days', 'approved_plans', 'drug_list', 'in_court', 'court_papers']) assert.deepEqual(said[part], pilot[part], part);
  assert.deepEqual(said.read_with_care, pilot.limits);
  assert.equal(said.clinx_page, 'https://clinx.org/rebate-pilot/');
  assert.match(said.cash_tied_up, /https:\/\/clinx\.org\/tools\/rebate-cash\//);
  const { notices } = await out('find_notices', { limit: 20 });
  const other = notices.find((n) => n.notice_id !== pilot.notice_id);
  assert.equal('rebate_pilot' in await out('get_notice', { notice_id: other.notice_id }), false);
});

test('get_notice stands without the pilot file, and says which part could not be read', async () => {
  const pilot = await file(PAGE_FILES.pilot);
  const without = await out('get_notice', { notice_id: pilot.notice_id }, tablesWith({ unreadable: [PAGE_FILES.pilot] }));
  assert.equal(without.rebate_pilot.unavailable, PAGE_UNREAD.pilot);
  assert.equal(without.notice.explained_at, 'https://clinx.org/rebate-pilot/');
  // A file that lost where the case stands is not used in part.
  assert.throws(() => shapePilot({ ...pilot, in_court: '' }), /not in the shape expected/);
});

test('poverty_level gives the federal rule past 200% and at or under 100%, and leaves the middle to the clinic', async () => {
  const note = async (income) => (await out('poverty_level', { people: 3, income, paid: 'yearly' })).note;
  const { years } = await file(PAGE_FILES.poverty);
  const line = years[0].places.states.figures[2];
  for (const income of [2 * line + 1, 70_000]) assert.match(await note(income), /no sliding fee discount over 200% of the guideline \(42 CFR 51c\.303\(f\)\)/);
  for (const income of [0, line]) assert.match(await note(income), /a full discount at or under 100% of the guideline, though a nominal fee may be collected/);
  for (const income of [line + 1, 2 * line]) assert.equal(await note(income), 'The clinic decides the discount under its own policy.');
});

test('a bill whose session has ended says so, and only then', async () => {
  const { bills } = await out('find_bills', { state: 'TX', limit: 50 });
  const held = await file('340b-bills.json');
  const over = held.bills.filter((b) => b.session_end < held.retrieved && !(b.latest_action_date > b.session_end) && !b.law && !/^(Became law|Did not pass)/.test(b.stage));
  assert.ok(over.length > 0);
  for (const b of bills) assert.equal('session_over' in b, over.some((o) => o.bill_id === b.bill_id), b.bill_id);
  const one = (await out('get_bill', { bill_id: over[0].bill_id })).bill;
  assert.equal(one.session_over, `The table gives ${over[0].session_end} as this session's last day, and on ${held.retrieved} it did not show this bill as law.`);
  assert.equal('session_over' in (await out('get_bill', { bill_id: 'us-119-hr2290' })).bill, held.retrieved > '2027-01-03');
  // A bill with a step after that day is still being worked on, so nothing is said of its session.
  const after = tablesWith({ change: { '340b-bills.json': (f) => ({ ...f, bills: f.bills.map((b) => (b.bill_id === over[0].bill_id ? { ...b, latest_action_date: f.retrieved } : b)) }) } });
  assert.equal('session_over' in (await out('get_bill', { bill_id: over[0].bill_id }, after)).bill, false);
  // The day a session ends is not past it.
  const edge = tablesWith({ change: { '340b-bills.json': (f) => ({ ...f, bills: f.bills.map((b) => (b.bill_id === over[0].bill_id ? { ...b, session_end: f.retrieved } : b)) }) } });
  assert.equal('session_over' in (await out('get_bill', { bill_id: over[0].bill_id }, edge)).bill, false);
});

test('a state with a reporting law that is in none of the groups is not told it has none', async () => {
  // The copy of the laws table here is a cut one, so two rows are added as the full table has them.
  const added = [['CA', 'ca-2024-prop34', ['reporting', 'use-of-savings']], ['VA', 'va-2026-hb30', ['reporting', 'medicaid']]];
  const held = tablesWith({ change: { '340b-state-laws.json': (f) => ({ ...f, laws: [...f.laws, ...added.map(([state, law_id, kinds]) => ({ ...f.laws[0], state, law_id, kinds }))] }) } });
  for (const [state, law] of added) {
    const said = await out('reporting_states', { state }, held);
    assert.equal(said.matched, 0);
    assert.ok(said.not_listed.startsWith(`${state} has a law that requires 340B reports (${law}), but it is in none of the groups of reporting_states`), said.not_listed);
    assert.deepEqual((await out('state_overview', { state }, held)).reporting, { listed: false, note: said.not_listed });
  }
  assert.match((await out('reporting_states', { state: 'TX' }, held)).not_listed, /holds no law of TX that requires 340B reports\. That is not proof/);
  // A state asked for with a group it is not in is told its group, not that it has none.
  assert.equal((await out('reporting_states', { state: 'RI', group: 'state-totals' }, held)).not_listed, 'RI is in the group own-reports, not state-totals.');
});

test('an empty answer from find_notices says what was searched, and about_the_data what is not held', async () => {
  const none = await out('find_notices', { text: 'zebra stripes' });
  assert.equal(none.matched, 0);
  assert.match(none.nothing_listed, /summary only, not the whole document\. That is not proof/);
  assert.equal('nothing_listed' in await out('find_notices', { text: 'rebate' }), false);
  // Words that fit, and a filter that empties the list: the line speaks of both.
  const filtered = await out('find_notices', { text: 'rebate', from: '2030-01-01' });
  assert.match(filtered.nothing_listed, /^No document in ClinX's table fits these words and filters together\./);
  const about = await out('about_the_data', {});
  for (const topic of [/who counts as a patient/, /Health Center Program/, /malpractice/, /telehealth/, /eligible for Medicaid/, /clinx\.org\/health-centers\/work-rule\//]) assert.match(about.not_held, topic);
  assert.equal(about.rebate_pilot.page, 'https://clinx.org/rebate-pilot/');
  for (const words of [none.nothing_listed, about.not_held]) assert.doesNotMatch(words, NEVER);
});
