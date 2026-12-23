// Ten questions a clinic manager or a reporter brings to ClinX, each asked the way an assistant asks
// it: a client starts the program, shakes hands, reads the list of tools, calls one, and reads the
// answer out of the reply. The files are the small copies in test/data, so nothing here needs a
// network. What an answer should hold is counted again here, straight from those files.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ANSWER_MOST } from '../src/inputs.js';

const ENTRY = fileURLToPath(new URL('../src/stdio.js', import.meta.url));
const DATA = fileURLToPath(new URL('./data', import.meta.url));
const file = (name) => JSON.parse(readFileSync(`${DATA}/${name}`, 'utf8'));

/** A small client: one program for all ten questions, one message out and one reply back at a time. */
class Client {
  constructor() {
    this.child = spawn(process.execPath, [ENTRY], { env: { ...process.env, CLINX_DATA_DIR: DATA }, stdio: ['pipe', 'pipe', 'inherit'] });
    this.waiting = new Map();
    this.next = 1;
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const reply = JSON.parse(line);
      this.waiting.get(reply.id)?.(reply);
      this.waiting.delete(reply.id);
    });
  }
  send(message) { this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`); }
  ask(method, params) {
    const id = this.next++;
    return new Promise((resolve) => { this.waiting.set(id, resolve); this.send({ id, method, params }); });
  }
  async open() {
    const hello = await this.ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'ten-questions', version: '0' } });
    this.send({ method: 'notifications/initialized' });
    this.tools = new Map((await this.ask('tools/list')).result.tools.map((tool) => [tool.name, tool]));
    return hello.result;
  }
  /** Call a tool the server listed, with inputs its own schema allows, and read the answer. */
  async call(name, args) {
    const tool = this.tools.get(name);
    assert.ok(tool, `${name} is on the server's list`);
    for (const [key, value] of Object.entries(args)) {
      const schema = tool.inputSchema.properties[key];
      assert.ok(schema, `${name} says it takes ${key}`);
      if (schema.enum) assert.ok(schema.enum.includes(value), `${key} may be ${value}`);
    }
    const { result } = await this.ask('tools/call', { name, arguments: args });
    assert.equal(result.isError, false, result.content[0].text);
    assert.equal(result.content.length, 1);
    assert.ok(result.content[0].text.length < ANSWER_MOST / 2, `${name}: a short answer, not ${result.content[0].text.length} characters`);
    return JSON.parse(result.content[0].text);
  }
  close() { this.child.stdin.end(); }
}

let client;
before(async () => { client = new Client(); await client.open(); });
after(() => client.close());

/** Every answer carries where a person can read it, the day of the data, and the page's limits. */
function carries(part, { page, day }) {
  assert.equal(part.clinx_page, `https://clinx.org${page}`);
  assert.ok(Object.values(part).includes(day), `the day ${day} is in the answer`);
  assert.ok(part.read_with_care.length >= 3 && part.read_with_care.every((line) => line.endsWith('.')));
}
/** One table of the files, as rows with names. */
const rows = (block) => block.rows.map((row) => Object.fromEntries(block.columns.map((name, i) => [name, row[i]])));
const same = (value) => JSON.parse(JSON.stringify(value));

const rules = file('340b-delivery-and-payment-rules.json');
const reach = file('340b-pharmacy-reach.json');
const act = file('hr-2290-sections.json');
const changes = file('health-centers/report/changes.json');
const ri = file('health-centers/years/ri.json');
const ma = file('health-centers/years/ma.json');
const country = file('health-centers/years/us.json');
const CENTER = '010480';

test('1. Can a drug maker limit deliveries to our contract pharmacies in this state, and since when is there a rule?', async () => {
  const answer = (await client.call('state_overview', { state: 'WV' })).delivery_and_payment_rules;
  const row = rules.states.find((s) => s.state === 'WV');
  assert.equal(answer.rules, 'both');
  assert.equal(answer.delivery.since, row.delivery.since);
  assert.equal(answer.delivery.since_is, row.delivery.since_is, 'what kind of date it is');
  assert.deepEqual(answer.delivery.law_ids, row.delivery.laws);
  assert.equal(answer.delivery.court_order, row.delivery.court_order, 'a court order is never left out');
  assert.equal(answer.court_note, row.court_note);
  assert.deepEqual(answer.hard_to_place, row.hard_to_place);
  carries(answer, { page: '/laws/delivery-and-payment/', day: rules.read_on });

  // Where the table lists neither rule, the answer does not say that the state has none.
  const none = (await client.call('state_overview', { state: 'AK' })).delivery_and_payment_rules;
  assert.equal(none.rules, 'neither listed');
  assert.equal(none.delivery, null);
  assert.ok(none.known.includes('could not read'), none.known);
  assert.match(none.read_with_care[0], /does not mean that the state has none/);
});

