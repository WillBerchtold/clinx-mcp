// Three files say what a state's 340B law holds: the table of laws, the words of the laws, and who can act
// when one is broken. Answers read all three, so they go out together. This stops when they do not agree.
//
//   node scripts/check-tables.mjs <folder with the three files>

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const NAMES = { laws: '340b-state-laws.json', texts: '340b-wording.json', broken: '340b-when-broken.json' };
const names = (cell) => String(cell ?? '').split(' | ').map((one) => one.trim()).filter(Boolean);

/** What does not agree between the three, one line each. An empty list means that they agree. */
export function disagreements({ laws, texts, broken }) {
  const out = [];
  if (!laws.dataset_version || texts.laws_version !== laws.dataset_version) out.push(`${NAMES.texts} was made from laws ${texts.laws_version || 'without a version'}; ${NAMES.laws} is ${laws.dataset_version || 'without a version'}`);
  const page = new Map(broken.laws.map((law) => [law.law_id, law]));
  const table = new Set(laws.laws.map((law) => law.law_id));
  for (const id of page.keys()) if (!table.has(id)) out.push(`${id}: in ${NAMES.broken} and not in the table of laws`);
  for (const law of laws.laws) {
    const id = law.law_id;
    const shown = page.get(id);
    if (!shown) { out.push(`${id}: not in ${NAMES.broken}`); continue; }
    const act = law.who_can_act ?? {};
    for (const [who, there, here] of [['clinic', shown.clinic_may_sue, act.clinic_can_sue], ['pharmacy', shown.pharmacy_may_sue, act.pharmacy_can_sue]]) {
      if ((there || 'not said') !== (here || 'not said')) out.push(`${id}: whether a ${who} may sue is "${there || 'not said'}" in ${NAMES.broken} and "${here || 'not said'}" in the table`);
    }
    const agencies = [shown.agencies.map((one) => one.name), names(act.agency)];
    if (agencies[0].length !== agencies[1].length) out.push(`${id}: the agencies are ${agencies.map((list) => list.join(', ') || 'none').join(' in the one and ')} in the other`);
    if (Boolean(shown.amounts.length) !== Boolean(act.penalty)) out.push(`${id}: a penalty stands only in ${act.penalty ? 'the table' : NAMES.broken}`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2];
  if (!folder) { console.error('usage: node scripts/check-tables.mjs <folder with the three files>'); process.exit(2); }
  const [laws, texts, broken] = Object.values(NAMES).map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')));
  const found = disagreements({ laws, texts, broken });
  for (const line of found) console.error(line);
  console.log(`check-tables: ${laws.laws.length} laws, ${found.length} that do not agree.`);
  process.exit(found.length ? 1 : 0);
}
