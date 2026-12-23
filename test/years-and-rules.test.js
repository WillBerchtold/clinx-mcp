// The yearly figures of health centers, the changes of their report, and the three small files behind
// the pages on delivery and payment rules, on where contract pharmacies are and on H.R. 2290. The ten
// questions people ask are in ten-questions.test.js. Here is the rest: what is refused, what stays
// withheld, what an answer says when a file cannot be read, how much is read, and how long it gets.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/core.js';
import { makeTables } from '../src/tables.js';
import { respond } from '../src/http.js';
import { describeRequest } from '../src/usage.js';
import { HC_FILES, yearsFile } from '../src/health-centers.js';
import { PAGE_FILES, PAGE_UNREAD, RULES } from '../src/page-tables.js';
import { TOPICS, YEARS_UNREAD, formLine, lineKey, tableKey } from '../src/year-tools.js';
import { ANSWER_MOST, sizeOf } from '../src/inputs.js';

const DATA = fileURLToPath(new URL('./data', import.meta.url));
const SOURCE = 'https://clinx.org/data/';
const now = () => Date.parse('2026-12-22T12:00:00Z');
const NEVER = /\b(best|highest|lowest|worst)\b|\btop\b|anonymi|de-identified|HIPAA|—|!/i;
const file = async (name) => JSON.parse(await readFile(`${DATA}/${name}`, 'utf8'));

function tablesWith({ unreadable = [], asked = [], change } = {}) {
  const fetcher = async (url) => {
    const name = String(url).slice(SOURCE.length);
    asked.push(name);
    if (unreadable.includes(name)) return { ok: false, status: 404 };
    const held = await file(name).catch(() => null);
    return held === null ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => (change ? change(name, held) : held) };
  };
  return makeTables({ source: SOURCE, fetcher, now });
}
const message = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
const on = (tables) => async (name, args = {}) => {
  const { result } = await handle(message(name, args), tables);
  return { error: result.isError, text: result.content[0].text };
};
const held = tablesWith();
const ask = async (name, args, tables = held) => {
  const { error, text } = await on(tables)(name, args);
  assert.equal(error, false, text);
  return JSON.parse(text);
};
const refused = async (name, args, tables = held) => {
  const { error, text } = await on(tables)(name, args);
  assert.equal(error, true, text.slice(0, 200));
  return text;
};
const columns = (block) => new Set(block.columns);

test('inputs that do not go together are refused in plain words', async () => {
  assert.match(await refused('health_center_years', {}), /topic is required, one of: grants, insurance, care, opioid, report-changes/);
  assert.match(await refused('health_center_years', { topic: 'money' }), /topic/);
  assert.match(await refused('health_center_years', { topic: 'grants', health_center: '010480', state: 'RI' }), /not both/);
  assert.match(await refused('health_center_years', { topic: 'grants', health_center: 'nobody' }), /no health center with the key or grant number/);
  assert.match(await refused('health_center_years', { topic: 'grants', text: 'covid' }), /go with topic report-changes/);
  assert.match(await refused('health_center_years', { topic: 'report-changes', state: 'RI' }), /the same for every health center/);
  assert.match(await refused('health_center_years', { topic: 'report-changes', line: '19' }), /line goes with table/);
  assert.match(await refused('health_center_years', { topic: 'grants', state: 'ZZ' }), /holds no health center reports for ZZ\. The states held are: /);
  assert.match(await refused('health_center_years', { topic: 'grants', state: 'Rhode Island' }), /two-letter code/);
  for (const extra of [{ kind: 'reporting' }, { text: 'pharmacy' }, { limit: 3 }]) assert.match(await refused('find_laws', { rule: 'both', ...extra }), /without kind, text or limit/);
  assert.match(await refused('find_laws', { rule: 'both', state: 'PR' }), /50 states and the District of Columbia, and has no row for PR/);
  // Without rule, the laws tool takes the places it always took.
  assert.match(await refused('find_laws', { state: 'DC' }), /one of the fifty states/);
  assert.deepEqual((await ask('find_laws', { rule: 'neither', state: 'DC' })).states.map((s) => s.state), ['DC']);
});

