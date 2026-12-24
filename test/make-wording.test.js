// The script that writes the words of the laws and bills in one file: what it leaves out of a saved page,
// what it keeps of a long text, and one small run from its inputs to the file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean, dayOfVersion, isCodePage, namesSection, numberKey, onlyInSummary, partsAround, sectionNumber, unreadable, versionOf, withoutRuns } from '../scripts/wording-text.mjs';
import { disagreements } from '../scripts/check-tables.mjs';
import { shapeTexts } from '../src/wording.js';

test('menus, page headers, page numbers and line numbers go; the words of the text stay as they are', () => {
  assert.equal(clean('except there shall be no right to bring a Page 3 of 4 CODING: Words in struck through type are deletions from existing law; words underscored are additions. HB NO. 548 ENROLLED private action', 'LA'),
    'except there shall be no right to bring a private action');
  assert.equal(clean('[ClinX] saved on a day\nHome Menu STATE OF NEW YORK A bill on  drugs Go to top Sitemap', 'NY'), 'STATE OF NEW YORK A bill on drugs');
  assert.equal(clean('Contents START the words END more', 'ZZ', { starts: 'START', ends: 'END' }), 'START the words');
  // The start of a statute page is told from a section that a bill enacts, which is not a page's beginning.
  assert.equal(clean('Menu Chapter 401 §1729 §1728. Prescription drug report SECTION HISTORY', 'ME'), '§1728. Prescription drug report');
  assert.match(clean('Sec. 1. A first rule. Sec. 3. 24-A MRSA §4349-A is enacted to read: §4349-A. Practices prohibited', 'ME'), /^Sec\. 1\. A first rule\./);
  assert.match(clean('Sec. 2. A second rule. 71-7438. Sec. 3. Any manufacturer', 'NE'), /^Sec\. 2\./);
  assert.equal(withoutRuns('a rule 1 2 3 4 5 6 7 8 9 10 on drugs'), 'a rule on drugs');
  assert.equal(withoutRuns('doses of 5 10 15 20 25 30 35 40 45 units'), 'doses of 5 10 15 20 25 30 35 40 45 units', 'numbers that do not count up by one are the text\'s own');
  assert.equal(unreadable('%PDF \u0000\u0001'), true);
  assert.equal(unreadable('A covered entity may bring a civil action against a manufacturer for a violation of this chapter in any court.'), false);
});

test('a page header or footer inside a sentence goes, and the sentence reads on', () => {
  for (const [place, raw, words] of [
    ['IA', 'a contract pharmacy House File 423, p. 4 based on any criteria', 'a contract pharmacy based on any criteria'],
    ['AL', 'shall not Page 12 SB227 reimburse a pharmacy', 'shall not reimburse a pharmacy'],
    ['GA', 'a pharmacy S. B. 313 -7- SB 313/ AP benefits manager', 'a pharmacy benefits manager'],
    ['WV', 'no right to bring Enr CS for SB 325 a private cause of action', 'no right to bring a private cause of action'],
    ['NM', 'a covered STBTC/SB 51 Page 3 entity', 'a covered entity'],
    ['UT', 'reimburses a pharmacy for - 11 - S.B. 138 Enrolled Copy a drug', 'reimburses a pharmacy for a drug'],
    ['MS', 'the Centers for Medicare and ~ OFFICIAL ~ 24/HR26/R1159SG PAGE 5 (RF\\KW) Medicaid Services', 'the Centers for Medicare and Medicaid Services'],
    ['KY', 'UNOFFICIAL COPY 25 RS SB 14/GA AN ACT relating to drugs', 'AN ACT relating to drugs'],
    ['AR', 'participate in networks; and 04-15-2021 11:26:49 ANS395 As Engrossed: H4/15/21 HB1881 (E) Charging more', 'participate in networks; and (E) Charging more'],
    ['AR', 'to implement this subchapter. APPROVED: 2/13/25 4 01-30-2025 11:25:38 JMB134', 'to implement this subchapter. APPROVED: 2/13/25'],
    ['NY', 'STATE OF NEW YORK such limi- EXPLANATION--Matter in italics (underscored) is new; matter in brackets [ ] is old law to be omitted. LBD03887-02-5 A. 6222 2 tations', 'STATE OF NEW YORK such limi- tations'],
  ]) assert.equal(clean(raw, place), words, place);
  // The title of an act and the day it was approved are its own words; a summary printed with a bill is not.
  assert.equal(clean('Menu CHAPTER 319 An Act to amend the Code. [H 1162] Approved April 11, 2022 Be it enacted by the General Assembly of Virginia: 1.', 'VA'), 'CHAPTER 319 An Act to amend the Code. [H 1162] Approved April 11, 2022 Be it enacted by the General Assembly of Virginia: 1.');
  assert.equal(clean('THE SENATE S.B. NO. 1280 This Act shall take effect upon its approval. Report Title: Consumer Protection Description: Prohibits limits.', 'HI'), 'THE SENATE S.B. NO. 1280 This Act shall take effect upon its approval.');
  // West Virginia: an act keeps its title, and a page of the code loses the site's menu.
  assert.equal(clean('Menu WEST VIRGINIA LEGISLATURE 2025 REGULAR SESSION A BILL ARTICLE 5. PHARMACISTS. §30-5-7. Rules. (a) A rule. Bill Status | Bill Tracking | Jobs', 'WV'), 'WEST VIRGINIA LEGISLATURE 2025 REGULAR SESSION A BILL ARTICLE 5. PHARMACISTS. §30-5-7. Rules. (a) A rule.');
  assert.equal(clean('West Virginia Code | §60A-8-6a Menu ARTICLE 8. WHOLESALE DRUGS. §60A-8-6a. Distribution. (a) Definitions. Previous§60A-8-6. Other', 'WV'), '§60A-8-6a. Distribution. (a) Definitions.');
  // Another state's words that only look like a footer stay.
  assert.equal(clean('see House File 423, p. 4 of the journal', 'OH'), 'see House File 423, p. 4 of the journal');
});

