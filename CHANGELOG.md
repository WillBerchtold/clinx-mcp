# Changelog

What each version changed for the people who use it. The day is the day the version was written.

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
