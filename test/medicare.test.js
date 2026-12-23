// The Medicare and Medicaid tools, checked against the copies in test/data/health-centers/medicare.
// rate.json and medicaid.json are the files the site builds, whole. cost-reports.json is the site's
// file cut down to the reports of the test health centers, three tied by a written check and two not
// tied. No network is used.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/core.js';
import { localTables } from '../src/disk.js';
import { TOOLS } from '../src/tools.js';
import { MEDICARE_TOOLS, times } from '../src/medicare-tools.js';
import { shapeCostReports, shapeMedicaid, shapeMedicareRate } from '../src/health-centers.js';

const DATA = fileURLToPath(new URL('./data', import.meta.url));
const now = () => Date.parse('2026-12-01T12:00:00Z');
const NAMES = ['medicare_health_center_rate', 'get_health_center_cost_report', 'state_medicaid_health_center_payment'];
const NEVER = /\b(best|highest|lowest|worst|rank|ranked|ranking)\b|top |—|!/i;

const tables = localTables({ folder: DATA, now });
const call = async (name, args = {}) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, tables)).result;
const out = async (name, args) => {
  const result = await call(name, args);
  assert.equal(result.isError, false, result.content[0].text);
  return JSON.parse(result.content[0].text);
};
const refused = async (name, args) => {
  const result = await call(name, args);
  assert.equal(result.isError, true, name);
  return result.content[0].text;
};