test('the summary a legislature prints with a bill goes, and the bill\'s own words stay', () => {
  for (const [place, raw, words] of [
    ['CA', 'SB-786 Drug pricing. [ Filed October 07, 2023. ] LEGISLATIVE COUNSEL\'S DIGEST SB 786, Portantino. Existing law governs. Local Program: no BILL TEXT THE PEOPLE OF THE STATE OF CALIFORNIA DO ENACT AS FOLLOWS: SECTION 1.', 'SB-786 Drug pricing. [ Filed October 07, 2023. ] THE PEOPLE OF THE STATE OF CALIFORNIA DO ENACT AS FOLLOWS: SECTION 1.'],
    ['IA', 'a 340B drug to a pharmacy. EXPLANATION The inclusion of this explanation does not constitute agreement with the explanation’s substance. This bill relates to drugs.', 'a 340B drug to a pharmacy.'],
    ['ME', 'a violation of this section. SUMMARY This bill prohibits a carrier from paying less.', 'a violation of this section.'],
    ['NH', 'SPONSORS: Sen. A ANALYSIS This bill sets reports. Matter added appears in bold. STATE OF NEW HAMPSHIRE In the Year of Our Lord', 'SPONSORS: Sen. A STATE OF NEW HAMPSHIRE In the Year of Our Lord'],
    ['NJ', 'District 19 SYNOPSIS Requires services. CURRENT VERSION OF TEXT Introduced. An Act concerning drugs. Be It Enacted. STATEMENT This bill requires services.', 'District 19 An Act concerning drugs. Be It Enacted.'],
    ['OR', '(Presession filed.) SUMMARY The following summary is not prepared by the sponsors of the measure. Tells makers. A BILL FOR AN ACT Relating to drugs', '(Presession filed.) A BILL FOR AN ACT Relating to drugs'],
    ['RI', 'shall take effect upon passage. EXPLANATION BY THE LEGISLATIVE COUNCIL OF AN ACT RELATING TO BUSINESSES This act would prohibit limits.', 'shall take effect upon passage.'],
    ['VT', 'Subject: Health Statement of purpose of bill as introduced: This bill proposes to prohibit limits. An act relating to drug costs It is hereby enacted', 'Subject: Health An act relating to drug costs It is hereby enacted'],
    ['WV', 'a pharmacy or pharmacist. NOTE: The purpose of this bill is to change the duties.', 'a pharmacy or pharmacist.'],
    // A heading whose end is not found, and the same heading in another state, take nothing with them.
    ['OR', 'SUMMARY The following summary is not prepared by the sponsors of the measure. Tells makers.', 'SUMMARY The following summary is not prepared by the sponsors of the measure. Tells makers.'],
    ['OH', 'a pharmacy. SUMMARY This bill prohibits limits.', 'a pharmacy. SUMMARY This bill prohibits limits.'],
  ]) assert.equal(clean(raw, place), words, place);
  const analysis = 'AN ACT to amend 632. Analysis by the Legislative Reference Bureau The bill protects 340B entities. The people of the state of Wisconsin, represented in senate and assembly, do enact as follows: SECTION 1.';
  assert.equal(onlyInSummary(analysis, 'WI'), true);
  assert.equal(onlyInSummary(`${analysis} A 340B entity`, 'WI'), false);
  assert.equal(onlyInSummary(analysis, 'OH'), false);
});