test('a line or a table may be typed the way the form prints it', async () => {
  for (const [typed, key] of [['Table 6B', '6b'], ['6b', '6b'], [' table  9E ', '9e']]) assert.equal(tableKey(typed), key);
  for (const [typed, key] of [['Line 19', '19'], ['question 1a', '1a'], ['L1q', '1q'], ['11a', '11a']]) assert.equal(lineKey(typed), key);
  const short = await ask('health_center_years', { topic: 'report-changes', table: '6b', line: '19' });
  assert.deepEqual(await ask('health_center_years', { topic: 'report-changes', table: 'Table 6B', line: 'line 19' }), short);
  const nothing = await ask('health_center_years', { topic: 'report-changes', text: 'zebra' });
  assert.equal(nothing.matched, 0);
  assert.match(nothing.nothing_listed, /not proof that every year counts the same thing/);
  assert.equal((await ask('health_center_years', { topic: 'report-changes', table: '6B' })).nothing_listed, undefined);
});

test('a withheld count stays withheld', async () => {
  for (const state of ['ri', 'ma']) {
    const years = await file(yearsFile(state));
    // These columns are not in the files.
    for (const topic of Object.values(years.topics)) for (const block of [topic.centers, topic.state].filter(Boolean)) {
      for (const name of ['patients', 'base_grant_per_patient', 'all_grants_per_patient']) assert.ok(!columns(block).has(name), `${state}: no ${name}`);
      // Where a column counts patients, a number is 0 or more than 15. Anything else is a mark in words.
      const counts = block.columns.map((name, i) => [name, i]).filter(([name]) => /_patients$|_patients_|^(adults|children)_/.test(name) && !name.includes('percent'));
      for (const row of block.rows) for (const [name, i] of counts) {
        const value = row[i];
        if (typeof value === 'number') assert.ok(value === 0 || value > 15, `${state} ${name} ${value}`);
        else assert.ok([null, 'no entry', 'withheld (1 to 15)', 'not shown'].includes(value), `${state} ${name} ${value}`);
      }
    }
  }
  // A yearly answer gives a health center nothing that its report does not already print, mark for mark.
  const care = await ask('health_center_years', { topic: 'care', health_center: '010120' });
  assert.equal(care.years.at(-1).prenatal_patients_own_and_referred, 'withheld (1 to 15)');
  for (const answer of [care, await ask('health_center_years', { topic: 'opioid', health_center: '010120' })]) assert.ok(answer.read_with_care.some((line) => /withholds a (patient )?count of 1 to 15/.test(line)));
  // A state's answer names no health center: it gives the state's rows and says where to ask for one.
  for (const topic of TOPICS.filter((one) => one !== 'report-changes')) {
    const answer = await ask('health_center_years', { topic, state: 'MA' });
    assert.ok(!JSON.stringify(answer.rows ?? []).includes('health_center"'), topic);
    assert.match(answer.next, /find_health_centers with state MA/);
  }
  // A total the page leaves out says so in words and gives no number.
  const rows = (await ask('health_center_years', { topic: 'insurance', state: 'MA' })).rows;
  assert.ok(rows.some((row) => Object.values(row).includes('not shown')));
});

test('a report read cell by cell says which of its lines do not count the same in every year', async () => {
  const changes = await file(HC_FILES.changes);
  const report = await ask('get_health_center_report', { health_center: '010480', year: 2025, table: '9E' });
  const told = new Set(report.across_years.lines.flatMap((note) => note.lines));
  const other = changes.changes.filter((c) => tableKey(c.table) === '9e' && c.reading === 'Not the same count').flatMap((c) => c.lines).filter((line) => report.lines.some((l) => lineKey(l.line) === lineKey(line)));
  assert.ok(other.length > 0);
  for (const line of other) assert.ok(told.has(line), line);
  assert.equal(report.across_years.clinx_page, 'https://clinx.org/health-centers/report-changes/');
  // Only the lines asked for are spoken of, and a line with no such change brings no note.
  assert.equal((await ask('get_health_center_report', { health_center: '010480', year: 2025, table: '9E', line: '1g' })).across_years, undefined);
});