test('2. Which states have both a delivery rule and a payment rule?', async () => {
  const answer = await client.call('find_laws', { rule: 'both' });
  const both = rules.states.filter((s) => s.delivery && s.payment).map((s) => s.state);
  assert.deepEqual(answer.states.map((s) => s.state), both);
  assert.equal(answer.matched, both.length);
  assert.equal(answer.of_states_in_the_table, rules.states.length);
  carries(answer, { page: '/laws/delivery-and-payment/', day: rules.read_on });

  // The four choices fit together: every state is under both, one of the two, or neither.
  const count = async (rule) => (await client.call('find_laws', { rule })).matched;
  const [delivery, payment, neither] = [await count('delivery'), await count('payment'), await count('neither')];
  assert.equal(delivery + payment - both.length + neither, rules.states.length);
});

test('3. Which of those rules end, or are under a court order?', async () => {
  const answer = await client.call('find_laws', { rule: 'delivery' });
  const held = rules.states.filter((s) => s.delivery);
  assert.deepEqual(answer.rules_that_end.filter((r) => r.rule === 'delivery').map((r) => [r.state, r.day]), held.filter((s) => s.delivery.ends).map((s) => [s.state, s.delivery.ends]));
  assert.ok(answer.rules_that_end.length > 0);
  // Asked about delivery rules, the end of a payment rule is not among the answers. Asked about both, each end says which rule it is of.
  assert.ok(answer.rules_that_end.every((r) => r.rule === 'delivery'));
  const other = held.flatMap((s) => (s.other_end_dates ?? []).map((end) => [s.state, end.rule, end.day]));
  assert.ok(other.some(([state, rule]) => state === 'VT' && rule === 'payment'), 'the test data holds such an end');
  const payment = (await client.call('find_laws', { rule: 'payment' })).rules_that_end;
  for (const [state, rule, day] of other) assert.ok(payment.some((r) => r.state === state && r.rule === rule && r.day === day), `${state} ${day}`);
  assert.deepEqual(answer.rules_under_a_court_order.map((r) => [r.state, r.order_of]), held.filter((s) => s.delivery.court_order).map((s) => [s.state, s.delivery.court_order]));
  assert.ok(answer.rules_under_a_court_order.every((r) => r.note.length > 40), 'each says whom the order covers');
  assert.equal(answer.court_orders_looked_for_on, rules.courts_read_on);
  assert.ok(answer.read_with_care.some((line) => line.includes('does not track every court case')));
});

test('4. How did one health center\'s base grant and COVID-19 money change by year?', async () => {
  const answer = await client.call('health_center_years', { topic: 'grants', health_center: 'H80CS00308' });
  assert.equal(answer.health_center.key, CENTER);
  const mine = rows(ri.topics.grants.centers).filter((r) => r.health_center === CENTER);
  assert.deepEqual(answer.years.map((y) => [y.year, y.base_grant_1g, y.covid_19_total_1q]), mine.map((r) => [r.year, r.base_grant_1g, r.covid_19_total_1q]));
  assert.deepEqual(answer.years.map((y) => y.year), ri.years);
  // The same dollars as the health center's own report, line 1g of Table 9E, read through the older tool.
  const last = await client.call('get_health_center_report', { health_center: CENTER, year: ri.latest_year, table: '9E', line: '1g' });
  assert.equal(String(answer.years.at(-1).base_grant_1g), last.lines[0].cells[0].value);
  carries(answer, { page: `/health-centers/federal-grants/ri/#c-${CENTER}`, day: ri.read_on });
  assert.match(answer.read_with_care.join(' '), /drawn during the calendar year, not dollars awarded/);
});

test('5. How has one health center\'s patients\' insurance changed?', async () => {
  const answer = await client.call('health_center_years', { topic: 'insurance', health_center: '01E00040' });
  const mine = rows(ri.topics.insurance.centers).filter((r) => r.health_center === '01E00040').map(({ health_center, ...row }) => row);
  assert.deepEqual(answer.years, mine);
  carries(answer, { page: '/health-centers/insurance/ri/#c-01e00040', day: ri.read_on });
  assert.match(answer.read_with_care.join(' '), /Compare adults or children from 2022 on/);
});

test('6. Does a health center report dental patients, care at schools and prenatal care of its own, year by year?', async () => {
  const answer = await client.call('health_center_years', { topic: 'care', health_center: '010120' });
  const mine = rows(ma.topics.care.centers).filter((r) => r.health_center === '010120');
  assert.deepEqual(answer.years.map((y) => [y.oral_exam_patients, y.school_site_patients, y.prenatal_by_referral_only]), mine.map((r) => [r.oral_exam_patients, r.school_site_patients, r.prenatal_by_referral_only]));
  // A withheld count, an empty line and a 0 are three different things, and each says which it is.
  const words = new Set(answer.years.flatMap((y) => Object.values(y)));
  for (const word of ['withheld (1 to 15)', 'no entry', 0]) assert.ok(words.has(word), String(word));
  carries(answer, { page: '/health-centers/care/centers/', day: ma.read_on });
  assert.equal(answer.its_records, 'https://clinx.org/health-centers/records/010120/');
});