test('the numbers Wisconsin prints before its lines go with the mark that counts them', () => {
  assert.equal(clean('2025 ASSEMBLY BILL 62 AB62,1,3 1 An Act to repeal 49.45 (18) (ag); to 2 amend 49.45 (3) 7., 15.735; making an 3 appropriation, and 8 more.', 'WI'), '2025 ASSEMBLY BILL 62 An Act to repeal 49.45 (18) (ag); to amend 49.45 (3) 7., 15.735; making an appropriation, and 8 more.');
  assert.equal(clean('An Act as follows: AB173,1 1 Section 1 . 40.51 (8) is amended to read: AB173,2,3 2 40.51 (8) A plan under sub. (6) 3 shall comply.', 'WI'), 'An Act as follows: Section 1 . 40.51 (8) is amended to read: 40.51 (8) A plan under sub. (6) shall comply.');
  // A line number that is missing: nothing is guessed at.
  assert.equal(clean('An Act SB50,1,3 1 to repeal 2 a rule within 30 days', 'WI'), 'An Act SB50,1,3 1 to repeal 2 a rule within 30 days');
  assert.equal(clean('An Act SB50,1,2 1 to repeal 2 a rule', 'OH'), 'An Act SB50,1,2 1 to repeal 2 a rule');
});

test('the page of a code is told from the page of an act', () => {
  for (const url of ['https://www.azleg.gov/ars/20/03343.htm', 'https://sdlegislature.gov/api/Statutes/58-29E-15.html', 'https://delcode.delaware.gov/title18/c033a/']) assert.ok(isCodePage(url), url);
  for (const url of ['https://billstatus.ls.state.ms.us/documents/2024/html/HB/0700-0799/HB0728SG.htm', 'https://legis.la.gov/Legis/ViewDocument.aspx?d=1333333', undefined]) assert.ok(!isCodePage(url), url);
});

test('the three files that say what a law holds agree, or the check names where they do not', () => {
  const law = (law_id, more = {}) => ({ law_id, who_can_act: { clinic_can_sue: 'yes', pharmacy_can_sue: '', agency: 'Attorney General | Board of Pharmacy', penalty: 'Up to $5', ...more } });
  const shown = (law_id, more = {}) => ({ law_id, clinic_may_sue: 'yes', pharmacy_may_sue: 'not said', agencies: [{ name: 'Attorney General' }, { name: 'Board of Pharmacy' }], amounts: ['Up to $5.'], ...more });
  const laws = { dataset_version: '1.2.0', laws: [law('a'), law('b')] };
  const texts = { laws_version: '1.2.0' };
  assert.deepEqual(disagreements({ laws, texts, broken: { laws: [shown('a'), shown('b')] } }), []);
  assert.deepEqual(disagreements({ laws, texts: { laws_version: '1.1.0' }, broken: { laws: [shown('a', { clinic_may_sue: 'no' }), shown('c', {})] } }), [
    '340b-wording.json was made from laws 1.1.0; 340b-state-laws.json is 1.2.0',
    'c: in 340b-when-broken.json and not in the table of laws',
    'a: whether a clinic may sue is "no" in 340b-when-broken.json and "yes" in the table',
    'b: not in 340b-when-broken.json',
  ]);
  assert.equal(disagreements({ laws, texts, broken: { laws: [shown('a', { agencies: [], amounts: [] }), shown('b')] } }).length, 2);
});

test('of a long text the section that names 340B is kept with the sections beside it, and no more', () => {
  const filler = (n) => `Section ${n}. ${'Roads and bridges are kept in good repair by the department. '.repeat(120)}`;
  const text = [filler(1), filler(2), 'Section 3. A 340B covered entity may bring an action. ', filler(4), filler(5)].join(' ').replace(/ +/g, ' ');
  const parts = partsAround(text);
  assert.equal(parts.length, 1);
  assert.match(parts[0], /A 340B covered entity may bring an action\./);
  assert.ok(!parts[0].includes('Section 1.') && !parts[0].includes('Section 5.'));
  assert.ok(parts[0].length < 8000);
  assert.deepEqual(partsAround('Nothing here.'), []);
  assert.equal(partsAround(text, [10]).length, 2, 'a place that is quoted elsewhere is kept too');
});