test('a 2021 report says it too, where HRSA wrote the line names with more digits', async () => {
  const across = async (year, table) => (await ask('get_health_center_report', { health_center: '010480', year, table, limit: 100 })).across_years;
  for (const table of ['6B', '7', 'ODE', 'HIT']) assert.ok((await across(2021, table))?.lines.length > 0, table);
  const told = new Set((await across(2021, '6B')).lines.flatMap((note) => note.lines));
  for (const line of ['14a', '17a', '19', '21']) assert.ok(told.has(line), line);
  // The totals of Table 7 have letters for names.
  const totals = new Set((await across(2021, '7')).lines.flatMap((note) => note.lines));
  for (const line of ['h', 'i']) assert.ok(totals.has(line), line);
  for (const [uiid, line] of [['T6B_L19_Ca', '19'], ['T6b_L14a_Ca', '14a'], ['T7_Lh_C2a', 'h'], ['Tode_L2a3_Other', '2a3'], ['x', undefined]]) assert.equal(formLine(uiid), line);
});

test('asked about one state with no such rule, the answer gives what the table holds of that state and does not say that there is no law', async () => {
  const rows = (await file(PAGE_FILES.rules)).states;
  const alaska = await ask('find_laws', { rule: 'delivery', state: 'AK' });
  assert.equal(alaska.matched, 0);
  assert.equal(alaska.nothing_listed, "ClinX's laws table lists no such rule for Alaska. That is not proof that the state has none.");
  assert.equal(alaska.this_state.state, 'AK');
  assert.equal(alaska.this_state.rules, 'neither listed');
  assert.equal(alaska.this_state.known, rows.find((s) => s.state === 'AK').known);
  const kansas = await ask('find_laws', { rule: 'both', state: 'KS' });
  assert.match(kansas.nothing_listed, /does not list both rules for Kansas\. That is not proof/);
  assert.match(kansas.this_state.known, /ended on 30 June 2026/);
  // A state with one of the two shows it, and a court's note comes along.
  const dakota = await ask('find_laws', { rule: 'neither', state: 'ND' });
  assert.match(dakota.nothing_listed, /lists at least one of the two rules for North Dakota/);
  assert.ok(dakota.this_state.delivery.since && dakota.this_state.court_note);
  assert.match((await ask('find_laws', { rule: 'payment', state: 'DC' })).nothing_listed, /for the District of Columbia\./);
  // Where the state has the rule, or no state is named, nothing is added.
  for (const args of [{ rule: 'both', state: 'RI' }, { rule: 'delivery' }]) assert.deepEqual(Object.keys(await ask('find_laws', args)).filter((k) => k === 'nothing_listed' || k === 'this_state'), []);
});

test('a search of the laws that finds nothing says that this is not proof', async () => {
  const none = await ask('find_laws', { state: 'AK' });
  assert.equal(none.matched, 0);
  assert.equal(none.nothing_listed, "ClinX's laws table holds no law that fits. That is not proof that there is none.");
  assert.equal((await ask('find_laws', { state: 'RI' })).nothing_listed, undefined);
});