test('7. How many health centers here reported no patients on medication for opioid use disorder, and can the years be compared?', async () => {
  const answer = await client.call('health_center_years', { topic: 'opioid', state: 'MA' });
  const [row] = rows(ma.topics.opioid.state);
  assert.equal(answer.rows[0].reported_0, row.reported_0);
  assert.equal(answer.rows[0].health_centers, row.health_centers);
  assert.match(answer.rows[0].what_a_reported_0_means, /not a finding that care is missing/);
  assert.equal(new Set(Object.values(answer.whose_patients_hrsa_asked_for)).size, 4, 'four different questions in five years');
  assert.match(answer.read_with_care[0], /changed whose patients to count in 2023, 2024 and 2025/);
  carries(answer, { page: '/health-centers/opioid-use-disorder/#states', day: ma.read_on });
  assert.match(answer.next, /find_health_centers with state MA/);

  // A state the page leaves out is left out here, with the page's reason and no figure.
  const hidden = await client.call('health_center_years', { topic: 'opioid', state: 'RI' });
  assert.equal(hidden.rows, undefined);
  assert.match(hidden.not_shown, /too few/);
  const all = await client.call('health_center_years', { topic: 'opioid' });
  assert.deepEqual(all.rows, rows(country.topics.opioid.state));
});

test('8. Which lines of the yearly report cannot be compared across years?', async () => {
  const answer = await client.call('health_center_years', { topic: 'report-changes' });
  const other = changes.changes.filter((c) => c.reading === 'Not the same count');
  assert.deepEqual(new Set(answer.lines_that_no_longer_count_the_same.map((c) => `${c.report_year} ${c.where}`)), new Set(other.map((c) => `${c.report_year} ${c.where}`)));
  assert.equal(answer.same_words_but_a_break.length, changes.breaks_without_new_words.length);
  assert.equal(answer.lines_that_ended.length, changes.ended.length);
  carries(answer, { page: '/health-centers/report-changes/', day: changes.read_on });

  // One line, with HRSA's words before and after.
  const line = await client.call('health_center_years', { topic: 'report-changes', table: 'Table 6B', line: '19' });
  const age = line.changes_in_hrsas_words.find((c) => c.reading === 'Not the same count');
  assert.match(age.before, /50 through 74/);
  assert.match(age.after, /46 through 75/);
  // And someone who reads that line in a report is told so there.
  const report = await client.call('get_health_center_report', { health_center: CENTER, year: 2025, table: '9E', line: '1q' });
  assert.deepEqual(report.across_years.lines.map((l) => [l.lines, l.from_report_year]), [[['1q'], 2025]]);
});

test('9. Where are the contract pharmacies used here, and how many are out of state?', async () => {
  const answer = (await client.call('state_overview', { state: 'RI' })).where_contract_pharmacies_are;
  const row = reach.states.find((s) => s.state === 'RI');
  assert.equal(answer.state_next_door + answer.farther, row.arrangements - row.same_zip_area - row.elsewhere_in_state);
  assert.equal(answer.arrangements, row.arrangements);
  assert.match(answer.what, /^Arrangements of the 340B sites in this state.*not a number of pharmacies/, 'whose arrangements they are comes first');
  assert.equal(answer.what_the_delivery_law_says_about_place.words, row.law_on_place.words);
  for (const name of Object.keys(answer.what_the_counts_are)) assert.ok(name in answer, `${name} is explained and given`);
  carries(answer, { page: '/registry/reach/', day: reach.day });
  // The District of Columbia and the territories are in the count too, and a small count says that it is small.
  const small = await client.call('state_overview', { state: 'VI' });
  assert.ok(reach.states.find((s) => s.state === 'VI').arrangements < reach.few);
  assert.match(small.where_contract_pharmacies_are.few, /^Fewer than 100 arrangements/);
  assert.equal(small.delivery_and_payment_rules.covered, false, 'the table of rules has no row for a territory, and says so');
  assert.match(small.note, /not proof that it has no 340B law/);
});

test('10. What does H.R. 2290 do for health centers, and when does each part start?', async () => {
  const { bill, section_by_section: answer } = await client.call('get_bill', { bill_id: 'us-119-hr2290' });
  assert.equal(bill.bill, 'H.R. 2290');
  assert.deepEqual(answer.sections, same(act.sections));
  assert.ok(answer.sections.every((s) => s.starts && s.who_it_reaches && s.words), 'each part has a start, whom it reaches and its own words');
  assert.equal(typeof act.is_law_when_checked, 'boolean');
  assert.equal(answer.is_law_when_checked, act.is_law_when_checked, 'the answer says that this was so on the day of the check');
  assert.deepEqual(answer.read_with_care, act.limits);
  assert.ok(answer.read_with_care.some((line) => /is not added to it: \$[\d,]+ for health centers and \$[\d,]+ for the corps/.test(line)), 'the money of section 401 is not all new');
  assert.equal(answer.where_it_stands, act.stands, 'where the bill stood on the day it was checked');
  carries(answer, { page: '/bills/119-hr-2290/', day: act.checked });
  // Any other bill is answered as before.
  assert.equal((await client.call('get_bill', { bill_id: 'ri-2025-hb5634' })).section_by_section, undefined);
});
