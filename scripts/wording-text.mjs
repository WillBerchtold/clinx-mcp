// Turning a saved text into the words the wording search holds.
//
// In plain words: the official text of a bill or a law is saved from a web page or a PDF, so the saved
// words also hold things that are not the text: a site's menus, the header and number of every page, the
// numbers down the margin. A sentence that runs over the foot of a page is then broken by them, and a
// search for it finds nothing. These functions leave those things out and change nothing else: no word of
// the text itself is corrected, added or put in another order. Where a page was scanned, a misread
// letter stays as it was read.
//
// A long act or a budget may name 340B in a line or two among hundreds of pages. Of such a text only the
// parts that name 340B are kept, each with the sections around it (`partsAround`).

/** Where the text begins and ends on a page that prints a menu around it, by place. The first pair that fits is used. */
const BOUNDS = {
  DE: [[/TITLE \d+ Insurance Code Insurance/, /Delaware General Assembly Judicial/]],
  FL: [[/(?:Florida Senate - \d{4} |F L O R I D A H O U S E O F )/, null]],
  HI: [[/HOUSE OF REPRESENTATIVES H\.B\. NO\.|THE SENATE S\.B\. NO\.|(?<=X-NONE X-NONE )/, /Report Title ?:|The summary description of legislation appearing on this page/]],
  IL: [[/(?:Public Act \d+-\d+ [HS]B\d+ Enrolled LRB\w+ \d+ [A-Z]+ \d+ b )?AN ACT concerning/, /Effective Date: \d+\/\d+\/\d{4} Footer|Footer Disclaimer This site/]],
  KS: [[/(?:\{?As Amended by (?:Senate|House) Committee(?: of the Whole)?\}? )*Session of \d{4}/, /search keyboard_arrow_up/]],
  MD: [[/(?<=PreviousNext )§/, /PreviousNext Validation/]],
  ME: [[/(?<=§\d[\w-]* )§\d+[\w-]*\. [A-Z]/, /SECTION HISTORY|The Revisor's Office cannot provide/]],
  MN: [[/(?<=c \d+ (?:art \d+ )?s \d+ )\d+[A-Z]\.\d+ [A-Z0-9]/, /Official Publication of the State of Minnesota/]],
  MO: [[/(?<=• )Effective - /, /(?:Copyright )?©Missouri Legislature|---- end of effective|View Chapter \d+/]],
  MT: [[/(?<=Montana Code Annotated \d{4} )TITLE/, /Disclaimer: The Internet version/]],
  NE: [[/\d+-\d+\. [A-Z][a-z]+[ ;]/, /View Statute [\d-]+ Chapter/]],
  NY: [[/STATE OF NEW YORK/, /Go to top Sitemap/]],
  OH: [[/Section [\d.]+ \| /, /Available Versions of this Section/]],
  PA: [[/PRINTER'S NO\./, null]],
  VA: [[/(?:CHAPTER \d+ )?An Act to [a-z]/, null]],
  WI: [[/\d{4} (?:ASSEMBLY|SENATE) BILL \d+|An Act to|AN ACT to/, /Down Down \/|true proposaltext/]],
  WV: [[/(?:HB|SB|House Bill|Senate Bill) \d+ (?:Text|History)? ?(?:Introduced Version|Enrolled|Committee Substitute|Engrossed)|WEST VIRGINIA LEGISLATURE/, /Bill Status \| Bill Tracking/], [/(?<=ARTICLE \d+\w*\. [^§]{0,200})§\d+\w*-\d+\w*-\d+\w*\. /, /Previous§|Next§|Bill History For §/]],
};

/** What a page prints at its head and foot, by place. */
const PAGE_LINES = {
  AL: [/\bPage \d+ SB227\b(?: SB227 ENROLLED,)?/g, /\bSB227 Page \d+\b/g],
  AR: [/(?<=APPROVED: \d+\/\d+\/\d+ )(?:\d+ )?\d\d-\d\d-\d{4} \d+:\d+:\d+ [A-Z]{3}\d+/g, /(?:\*[A-Z]{3}\d+\* )?\b(?:\d{1,2} )?\d\d-\d\d-\d{4} \d+:\d\d:\d\d [A-Z]{3}\d+(?: As Engrossed: [HS]\S+(?: [HS]\d\S*)* [HS]B\d+)?/g, /\b\d+ (?:\d+ )?\d\d\/\d\d\/\d{4} \d+:\d+:\d+ [AP]M [A-Z]{3}\d+(?: [HS]B\d+)?/g, /\b(?:As Engrossed: [HS]\S+(?: [HS]\S+)* )?[HS]B\d+ \d+ \d\d-\d\d-\d{4} \d+:\d+:\d+ [A-Z]{3}\d+/g, /\b\d+ \d\d-\d\d-\d{4} \d+:\d+:\d+ [A-Z]{3}\d+/g],
  CO: [/\bBill Summary (?=.{0,200}\(Note: ).*?(?=Be it enacted by the General Assembly)/g, /(?<= )-\d+- \d{3,4}(?= |$)/g, /\bPAGE \d+-(?:SENATE|HOUSE) BILL \d+-\d+/g, /\b\d{4} Consumer and Commercial Transactions Ch\. \d+/g, /\bCh\. \d+ (?:Consumer and Commercial Transactions|Insurance) \d{4}/g, /\b\d{4} Insurance Ch\. \d+/g],
  CT: [/\b(?:Substitute House Bill No\. \d+ )?Public Act No\. \d+-\d+ \d+ of \d+/g, /\bSubstitute House Bill No\. 6669 (?=[a-z])/g],
  FL: [/\bPage \d+ of \d+ CODING: Words stricken are deletions; words underlined are additions\. \S+(?: F L O R I D A (?:[A-Z] )*[A-Z] (?:CS\/)*[HS]B \d+,? ?(?:Engrossed \d )?\d{4})?/g],
  GA: [/\bS\. B\. 313 -\d+- SB 313\/ ?AP\b/g, /\bH\. B\. \d+ -\d+-(?: \d+ LC \d+ \d+(?:\/[A-Z]+)?)?/g, /\b\d+ SB 313\/AP\b|\bSB 313\/AP\b|\bS\. B\. 313 - \d+ -/g],
  IA: [/\bHouse File \d+, p\. \d+/g, / -\d+- LSB \w+ \(\d+\) \d+ \S+ \d+\/ ?\d+/g],
  IL: [/\b\d+[HS]B\d+[hs]am\d+ - \d+ - LRB\w+ \d+ [A-Z]+ \d+ [a-z]\b/g, /\b(?:Public Act \d+-\d+ )?(?:SB|HB)\d+(?: (?:Enrolled|Engrossed|[A-Z]\w*))? - \d+ - LRB\w+ \d+ [A-Z]+ \d+ [a-z]\b/g, /\bPublic Act \d+-\d+ [HS]B\d+ Enrolled LRB\w+ \d+ [A-Z]+ \d+ b\b/g],
  IN: [/\b[HS]EA \d+ — (?:Concur|CC \d+|Concur\+?)(?: \d+)?/g],
  KY: [/^UNOFFICIAL COPY \d+ RS \S+ \S+(?= AN ACT)/, /\bLegislative Research Commission PDF Version \d+ ACTS OF THE GENERAL ASSEMBLY\b/g, /(?<=\S )CHAPTER 70 \d+(?= )/g, /\bSB\d+\.\d+ - \d+ - XXXX \S+ \S+ [AP]M \w+(?: UNOFFICIAL COPY \d+ RS \S+ \S+(?: 1(?= [a-z]))?)?/g, /\bPage \d+ of \d+ XXXX \S+ \S+ [AP]M Jacketed(?: UNOFFICIAL COPY \d+ RS BR \d+)?/g, /\bUNOFFICIAL COPY \d+ RS \S+(?: \S+)? Page \d+ of \d+ \S+/g],
  LA: [/\bPage \d+ of \d+ CODING: Words in struck through type are deletions from existing law; words underscored are additions\.(?: [HS]B NO\. \d+ (?:ENROLLED|ORIGINAL|ENGROSSED|REENGROSSED))?/g, /\bPage \d+ of \d+ HLS \S+ ORIGINAL H[RB] NO\. \d+/g],
  ME: [/\bPage \d+ - \d+LR\d+\(\d+\)/g],
  MO: [/\b(?:C?CS |HS )?(?:SS |SCS |HCS |HB |SB )+(?:Nos?\. )?\d+(?: & \d+)*(?: \d{1,2})(?= [a-z(])/g],
  MS: [/(?:\b[HS]\. B\. No\. \d+ \S+ )?~ OFFICIAL ~ \S+ ST: .{0,300}$/g, /~ OFFICIAL ~ (?:G\d\/\d )?\d+\/HR\d+\/R\d+\S* (?:PAGE \d+ )?\(\S+\)/g, /\b[HS]\. B\. No\. \d+ \S+ (?:PAGE \d+(?: \(\S+\))? )?/g, /\bST: [A-Z].{0,200}?(?=SECTION|\()/g],
  MT: [/\bLegislature \d{4} [HS]B \d+\.\d+(?= )/g, /- \d+ - Authorized Print Version – [HS]B \d+ \w+(?: \d+(?:st|nd|rd|th) Legislature \d{4} [HS]B \d+)?/g],
  NC: [/\bPage \d+ (?:Session Law \d+-\d+ (?:Senate|House) Bill \d+|(?:Senate|House) Bill \d+-\w+ Edition)/g, /\b(?:Senate|House) Bill \d+ Session Law \d+-\d+ Page \d+/g, /\b(?:Senate|House) Bill \d+-\w+ Edition Page \d+/g, /\bGeneral Assembly Of North Carolina Session \d{4}\b/g],
  NE: [/ -\d+- LB\d+ LB\d+ \d{4} \d{4}(?= )/g, / -\d+-$/g],
  NH: [/\b[HS]B \d+(?:-[A-Z]+)* - AS [A-Z ]+ - Page \d+ -/g],
  NM: [/(?<= )[A-Z]+(?:\/[A-Z]+)*\/[HS]B \d+(?:\/a)? Page \d+\b/g],
  ND: [/\b[HS]\. B\. NO\. \d+ - PAGE \d+/g],
  NV: [/ ?- (?:82nd|83rd) Session \(\d{4}\)|– \d+ – /g],
  NY: [/\bEXPLANATION--Matter in italics \(underscored\) is new; matter in brackets \[ \] is old law to be omitted\. (?:LBD\S+ )?(?:[AS]\. \d+(?:--[A-Z])? \d+ )?/g, /\b[AS]\. \d{3,5}(?:--[A-Z])? \d+ (?=[a-z])/g],
  OK: [/\bENR\. [HS]\. B\. NO\. \d+ Page \d+/g, /\b(?:HOUSE|SENATE) FLOOR VERSION - \w+ (?:BILL )?NO\. \d+ Page \d+/g, /\bReq\. No\. \d+ Page \d+/g],
  OR: [/\bEnrolled (?:House|Senate) Bill \d+ \([HS]B \d+-\w+\) Page \d+/g],
  PA: [/\b\d{5}[HS][BR]\d+PN\d+ - \d+ -/g],
  RI: [/\bLC\d+(?:\/SUB [A-Z](?:\/\d)?)? - Page \d+ of \d+/g],
  SD: [/\b[HS]B No\. \d+ Page \d+\b/g, /\bSB154 ENROLLED \d+\.\d+\.\d+ \d+\b/g],
  TN: [/ ?- \d+ - \d{6}\b/g, /\b[HS]B\d{4} \d{6} -\d+-/g, /(?<= )-\d+- \d{6}(?: [HS]B\d{4})?/g],
  UT: [/(?<= )-\d+- (?:Enrolled Copy [HS]\.B\. \d+|[HS]\.B\. \d+ Enrolled Copy)/g, /\b[HS]\.B\. \d+ Enrolled Copy(?= \S)|(?<=\. )Enrolled Copy [HS]\.B\. \d+(?= [a-z(\d])/g, / -\d+-$/g, / - \d+ - (?:Enrolled Copy )?[HS]\.B\. \d+(?: Enrolled Copy)?/g, / - \d+ - +(?=[a-z(0-9])/g],
  VT: [/\bVT LEG #\d+ v\.\d+(?: (?:No\. \d+|BILL AS \w+(?: BY \w+)?(?: AND \w+)? [HS]\.\d+) (?:\d{4} )?Page \d+ of \d+(?: \d{4})?)?/g, /\bNo\. \d+ Page \d+ of \d+ \d{4}\b/g],
  WA: [/\bp\. \d+ (?:\dSSB|E\dSSB|E?S?SB|E?S?HB|\dSHB) \d+(?:\.\w+)*|\b(?:E?\d?S?[SH]B) \d+(?:\.\w+)* p\. \d+/g],
  WV: [/\bEnr CS for [HS]B \d+\b/g],
  WY: [/\b(?:\d+ )?HB\d+ \d{4} STATE OF WYOMING \d+LSO-\d+|\b\d+ HB\d{4}\b/g],
};

/**
 * The summary a legislature prints with a bill, by place: its own heading, and the words of the text that follow it.
 * A summary printed last has no words after it. When the words after it are not found, nothing is left out.
 * Wisconsin's analysis is not here: in four of its bills the words 340B stand nowhere else in the text saved
 * (`onlyInSummary` tells which), so the search would lose them.
 */
const SUMMARIES = {
  CA: [[/LEGISLATIVE COUNSEL.S DIGEST/, /THE PEOPLE OF THE STATE OF CALIFORNIA DO ENACT AS FOLLOWS/i]],
  IA: [[/EXPLANATION The inclusion of this explanation does not constitute agreement/, null]],
  ME: [[/SUMMARY This (?:bill|amendment|resolve) /, null]],
  NH: [[/(?:AMENDED )?ANALYSIS This (?:bill|resolution) /, /STATE OF NEW HAMPSHIRE In the Year/]],
  NJ: [[/SYNOPSIS /, /An Act concerning/i], [/STATEMENT This bill /, null]],
  OR: [[/SUMMARY The following summary is not prepared by the sponsors/, /A BILL FOR AN ACT/]],
  RI: [[/EXPLANATION BY THE LEGISLATIVE COUNCIL OF AN ACT/, null]],
  VT: [[/Statement of purpose of bill as introduced:/, /An act relating to/]],
  WV: [[/NOTE: The purpose of this bill is /, null]],
};

/** On any page: "Page 3 of 12". */
const ANY_PAGE = [/\bPage \d+ of \d+\b/g];

/** Numbers down the margin that were read as one run: "1 2 3 4 5 6 7 8 …", eight or more that count up by one. */
export function withoutRuns(text) {
  return text.replace(/(?:\b\d{1,2} ){8,}(?:\d{1,2}\b)?/g, (run) => {
    const numbers = run.trim().split(' ').map(Number);
    return numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1 || n === 1) ? '' : run;
  });
}

/**
 * Wisconsin's site puts a mark before the lines of a page, "AB62,1,8" for lines 1 to 8 of page 1, and then the
 * number of each line in front of its words. The mark goes, and the numbers that count up from the one after it
 * to its last; where one of them is missing, all of them stay.
 */
export function withoutMarks(text) {
  const mark = /\b[AS]B\d+,\d+(?:,(\d{1,2}))? (\d{1,2}) /g;
  const cuts = [];
  for (const m of text.matchAll(mark)) {
    const first = Number(m[2]);
    const last = Number(m[1] ?? m[2]);
    const numbers = [];
    // From the space before the number, so that the number is seen to stand alone.
    let at = m.index + m[0].length - m[2].length - 2;
    for (let n = first; n <= last; n += 1) {
      const next = text.slice(at, at + 260).search(new RegExp(`(?<= )${n} `));
      if (next < 0) break;
      numbers.push([at + next, at + next + String(n).length + 1]);
      at += next + String(n).length;
    }
    if (numbers.length === last - first + 1) cuts.push([m.index, m.index + m[0].length - m[2].length - 1], ...numbers);
  }
  return cuts.reverse().reduce((kept, [from, to]) => `${kept.slice(0, from)}${kept.slice(to)}`, text);
}

/**
 * Whether a law's page is a section of the state's code and not the act as it was passed. A code is printed as
 * it stands on the day it is read, so words that a later act changed can stand in it.
 */
export const isCodePage = (url) => /codes_displaySection|\/ars\/|delcode\.|\/hrscurrent\/|\/statutesrules\/|StatuteText|\/statutes\/|statutes\.php|OneSection|\/bills\/mca\/|\/rsa\/|\/nrs\/|revised-code|\/api\/Statutes\/|\/\/code\./i.test(String(url ?? ''));

const spaces = (text) => text.replace(/\s+/g, ' ').trim();

/** The document properties a word processor leaves at the head of a saved page end at its last language code. */
function withoutProperties(text) {
  const at = text.slice(0, 4000).lastIndexOf('X-NONE');
  return at < 0 ? text : text.slice(at + 'X-NONE'.length);
}

/** The text between two phrases, when the first is found. `end` may be missing. */
function between(text, start, end) {
  const from = text.search(start);
  if (from < 0) return null;
  const kept = text.slice(from);
  const to = end ? kept.slice(1).search(end) : -1;
  return to < 0 ? kept : kept.slice(0, to + 1);
}

/** Whether a text kept with its printed analysis names 340B, or its section of federal law, only in that analysis. */
export function onlyInSummary(text, place) {
  if (place !== 'WI') return false;
  const names = /\b340\s?\(?B\)?\b|\b256b\b/i;
  const from = text.search(/Analysis by the Legislative Reference Bureau/);
  if (from < 0 || !names.test(text)) return false;
  const to = text.slice(from).search(/The people of the state of Wisconsin, represented in senate and assembly/);
  return !names.test(`${text.slice(0, from)} ${to < 0 ? '' : text.slice(from + to)}`);
}

/** The text without the summary printed with it. */
function withoutSummary(text, place) {
  let kept = text;
  for (const [start, end] of SUMMARIES[place] ?? []) {
    const from = kept.search(start);
    if (from < 0) continue;
    const to = end ? kept.slice(from).search(end) : kept.length - from;
    if (to > 0) kept = `${kept.slice(0, from)}${kept.slice(from + to)}`;
  }
  return kept;
}

/** The words of the text itself, on one line. `bounds` are the first words and the words after the end, when a table gives them. */
export function clean(raw, place, bounds) {
  // Lines the dataset wrote about a saved page, marked [ClinX], are not the page's words.
  let text = spaces(withoutProperties(raw.replace(/^﻿/, '').split('\n').filter((line) => !line.startsWith('[ClinX]')).join(' ')));
  if (bounds) {
    const from = text.indexOf(bounds.starts);
    const kept = from < 0 ? text : text.slice(from);
    const to = kept.indexOf(bounds.ends);
    text = to < 0 ? kept : kept.slice(0, to);
  } else {
    for (const [start, end] of BOUNDS[place] ?? []) {
      const kept = between(text, start, end);
      if (kept !== null) { text = kept; break; }
    }
  }
  text = withoutSummary(text, place);
  if (place === 'WI') text = withoutMarks(text);
  for (const line of [...(PAGE_LINES[place] ?? []), ...ANY_PAGE]) text = text.replace(line, ' ');
  return spaces(withoutRuns(spaces(text)));
}

/** True for a saved file that is not readable words, such as a picture of a page kept as code. */
export const unreadable = (text) => {
  const odd = (text.slice(0, 20000).match(/[\u0000-\u0008\u000e-\u001f\ufffd]/g) ?? []).length;
  return text.trim().length < 80 || odd > 20;
};

const NAMES_340B = /\b340\s?\(?B\)?\b/gi;
// Where a section begins: "SECTION 5.", "§ 58-51-37.", "38.2-3465. Definitions". A number that ends a
// sentence, as in "pursuant to G.S. 58-56A-1. This section", is not a beginning.
const SECTION = /(?<=[.;:”"’')\]] )(?<!\b[A-Z]\.[A-Z]\. |\bStat\. |\bSecs?\. |\bsecs?\. )(?=(?:SEC(?:TION|\.) ?\d|Sec(?:tion|\.) \d|NEW SECTION|["“]?§{1,2} ?\d|\d+[A-Za-z]?[-.:]\d[\w.:-]*\.? [A-Z]))/g;
// In characters; six or seven of them make a word.
const OWN = 9000;
const BEFORE = 2600;
const AFTER = 3900;
const JOIN = 300;

/** The start of a word at or after `at`. */
const wordStart = (text, at) => (at <= 0 ? 0 : (text.indexOf(' ', at) + 1 || text.length));

/**
 * The parts of a long text that name 340B, or that hold one of the `also` positions. Each part is the
 * section that names it (up to about 1,400 words on either side of the place, where a section is longer
 * than that), with the last 400 words or so of the section before and the first 600 of the section after.
 */
export function partsAround(text, also = []) {
  const marks = [...[...text.matchAll(NAMES_340B)].map((m) => m.index), ...also].sort((a, b) => a - b);
  const starts = [0, ...[...text.matchAll(SECTION)].map((m) => m.index), text.length];
  const spans = [];
  let own = 0;
  for (const mark of marks) {
    while (own + 1 < starts.length - 1 && starts[own + 1] <= mark) own += 1;
    const [start, end] = [starts[own], starts[own + 1]];
    const from = mark - start > OWN ? wordStart(text, mark - OWN) : Math.max(starts[Math.max(0, own - 1)], wordStart(text, start - BEFORE));
    const to = end - mark > OWN ? wordStart(text, mark + OWN) : Math.min(starts[Math.min(starts.length - 1, own + 2)], wordStart(text, end + AFTER));
    const last = spans[spans.length - 1];
    if (last && from <= last[1] + JOIN) last[1] = Math.max(last[1], to);
    else spans.push([from, to]);
  }
  return spans.map(([from, to]) => text.slice(from, to).trim());
}

export const countWords = (text) => (text.match(/[A-Za-z0-9]+/g) ?? []).length;

// ---- Which version of a text it is, and the day of it -------------------------------------------

const LAW = /slip law|session law|^sl \d|^act \d|public act|chaptered|signed act|as enacted|public law|_x\.pdf/i;
const PASSED = /enrol|enact|final version|truly agreed|passed leg|_cd\d|^current\/final/i;
const CHANGED = /engross|amend|substitut|^sub\b| sub |revised|committee|as passed|perfected|reported|edition [2-9]|third edition|_[hs]d\d|\bc\d\b/i;
const FIRST = /introduc|filed|prefil|original|edition 1|^bill$|^bill text$|_1\.pdf$/i;

/**
 * The version of a bill's text, in one of five words: introduced, amended, enrolled (passed by both chambers),
 * law, or not said, when the legislature's own name for it does not tell. The name itself is kept beside it.
 */
export function versionOf(label, bill) {
  const name = String(label ?? '').replace(/Opens in a new window/i, '').trim();
  // Passed by both chambers, by the bill's own stage. "Final" on a bill that got no further than one chamber is that chamber's last text.
  const passed = /^(Became law|Sent to|Vetoed|Passed (both|the legislature|Congress))/.test(bill.stage);
  if (LAW.test(name)) return 'law';
  if (PASSED.test(name)) return passed ? 'enrolled' : 'not said';
  if (CHANGED.test(name)) return 'amended';
  if (FIRST.test(name)) return passed && /^bill/i.test(name) ? 'not said' : 'introduced';
  // A bill that never left the chamber's first step, whose text carries only the bill's own number.
  if (bill.stage === 'Introduced' && /^[A-Z]{0,2} ?\d+$/.test(name)) return 'introduced';
  return 'not said';
}

/** The day of that version and what day it is, or nothing where the tables hold none. */
export function dayOfVersion(version, label, bill) {
  if (bill.text_date) return [bill.text_date, 'the day the legislature gives for this text'];
  const printed = String(label ?? '').match(/\((\d{2})\/(\d{2})\/(\d{4})\)/);
  if (printed) return [`${printed[3]}-${printed[1]}-${printed[2]}`, 'the day the legislature gives for this text'];
  if (version === 'introduced' && bill.introduced_date) return [bill.introduced_date, 'the day the bill was introduced'];
  if ((version === 'law' || version === 'enrolled') && bill.stage === 'Became law' && bill.stage_date) return [bill.stage_date, 'the day the bill became law'];
  return ['', 'the table holds no day for this text'];
}

/**
 * The number of a section of a code, without the name of the code: 59A-16-30 in "NMSA 1978, 59A-16-30", which
 * a list of sections prints alone. Nothing, for a section whose number is too short to tell by itself (18 V.S.A. 7).
 */
export const sectionNumber = (section) => section.replace(/ ?\(.*$/, '').match(/(?:Rule \d+|(?=[A-Z]*\d)\w+(?:(?:-\.|[-.:/])\w+)+|\d{4,}\w*)$/)?.[0] ?? '';

/** Whether these words name a section of a code: by its whole name or by its number, and not 14123.2 for 14123. */
export function namesSection(words, section) {
  return [section, sectionNumber(section)].filter(Boolean).some((name) => new RegExp(`(?<![\\w.:/-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w|[-.:/]\\w)`).test(words));
}

/** A bill's number as its chamber and its digits, so that "SB 114", "S 0114 Substitute A" and "S. 114" meet. */
export function numberKey(words) {
  const found = [...String(words).toUpperCase().matchAll(/([A-Z][A-Z.]*)\s*(\d[\d-]*)/g)].at(-1);
  if (!found) return String(words).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const letters = found[1].replace(/[^A-Z]/g, '');
  const chamber = /S[BF]?$/.test(letters) ? 'S' : /(H[BF]?|AB?)$/.test(letters) ? 'H' : letters;
  return chamber + found[2].replace(/-/g, '').replace(/^0+/, '');
}