test('the care rows come with what their columns count, and a state answer says how many health centers have a report in which years', async () => {
  const own = await ask('health_center_years', { topic: 'care', health_center: '010120' });
  assert.deepEqual(Object.keys(own.what_the_columns_are), ['dental_care', 'oral_exam_patients', 'school_sites_listed']);
  const state = await ask('health_center_years', { topic: 'care', state: 'MA' });
  assert.deepEqual(Object.keys(state.what_the_columns_are), ['dental_fluoride_only', 'oral_exam_patients', 'school_sites_listed', 'prenatal_own_provider_centers']);
  for (const answer of [own, state]) for (const name of Object.keys(answer.what_the_columns_are)) assert.ok((answer.years ?? answer.rows).every((row) => name in row), name);
  assert.equal((await ask('health_center_years', { topic: 'insurance', state: 'MA' })).what_the_columns_are, undefined);
  const years = await file(yearsFile('ma'));
  assert.ok(state.next.startsWith(`${years.health_centers} health centers here have a report in at least one year from 2021 to 2025. Ask again with health_center `), state.next);
});

test('each file is read only when a question needs it', async () => {
  const asked = [];
  const tables = tablesWith({ asked });
  const own = () => asked.filter((name) => Object.values(PAGE_FILES).includes(name) || name.startsWith('health-centers/years/') || name === HC_FILES.changes);
  await ask('find_laws', { state: 'RI' }, tables);
  await ask('get_bill', { bill_id: 'ri-2025-hb5634' }, tables);
  await ask('find_health_centers', { state: 'RI' }, tables);
  assert.deepEqual(own(), []);
  await ask('find_laws', { rule: 'both' }, tables);
  assert.deepEqual(own(), [PAGE_FILES.rules]);
  await ask('health_center_years', { topic: 'grants', health_center: '010480' }, tables);
  await ask('health_center_years', { topic: 'care', health_center: '010480' }, tables);
  assert.deepEqual(own(), [PAGE_FILES.rules, yearsFile('ri')], 'one file for each state, read once');
});

test('a file that cannot be read: the part that needs it says so, and the rest of the answer stands', async () => {
  const broken = tablesWith({ unreadable: [...Object.values(PAGE_FILES), HC_FILES.changes, yearsFile('ri')] });
  assert.equal(await refused('find_laws', { rule: 'delivery' }, broken), PAGE_UNREAD.rules);
  const overview = await ask('state_overview', { state: 'RI' }, broken);
  assert.deepEqual(overview.delivery_and_payment_rules, { unavailable: PAGE_UNREAD.rules });
  assert.deepEqual(overview.where_contract_pharmacies_are, { unavailable: PAGE_UNREAD.reach });
  assert.ok(overview.laws.count > 0);
  const { bill, section_by_section: sections } = await ask('get_bill', { bill_id: 'us-119-hr2290' }, broken);
  assert.equal(bill.bill, 'H.R. 2290');
  assert.deepEqual(sections, { unavailable: PAGE_UNREAD.act });
  assert.equal(await refused('health_center_years', { topic: 'report-changes' }, broken), YEARS_UNREAD.changes);
  assert.equal(await refused('health_center_years', { topic: 'grants', state: 'RI' }, broken), YEARS_UNREAD.years);
  const report = await ask('get_health_center_report', { health_center: '010480', year: 2025, table: '9E' }, broken);
  assert.deepEqual(report.across_years, { unavailable: YEARS_UNREAD.changes });
  assert.ok(report.lines.length > 0);
  // Something else under the right name counts as unreadable.
  const odd = tablesWith({ change: (name, content) => (Object.values(PAGE_FILES).includes(name) || name === HC_FILES.changes || name === yearsFile('ma') ? { hello: 'world' } : content) });
  assert.equal(await refused('find_laws', { rule: 'both' }, odd), PAGE_UNREAD.rules);
  assert.equal(await refused('health_center_years', { topic: 'care', state: 'MA' }, odd), YEARS_UNREAD.years);
  assert.equal(await refused('health_center_years', { topic: 'report-changes' }, odd), YEARS_UNREAD.changes);
});

