# Changelog

What each version changed for the people who use it. The day is the day the version was written.

## 0.7.1 (24 December 2026)

Clearer answers. The tools and what they take are the same.

- `get_notice` for the 340B rebate pilot (`fr-2026-15633`) gives the pilot's days, its drugs, the drug makers with
  an approved plan and where the court case stands, each with the day it was checked. They come from a new file,
  `rebate-pilot.json`.
- `poverty_level` gives the federal rule for health centers with its note: no sliding fee discount over 200% of the
  guideline, and a full discount at or under 100%, though a nominal fee may be collected.
- `get_bill` for H.R. 2290 says when the bill went to the President, from the daily bills table.
- `find_bills` and `get_bill` give a session's last day once it has passed and the table does not show the bill as law.
  A bill with a step after that day gets no such line.
- `reporting_states` and `state_overview` no longer say that California and Virginia have no law that requires 340B
  reports. Both do. They are in none of the groups.
- `find_notices` says what it searched when it finds nothing.
- `about_the_data` lists what ClinX has no lookup for.

## 0.7.0 (23 December 2026)

One new tool, twenty-six in all, and a wider `find_laws`. Everything that could be asked before is asked the same way.

- `find_wording` searches the words of the state laws, of the sections of state codes they lean on, and of the
  bills. It gives each passage as printed, with the text's date where one is known, how far the bill got, where the courts stand on a law, and the
  official link. A bill with the very same words as another keeps its own number and link. `topic` `lawsuits` finds every passage about going to court. With `id` and `compare_with`
  it gives what two texts share, word for word. Every answer says how much was searched, and that words an act strikes
  out can stand beside the new ones without a mark.
- `find_laws` takes `clinic_may_sue` (yes, no, not settled, not said) and gives the sentence as printed, and
  `lists_no` for the laws in which ClinX found no agency that can act on a breach, or no penalty. The second
  list says where an agency can still act, and names on its own a law whose penalty has no dollar figure. An empty
  filter is not applied, and the answer says so.
- `find_laws` with `text` also reads whom a law binds, its limits, how it is enforced and the passages quoted
  from it, and says which of them held the words.
- `find_bills` says where to look when words are not in a bill's number, title or summary.
- `get_law` and `get_bill` name the texts on contract pharmacies that share the most wording, with the longest passage, up to 70
  words of it.
- `about_the_data` says what the two new files hold. They are `340b-wording.json` and `340b-bill-family.json`.
- `scripts/make-wording.mjs` writes the first of them from the official texts, and `scripts/check-tables.mjs` stops when
  the table of laws, their words and the table of who can act do not agree.

## 0.6.0 (23 December 2026)

Four new tools, twenty-five in all, and a second address with a short list.

- `rebate_cash`, `poverty_level`, `health_center_picture` and `when_a_law_is_broken` each give a finished
  answer in a few sentences, the same numbers in a small list, and a link to the page behind it.
- `rebate_cash` asks for two monthly totals first, so each drug's 340B price can stay inside the clinic.
- `health_center_picture` finds a health center by the name HRSA prints for it, with its Inc. and short forms, or by its
  grant number, its place or a ZIP code.
- `when_a_law_is_broken` finds a law by its bill number, its act or chapter number, its place in the code or
  its short title.
- `https://clinx.org/mcp/clinic` lists five tools, those four and `medicare_health_center_rate`, in about 1,460
  tokens. `https://clinx.org/mcp` has all of them.
- `medicare_health_center_rate` also gives the rate as one sentence, in `answer`.
- `get_law` says where the courts stand on a law beside who can act on it.
- The usage counts say which of the two addresses was called. For the two tools that work out a sum they
  hold the tool's name and nothing on what was filled in.

## 0.5.0 (22 December 2026)

One new tool, twenty-one in all. The other answers come from tools that were there.

- `health_center_years` gives yearly figures of one health center, a state or the country:
  grants, insurance, dental, school and prenatal care, and medication for opioid use disorder. Its
  topic `report-changes` lists the lines of the report that cannot be compared across years, with
  HRSA's words before and after.
- `state_overview` also gives a state's rules on delivery to contract pharmacies and on what a
  340B pharmacy is paid, with their start dates, end dates and court orders, and where the
  contract pharmacies used by the state's sites are. It takes DC and the territories for these.
- `find_laws` takes `rule`: which states have a delivery rule, a payment rule, both or neither. For
  one state without the rule it gives what the table holds of that state, and says that a law not
  listed is not proof that there is none.
- `get_bill` gives H.R. 2290 section by section: what each would do, whom it reaches, when it starts.
- `get_health_center_report` says when a line it gives does not count the same thing in every year.
- `about_the_data` names the new files and the day of each.
- Ten questions are asked and answered through the real protocol in `test/ten-questions.test.js`.

## 0.4.0 (1 December 2026)

- Three tools on how Medicare and Medicaid pay health centers: `medicare_health_center_rate`,
  `get_health_center_cost_report` and `state_medicaid_health_center_payment`.

## 0.3.0 to 0.3.3 (16 November 2026)

- Five health center tools beside the 340B tools.
- An answer is sent once and held to one size. A long filed report comes in parts.
- The server names its website and its icon.

Earlier versions are in the history of this repository.