test('the version and the day of a text come from the legislature\'s own name for it, and are not guessed', () => {
  const bill = { stage: 'Introduced', introduced_date: '2026-01-05' };
  const law = { stage: 'Became law', stage_date: '2026-03-25', introduced_date: '2026-01-05' };
  assert.equal(versionOf('Introduced', bill), 'introduced');
  assert.equal(versionOf('Second Substitute Bill', bill), 'amended');
  assert.equal(versionOf('Enrolled', law), 'enrolled');
  assert.equal(versionOf('Slip Law', law), 'law');
  assert.equal(versionOf('Printer\'s No. PN3953', bill), 'not said');
  assert.equal(versionOf('Current/Final', { stage: 'Passed the Senate' }), 'not said');
  assert.equal(versionOf('Bill Text', { stage: 'Passed the legislature' }), 'not said');
  assert.deepEqual(dayOfVersion('introduced', 'Introduced', bill), ['2026-01-05', 'the day the bill was introduced']);
  assert.deepEqual(dayOfVersion('enrolled', 'Enrolled', law), ['2026-03-25', 'the day the bill became law']);
  assert.equal(dayOfVersion('amended', 'Second Substitute Bill', law)[0], '');
  assert.equal(numberKey('S 0114 Substitute A'), numberKey('SB 114'));
  assert.notEqual(numberKey('HB 114'), numberKey('SB 114'));
});

test('a section of a code is found where a law\'s row gives only its number, and never by the start of a longer number', () => {
  assert.deepEqual(['NMSA 1978, 59A-16-30', 'Ala. Admin. Code 482-1-164-.05', '24-A M.R.S. 7757', 'R.C. 5167.01(A), (J) and (W)', 'Miss. Code 75-24-9 (as HB 1123 of 2023 printed it)', 'Arkansas Insurance Department Rule 123', '18 V.S.A. 7', 'Act 205 of 1974, sections 7 to 13'].map(sectionNumber),
    ['59A-16-30', '482-1-164-.05', '7757', '5167.01', '75-24-9', 'Rule 123', '', '']);
  assert.ok(namesSection('Section 59A-16-30 gives a person a suit for damages.', 'NMSA 1978, 59A-16-30'));
  assert.ok(namesSection('Suspend a provider (Cal. Welf. & Inst. Code 14123(a)(1)).', 'Cal. Welf. & Inst. Code 14123'));
  assert.ok(!namesSection('A fine (Cal. Welf. & Inst. Code 14123.2).', 'Cal. Welf. & Inst. Code 14123'));
  assert.ok(!namesSection('NMSA 1978, 59A-1-18', 'NMSA 1978, 59A-1-1'));
  assert.ok(namesSection('A fine of $50 (18 V.S.A. 7).', '18 V.S.A. 7') && !namesSection('Section 7 of the act.', '18 V.S.A. 7'));
});