test('the three tools come after the health center tools and before about_the_data, and only read', () => {
  const names = TOOLS.map((t) => t.name);
  assert.deepEqual(MEDICARE_TOOLS.map((t) => t.name), NAMES);
  assert.deepEqual(names.slice(-4), [...NAMES, 'about_the_data']);
  for (const tool of MEDICARE_TOOLS) {
    assert.doesNotMatch(tool.description, NEVER, tool.name);
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
});

test('times multiplies two decimals exactly, keeping every digit', () => {
  assert.equal(times('224.89', '1.044'), '234.78516');
  assert.equal(times('100', '1.000'), '100');
  assert.equal(times('0.5', '0.5'), '0.25');
});

test('medicare_health_center_rate: every year from 2020, each stated in its quote, the change checked against CMS', async () => {
  const a = await out('medicare_health_center_rate');
  assert.equal(a.rates[0].year, 2020);
  a.rates.forEach((r, i) => {
    if (i > 0) assert.equal(r.year, a.rates[i - 1].year + 1);
    assert.ok(r.quote.includes(r.base_rate_usd), `${r.year}`);
    assert.match(r.source_url, /^https:\/\//);
    if (i > 0 && r.update_percent_stated_by_cms) assert.ok(Math.abs(Number(r.change_percent) - Number(r.update_percent_stated_by_cms)) <= 0.1);
  });
  assert.equal(a.rates[0].change_percent, undefined);
  const said = (rows) => `CMS gives Medicare’s national base rate per visit for health centers as ${rows.map((r) => `$${r.base_rate_usd} for ${r.year}`).join(' and ')}.`;
  assert.equal(a.answer, said(a.rates.slice(-2)));
  for (const r of a.rates) {
    const one = await out('medicare_health_center_rate', { year: r.year });
    assert.equal(one.answer, said([r]));
    assert.equal(Object.keys(one)[0], 'answer');
  }
  assert.match(a.note, /Not billing, coding or legal advice/);
  assert.doesNotMatch(JSON.stringify(a), NEVER);
});

test('medicare_health_center_rate: with a state, the area factors and the rate times each, labelled as ClinX\'s arithmetic', async () => {
  const a = await out('medicare_health_center_rate', { year: 2027, state: 'ri' });
  assert.equal(a.rates.length, 1);
  const [r] = a.rates;
  assert.ok(r.area_factors.length >= 1);
  for (const f of r.area_factors) assert.equal(f.rate_times_factor_usd, times(r.base_rate_usd, f.factor));
  assert.match(a.rate_times_factor_means, /ClinX's arithmetic/);
  assert.ok(a.physician_fee_schedule.every((f) => f.quote.includes(f.conversion_factor_usd)));
  const between = await out('medicare_health_center_rate', { year: 2023, state: 'MA' });
  assert.equal(between.rates[0].area_factors, undefined);
  assert.match(between.rates[0].area_factors_held, /No area factor file is held for 2023/);
});

test('medicare_health_center_rate: refuses a year not held and a state without factors', async () => {
  assert.match(await refused('medicare_health_center_rate', { year: 2019 }), /held for 2020 to 2027/);
  assert.match(await refused('medicare_health_center_rate', { state: 'CA' }), /held for MA and RI only/);
});

test('get_health_center_cost_report: a tied health center\'s reports, newest first, every figure as filed with its place', async () => {
  const a = await out('get_health_center_cost_report', { health_center: '010480', limit: 40 });
  assert.equal(a.health_center.key, '010480');
  assert.equal(a.reports.length, a.reports_found);
  for (let i = 1; i < a.reports.length; i += 1) assert.ok(a.reports[i - 1].fiscal_year_end >= a.reports[i].fiscal_year_end);
  for (const r of a.reports) {
    assert.ok(['exact_grant', 'hand_checked'].includes(r.tie));
    if (r.tie === 'exact_grant') assert.ok(r.filed_as.grant_field.toUpperCase().replace(/ /g, '').includes(r.grant_number));
    assert.equal(Object.keys(r.figures_as_filed).length + (r.no_entry?.length ?? 0), 30);
    for (const value of Object.values(r.figures_as_filed)) assert.match(value, /^-?\d+(\.\d+)?$/);
  }
  assert.equal(Object.keys(a.figures_mean).length, 30);
  for (const words of Object.values(a.figures_mean)) assert.match(words, /\(Worksheet (A|E|F-1|S-3 Part I), line [\d.]+, column \d+\)$/);
  assert.match(a.care.join(' '), /not the same year/);
  assert.match(a.source.file, /^https:\/\/downloads\.cms\.gov\//);
  assert.doesNotMatch(JSON.stringify(a), NEVER);
});

test('get_health_center_cost_report: by grant number, by year, by group, and a hand tie keeps its reason', async () => {
  const byKey = await out('get_health_center_cost_report', { health_center: '010480' });
  const grant = byKey.health_center.grant_number;
  const byGrant = await out('get_health_center_cost_report', { health_center: grant.toLowerCase() });
  assert.equal(byGrant.health_center.key, '010480');
  const year = byKey.reports[0].fiscal_year_end.slice(0, 4);
  const one = await out('get_health_center_cost_report', { health_center: '010480', year: Number(year), group: 'visits' });
  assert.ok(one.reports.every((r) => r.fiscal_year_end.startsWith(year) && Object.keys(r.figures_as_filed).every((code) => code in one.figures_mean)) && Object.values(one.figures_mean).every((w) => w.includes('Worksheet S-3')));
  const hand = await out('get_health_center_cost_report', { ccn: '221805' });
  assert.ok(hand.reports.some((r) => r.tie === 'hand_checked' && r.tie_reason.length > 0));
});

test('get_health_center_cost_report: a report found by CCN alone says it is not tied', async () => {
  const a = await out('get_health_center_cost_report', { ccn: '221926' });
  assert.equal(a.health_center, undefined);
  assert.ok(a.reports.every((r) => r.tie === 'not_tied' && r.health_center === undefined));
});

test('get_health_center_cost_report: refuses what it cannot answer, plainly', async () => {
  assert.match(await refused('get_health_center_cost_report', {}), /give health_center/);
  assert.match(await refused('get_health_center_cost_report', { health_center: '010480', ccn: '411801' }), /not both/);
  assert.match(await refused('get_health_center_cost_report', { ccn: '41180' }), /six digits/);
  assert.match(await refused('get_health_center_cost_report', { health_center: '010120' }), /no Medicare cost report is tied/);
  assert.match(await refused('get_health_center_cost_report', { health_center: '010480', year: 2001 }), /fiscal years end in/);
  assert.match(await refused('get_health_center_cost_report', { health_center: '010480', group: 'totals' }), /group must be one of/);
});

test('state_medicaid_health_center_payment: a field not confirmed gives no value, and a state not read says so', async () => {
  const ri = await out('state_medicaid_health_center_payment', { state: 'ri' });
  assert.equal(ri.state, 'RI');
  assert.equal(ri.fields.length, 7);
  for (const f of ri.fields) {
    assert.equal(f.status, 'not_confirmed');
    assert.equal(f.value, undefined);
    assert.equal(f.quote, undefined);
    assert.ok(f.why.length > 0 && f.means.length > 0);
  }
  assert.equal(ri.confirmed, '0 of 7 fields');
  const ct = await out('state_medicaid_health_center_payment', { state: 'CT' });
  assert.equal(ct.status, 'not_read_yet');
  assert.match(ct.note, /States read so far: MA, RI/);
  assert.match(await refused('state_medicaid_health_center_payment', {}), /state is required/);
  assert.match(await refused('state_medicaid_health_center_payment', { state: 'Rhode Island' }), /two-letter/);
});

test('the shapes refuse a file that is not what they expect', () => {
  assert.throws(() => shapeMedicareRate({ rates: [{ calendar_year: '2027', base_rate_usd: '1', quote: 'two' }], area_factors: [], fee_schedule: [] }), /not in the shape/);
  assert.throws(() => shapeCostReports({ columns: ['ccn'], reports: [], measures: [] }), /not in the shape/);
  assert.throws(() => shapeMedicaid({ states: { RI: [{ status: 'probably' }] } }), /not in the shape/);
});

test('a Medicare file that cannot be read stops only its own tool', async () => {
  const failing = { hc: { medicareRate: async () => { throw new Error('404'); }, costReports: async () => ({ value: null, problem: '404' }) } };
  const [rate, reports] = MEDICARE_TOOLS;
  await assert.rejects(rate.run(failing, {}), /Medicare's rate could not be read just now/);
  await assert.rejects(reports.run(failing, { ccn: '411801' }), /cost reports could not be read just now/);
  assert.equal((await call('find_laws', { state: 'RI' })).isError, false);
});

test('about_the_data names the Medicare and Medicaid tools and what is held', async () => {
  const a = await out('about_the_data');
  const m = a.medicare_and_medicaid;
  assert.deepEqual(m.rate_years, [2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027]);
  assert.equal(m.cost_reports.reports, 27);
  assert.deepEqual(m.medicaid_states_read, ['MA', 'RI']);
  assert.match(m.tools, /state_medicaid_health_center_payment/);
});

test('a Medicare file that cannot be read is counted as tables unreachable, not as a mistake', async () => {
  const { describeRequest } = await import('../src/usage.js');
  const { HC_FILES } = await import('../src/health-centers.js');
  const { makeTables } = await import('../src/tables.js');
  const { readFile } = await import('node:fs/promises');
  const SOURCE = 'https://clinx.org/data/';
  const DATA = fileURLToPath(new URL('./data/', import.meta.url));
  const fetcher = async (url) => {
    const name = String(url).slice(SOURCE.length);
    if (name === HC_FILES.medicareRate || name === HC_FILES.medicaid) return { ok: false, status: 404 };
    try {
      const file = JSON.parse(await readFile(`${DATA}${name}`, 'utf8'));
      return { ok: true, status: 200, json: async () => file };
    } catch {
      return { ok: false, status: 404 };
    }
  };
  const down = makeTables({ source: SOURCE, fetcher, now: () => Date.parse('2026-12-01T12:00:00Z') });
  for (const [name, args, said] of [['medicare_health_center_rate', {}, /Medicare's rate could not be read just now/], ['state_medicaid_health_center_payment', { state: 'RI' }, /could not be read just now/]]) {
    const message = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } };
    const reply = await handle(message, down);
    assert.match(reply.result.content[0].text, said, name);
    assert.equal(describeRequest(message, reply).outcome, 'tables unreachable', name);
  }
});
