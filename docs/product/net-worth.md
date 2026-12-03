# Net worth and portfolio value

Normative, present tense. The two wealth totals Kalkul shows, what each one
counts, and where each is used.

## Vocabulary

| UI label                | Field / code                                                   | Meaning                                                     |
| ----------------------- | -------------------------------------------------------------- | ----------------------------------------------------------- |
| Net worth               | `getNetWorth`, `snapshotNetWorth`, `YearlyProjection.netWorth` | Cash, investments and tangible assets minus every liability |
| Current portfolio value | `getInvestableNetWorth`                                        | Cash plus investments minus loans not secured by an asset   |
| FIRE portfolio          | `YearlyProjection.portfolioValue`                              | The portfolio value in a year of a projection               |
| Investable net worth    | `getInvestableNetWorth`; not a UI label                        | The portfolio value, under the name the code gives it       |
| Cash                    | `CategoryTotals.cash`                                          | The cash balance                                            |
| Investments             | `CategoryTotals.investments`                                   | Every investment balance added up                           |
| Tangible assets         | `CategoryTotals.tangibleAssets`                                | Every asset's value, before the loan secured by it          |
| Liabilities             | `CategoryTotals.liabilities`                                   | Every debt, the loans secured by assets included            |

Investable net worth is the part of net worth that can be invested or drawn
on: cash plus investments minus loans not secured by an asset. It is the same
figure as the portfolio value. The UI says "portfolio value"; the code says
investable net worth. A loan secured by an asset is the financing of a tangible asset, such as a
mortgage. A standalone loan is any other liability.

## Rules

- Net worth is the total of the assets (cash, investments, tangible assets)
  minus every liability, the financing of tangible assets included. It is the
  one net worth figure everywhere: the dashboard's Net worth card, the
  financial data overview, History, and every year of a projection.
- Portfolio value is cash plus investments minus standalone loans. Tangible
  assets stay out, and so does the loan secured by one: a mortgage leaves with
  the house it financed.
- Portfolio value is what financial independence is measured on: the FI % on
  the dashboard, in History and in every year of a projection is the portfolio
  value over the FI number (`financial-independence.md`). A projection's
  per-year runway is the portfolio value over that year's outflows, a first
  year of a few months scaled to twelve (`projections.md`).
- A projection shows the portfolio value of the selected year as "FIRE
  portfolio" in the right sidebar (`projections.md`).
- Investable net worth and portfolio value are one figure with two names, never
  two numbers.
- Liquid net worth, cash plus investments minus every liability, is not shown
  anywhere.
- The dashboard's Runway card uses neither total: it is a month-by-month
  drawdown of the balances (`runway.md`).
- Net worth has four categories: cash, investments, tangible assets and
  liabilities. A financed asset counts at its full value under tangible assets
  and its loan under liabilities. Cash, investments and tangible assets minus
  liabilities is net worth on every date.
- The History chart, on the History page and on the dashboard's History card,
  draws the categories as stacked bands behind the net worth line. Tangible
  assets run up from zero, investments sit on them and cash on top, the order
  the projection chart stacks them in, so the top edge is total assets.
  Liabilities run down from zero. A category that is 0 on every date is left
  out.
- A band is filled over the recorded dates. Through the projected tail only
  its outer edge continues, dashed, as the net worth line does.
- An unknown figure counts in its category at its calculated value
  (`snapshots.md`).
- On the History page a legend under the chart hides and shows a category's
  band. A hidden category takes no room, so the bands above it drop down. The
  net worth line is always drawn, and the value axis covers only what is
  drawn.
- The dashboard's History card has no legend. The Net worth card above it
  names the same colours.
- The tooltip opens for the date nearest the pointer anywhere over the chart.
  It lists net worth, every category the chart has, hidden or not, then runway
  and FI. Each category reads as its own amount, not the height of the stack,
  and liabilities as a negative amount.
- In the tooltip a figure that was given is bold and one that was calculated
  is at regular weight, as in Quick update. A category is calculated on a date
  when the snapshot holds any figure in it as unknown (`snapshots.md`). Net
  worth is bold only when every category is. Runway and FI are bold when cash
  and investments are. Liabilities are always given.
- The projected point after the newest snapshot is at regular weight
  throughout.
- The Snapshots table on the History page marks its figures the same way.
  Total assets and net worth are bold when cash, investments and tangible
  assets are all given on the date, FI when cash and investments are, and
  liabilities always.

## Worked examples

1. Cash 100,000, investments 400,000, a house worth 5,000,000 with 3,000,000
   owed on its mortgage, and a car loan of 50,000. Net worth is 100,000 +
   400,000 + 5,000,000 − 3,050,000 = 2,450,000. Portfolio value is 500,000 −
   50,000 = 450,000.
2. The same household with the house fully owned: net worth 5,450,000,
   portfolio value 450,000.
3. On the History chart the household in example 1 has tangible assets from
   0 to 5,000,000, investments from there to 5,400,000 and cash on top to
   5,500,000, with liabilities from 0 down to −3,050,000. The net worth line
   runs at 2,450,000. The tooltip reads cash 100,000, investments 400,000,
   tangible assets 5,000,000 and liabilities −3,050,000.
4. With tangible assets hidden in the legend, investments run from 0 to
   400,000 and cash from there to 500,000.
5. On 1 March a snapshot holds the flat's value as unknown and every other
   figure as a number. The tooltip for 1 March shows tangible assets and net
   worth at regular weight, and cash, investments, liabilities, runway and FI
   bold. The table's row for 1 March shows total assets and net worth at
   regular weight, and liabilities and FI bold.

## Open questions

- Should the net worth line be hideable too? While it is drawn the axis spans
  it, so a small category such as cash stays a thin band.
- Should each investment and each asset get a band of its own, within its
  category?
- A projection's per-year runway is the ratio of portfolio value to outflows,
  while the dashboard's Runway card is a drawdown, so the two can disagree for
  the same balances (#462).

## In the code

- `src/lib/snapshots.ts`: `snapshotNetWorth`, the single net worth sum;
  `snapshotCategoryTotals`, the four categories it is made of
- `src/lib/history-series.ts`: the categories on each History chart point;
  `stackCategories`, where each band runs; `isGiven` and `RESTS_ON`, which
  figures are bold
- `src/lib/snapshot-rows.ts`: `given` on each row of the Snapshots table
- `src/lib/components/history-chart.svelte`: the bands, legend and tooltip
- `src/lib/financial-totals.ts`: `getNetWorth`, `getInvestableNetWorth`,
  `getFiPercent`
- `src/lib/plan-projection.ts`: per-year `netWorth`, `portfolioValue`,
  `fiPercent` and `runwayYears` in `getYearlyPlanProjection`