test('one run: a law, the bill it was, twins, a section of a code, a long budget and a text that is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'wording-'));
  try {
    const put = (name, words) => { const path = join(root, name); mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, typeof words === 'string' ? words : JSON.stringify(words)); return path; };
    const act = 'A covered entity may bring a civil action against a manufacturer that denies a 340B drug to its contract pharmacy in this state.';
    const lawTexts = join(root, 'laws-of');
    put('laws-of/sources/act.txt', act);
    put('laws-of/sources/first.txt', 'A person who is harmed may ask a court for an order to stop.');
    put('laws-of/sources/code.txt', 'Nothing in this chapter gives a private right of action to any person who is harmed by a breach of it, in any court of this state.');
    put('laws-of/laws/code-sections.csv', 'state,section,text,url,read_on\nVT,"9 V.S.A. 1, as amended",sources/first.txt,https://example.org/code,2026-12-20\nVT,18 V.S.A. 9501,sources/code.txt,https://example.org/named,2026-12-20\nVT,18 V.S.A. 9502,sources/code.txt,https://example.org/itself,2026-12-20\nVT,18 V.S.A. 9503,sources/code.txt,https://example.org/not-named,2026-12-20\n');
    const laws = put('laws.json', { dataset_version: '9.9.9', laws: [
      { law_id: 'vt-2026-h1', state: 'VT', act: 'Act 1', bill: 'H 1', citation: '18 V.S.A. 9502', session_year: 2026, signed_date: '2026-05-01', source_text: 'sources/act.txt', source_url: 'https://example.org/act', who_can_act: { sue_text: 'sources/first.txt', open_point: 'The rule is section 9502; section 9501 gives no suit.' } },
      { law_id: 'zz-2020-x', state: 'ZZ', act: 'Act 2', session_year: 2020, source_text: 'sources/gone.txt' },
    ] });
    const bill = (bill_id, number, more = {}) => ({ bill_id, jurisdiction: 'VT', bill: number, role: 'main', stage: 'Introduced', stage_date: '2026-01-06', introduced_date: '2026-01-06', text_version: 'As Introduced', text_url: `https://example.org/${bill_id}`, ...more });
    const bills = put('bills.json', { retrieved: '2026-12-23', bills: [
      bill('vt-h1', 'H 1', { stage: 'Became law', stage_date: '2026-05-01', text_version: 'As Enacted' }), bill('vt-h2', 'H 2'), bill('vt-s2', 'S 2'), bill('vt-h9', 'H 9', { role: 'part' }), bill('vt-h10', 'H 10'), bill('vt-h11', 'H 11', { role: 'part' }), bill('vt-h12', 'H 12', { role: 'part' }),
    ] });
    put('texts/vt-h1.txt', act);
    put('texts/vt-h2.txt', `${act} This one is a bill.`);
    put('texts/vt-s2.txt', `${act}\nThis one is a bill.`);
    put('texts/vt-h9.txt', `${'Money is given to the roads of the state for the year. '.repeat(900)}Sec. 40. A 340B pharmacy is paid the same. ${'Money is given to the schools of the state. '.repeat(900)}`);
    // The same section on 340B in a budget about other things, and a budget that names the program by its section of federal law.
    put('texts/vt-h11.txt', `${'Money is given to the parks of the state for the year. '.repeat(900)}Sec. 40. A 340B pharmacy is paid the same. ${'Money is given to the schools of the state. '.repeat(900)}`);
    put('texts/vt-h12.txt', `${'Money is given to the parks of the state for the year. '.repeat(900)}Sec. 41. A price under 42 U.S.C. 256b stays the same. ${'Money is given to the schools of the state. '.repeat(900)}`);
    const out = join(root, 'out.json');
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/make-wording.mjs', import.meta.url)), '--bills', bills, '--texts', join(root, 'texts'), '--laws', laws, '--law-texts', lawTexts, '--out', out], { stdio: 'pipe' });
    const file = JSON.parse(readFileSync(out, 'utf8'));
    const held = shapeTexts(file);
    assert.equal(file.laws_version, '9.9.9');
    assert.equal(file.bills_since, '2026');
    assert.deepEqual(file.not_held.map((one) => [one.id, one.of, one.state, one.why]), [['zz-2020-x', 'law', 'ZZ', 'no text was saved'], ['vt-h10', 'bill', 'VT', 'no text was saved']]);
    assert.equal(held.byId.get('vt-2026-h1')[0].code_page, undefined, 'the page of an act keeps the day of the act');
    const [law] = held.byId.get('vt-2026-h1');
    assert.deepEqual([law.whole, law.parts, law.version, law.version_day], [true, [act], 'law', '2026-05-01']);
    assert.equal(held.byId.get('vt-h1')[0].law_id, 'vt-2026-h1');
    assert.deepEqual(held.byId.get('vt-h2')[0].same_text_as.map((twin) => [twin.id, twin.url]), [['vt-s2', 'https://example.org/vt-s2']], 'each number keeps its own link');
    assert.equal(held.byId.get('vt-h9')[0].same_text_as, undefined, 'two budgets with one section alike are two texts');
    assert.equal(held.byId.get('vt-h11')[0].id, 'vt-h11');
    assert.ok(held.byId.get('vt-h12')[0].parts.join(' ').includes('A price under 42 U.S.C. 256b stays the same.'));
    assert.equal(held.byId.get('vt-s2')[0].id, 'vt-h2');
    // Held: the section a passage is quoted from, and one the row names by its number. Not held: the law itself again, and one that no row names.
    assert.deepEqual(held.byId.get('vt 9 v.s.a. 1, as amended')[0].for_laws, ['vt-2026-h1']);
    assert.deepEqual(held.byId.get('vt 18 v.s.a. 9501')[0].for_laws, ['vt-2026-h1']);
    assert.ok(!held.byId.has('vt 18 v.s.a. 9502') && !held.byId.has('vt 18 v.s.a. 9503'));
    const [budget] = held.byId.get('vt-h9');
    assert.equal(budget.whole, false);
    assert.ok(budget.words_held < budget.words / 2 && budget.parts.join(' ').includes('A 340B pharmacy is paid the same.'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