test('answers are short, plain, and say where they come from', async () => {
  const answers = [];
  for (const topic of TOPICS) for (const args of topic === 'report-changes' ? [{}, { table: '6B' }, { text: 'a' }] : [{}, { state: 'RI' }, { state: 'MA' }, { health_center: '010120' }]) {
    const answer = await ask('health_center_years', { topic, ...args });
    assert.match(answer.clinx_page, /^https:\/\/clinx\.org\/health-centers\//);
    assert.match(answer.read_on, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(answer.source, /HRSA/);
    assert.ok(answer.read_with_care.length >= 3);
    answers.push(answer);
  }
  for (const rule of RULES) answers.push(await ask('find_laws', { rule }));
  for (const state of ['TX', 'CA', 'RI', 'DC', 'VI', 'GU']) answers.push(await ask('state_overview', { state }));
  for (const answer of answers) {
    const text = JSON.stringify(answer);
    assert.ok(sizeOf(text) < ANSWER_MOST, `${sizeOf(text)}`);
    // HRSA's own title of a line may hold a word of the list, so its words before and after are left out of this check.
    assert.doesNotMatch(JSON.stringify(answer, (key, value) => (['before', 'after', 'asked', 'words', 'title', 'about_the_rows'].includes(key) ? undefined : value)), NEVER);
  }
  // A list that is cut says how many there are and where the rest is.
  const cut = await ask('health_center_years', { topic: 'report-changes', table: '6B', limit: 2 });
  assert.equal(cut.changes_in_hrsas_words.length, 2);
  assert.match(cut.note, new RegExp(`Showing 2 of ${cut.matched}: .*open the page for all of them`));
});

test('about_the_data says which files stand behind these answers and the day of each', async () => {
  const about = await ask('about_the_data');
  const text = JSON.stringify(about);
  for (const name of Object.values(PAGE_FILES)) assert.ok(text.includes((name.replace(/\.json$/, ''))) || text.includes('/laws/delivery-and-payment/'), name);
  assert.equal(about.health_centers.by_year.tools, 'health_center_years');
  assert.ok(about.health_centers.by_year.pages.every((page) => page.startsWith('https://clinx.org/health-centers/')));
});

test('what a host may count: the topic and the rule by name, never a health center or a typed word', async () => {
  const count = async (name, args, tables = held) => describeRequest(message(name, args), await handle(message(name, args), tables));
  const one = await count('health_center_years', { topic: 'grants', health_center: '010480' });
  assert.equal(one.tool, 'health_center_years');
  assert.equal(one.filters, 'health_center topic=grants');
  assert.ok(!JSON.stringify(one).includes('010480'));
  assert.equal((await count('health_center_years', { topic: 'report-changes', text: 'my own words' })).filters, 'text topic=report-changes');
  const rule = await count('find_laws', { rule: 'delivery', state: 'wv' });
  assert.equal(rule.filters, 'rule=delivery');
  assert.equal(rule.place, 'WV');
  assert.equal((await count('state_overview', { state: 'PR' })).place, '', 'a territory\'s code is not kept');
  const down = await count('health_center_years', { topic: 'grants', state: 'RI' }, tablesWith({ unreadable: [yearsFile('ri')] }));
  assert.notEqual(down.outcome, 'answered');
  assert.equal(down.outcome, (await count('find_laws', { rule: 'both' }, tablesWith({ unreadable: [PAGE_FILES.rules] }))).outcome);
});

test('the web door gives the same answers, to an older client and to one that names its version in each message', async () => {
  const post = async (body, headers = {}) => {
    const reply = await respond(new Request('https://example.org/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) }), { tables: held });
    assert.equal(reply.status, 200);
    return (await reply.json()).result;
  };
  const args = { topic: 'grants', health_center: '010480' };
  const older = await post(message('health_center_years', args), { 'mcp-protocol-version': '2025-11-25' });
  const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '0' }, 'io.modelcontextprotocol/clientCapabilities': {} };
  const body = message('health_center_years', args);
  body.params._meta = meta;
  const newer = await post(body, { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'health_center_years' });
  assert.equal(older.content[0].text, newer.content[0].text);
  assert.equal(JSON.parse(older.content[0].text).health_center.key, '010480');
});
