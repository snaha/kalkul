# Snapshots

A snapshot records the figures a user's finances stood at on a date. This doc
covers how a figure can be unknown, how a snapshot records loans, and the cash
flows a snapshot records and how the History page's snapshot dialog reads and
writes them. The rest of the
concept has not moved here yet.

## Vocabulary

| UI label                          | Field                                                            | Meaning                                                                |
| --------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Cash, bold in Quick update        | `cash_amount: 1000`                                              | The figure the user gave                                               |
| Cash, regular                     | `cash_amount` missing                                            | Unknown: calculated on read                                            |
| Cash of 0                         | `cash_amount: 0`                                                 | No cash on the date                                                    |
| Investment, bold                  | `investments: [{ id, balance: 1000 }]`                           | The figure the user gave                                               |
| Investment, regular               | `investments: [{ id }]`                                          | Unknown: calculated on read                                            |
| None                              | No entry for the investment in `investments`                     | Not held on the date                                                   |
| Property or car value             | `tangible_assets: [{ id, value: 1000 }]`                         | The figure the user gave                                               |
| Property or car value             | `tangible_assets: [{ id }]`                                      | Unknown: calculated on read                                            |
| None                              | No entry for the asset in `tangible_assets`                      | Not held on the date                                                   |
| Income, expense in the dialog     | `incomes`, `expenses: [{ id, amount, frequency, repeat_every }]` | The cash flow's amount and how often it repeats, recorded for the date |
| Balance date                      | `balance_date` on a liability or a financed asset                | The day the loan's balance and remaining term are from                 |
| Newest row                        | `latestSnapshot(profile.snapshots)`                              | The snapshot with the latest date                                      |
| Saved as the newest               | `savedAsNewest` in `buildSnapshotSections`                       | No other snapshot is dated on or after the row's date                  |
| Income, expense in Financial data | `profile.incomes`, `profile.expenses`                            | The cash flows running now                                             |

## Rules

### Unknown figures

- In Quick update a row shows its estimate at regular weight. Typing a figure
  enters it, even one equal to the estimate, and turns the value and its change
  bold.
- Confirm stores a row left untouched or erased as unknown. Erasing a row or
  pressing Reset values returns it to its estimate at regular weight.
- The profile still moves to the estimate, so the dashboard reads a number.
- Only Quick update writes unknowns from the app, and only for cash and
  investments. An AI client can write the same forms through `update_profile`.
- A missing `cash_amount` is unknown in every snapshot, whoever wrote it: the
  app, a backup or an AI client. No cash is `cash_amount: 0`.
- The value of a property or a car can be unknown as well. The app never
  writes one: it comes from an AI client or a restored backup.
- A debt is always a number, on a financed asset and on a liability. An asset
  entry can hold an unknown value beside its debt and term.
- An unknown figure is calculated when read, linearly by date between its
  nearest known values, rounded to whole currency units.
- On the newest date the profile states the figure, so it counts as known for
  calculating earlier dates.
- With no earlier number the figure counts as 0, including right after a date
  the investment was not held.
- An asset value with no earlier number takes its next known value instead,
  including right after a date the asset was not held. Cash and an investment
  build up from nothing; an asset is bought whole. With no known value on
  either side it counts as 0.
- With no later number the figure keeps its last known value, including right
  before a date the investment was not held. A sold position stays at its last
  known value up to the sale.
- Deleting the newest snapshot rewinds the profile to the calculated value of
  any unknown figure on the snapshot before it. The figure stays unknown. An
  unknown with no earlier number leaves the profile's figure as it is.
- On History, a figure that was given is bold and one that was calculated is
  at regular weight, as in Quick update. This holds in the chart's tooltip and
  in the Snapshots table.
- Net worth and total assets are bold on a date only when cash, every
  investment and every asset value were given. Runway and Financial
  independence are measured on cash and investments, so they are bold when
  those were given, whatever an asset value is. Liabilities are always bold: a
  debt is always a number.
- The projected point after the newest snapshot is at regular weight
  throughout.
- The snapshot dialog opens an unknown figure at the value History calculates
  for it on the date being saved, and keeps it unknown unless a figure is
  typed. Changing the date, or duplicating the snapshot, recalculates it for
  the new date.

### Loans

- A loan in financial data counts from its own "Balance date", not from
  the newest snapshot. What it owes on a later day is its balance after every
  installment due since then: on the same day of each month, on the
  anniversary for a yearly loan, every seven days for a weekly one. A yearly
  loan with a Loan start is paid on the first day of that month instead
  (`projections.md`). From the 31st, an installment falls on the last day of a
  shorter month. A loan without a term is paid the same way until nothing is
  owed (`projections.md`).
- A snapshot records what each loan owed on its date and the term it had left.
  Saving, editing, re-dating or deleting a snapshot never changes a loan, nor
  whether an asset is financed. Deleting the newest one still rewinds cash,
  investments and asset values.
- A debt typed in a snapshot stands in History only. Once one is typed, the
  dialog says so under its field: "Changes this record only. To correct the
  loan, edit it in Financial data."
- A Quick update leaves every loan as it is and records what it owes that day.
- The loan cards in Financial data show the balance and term as of the last
  record, like every other figure there, dated the day the last installment
  before it fell due. Typing a balance dates it today and takes the
  installments due since off the term; when none are left, the loan has no term
  from then on. The date can then be set to the statement's; a day after today
  is not taken. The help icon beside its label says what the date means.
- A loan keeps its installment. A new balance or rate gives a new
  remaining term: the nearest whole number of installments, at least one. The
  last payment clears what is left, so it is a bit smaller or larger.
- Typing a remaining term calculates the installment from it, and that term
  then holds for the edits that follow while the page is open. So does a loan
  recorded without an installment. A new installment frequency also calculates
  the installment, over the term the loan has.
- An installment that does not cover the interest leaves the remaining term as
  it is.
- A loan saved as it was shown keeps its stored balance, term and date.
- An edit on a card that changes what the loan owed at the last record records a
  snapshot, as any new balance does. A new rate, installment or term alone
  records none.
- A loan written without a date (an AI client, a backup from before loans had
  one) keeps the date it had while its balance is the same. A new balance is
  from today, and a loan that arrives with its own history is from the newest
  snapshot in it.
- From the newest snapshot to today, cash pays the installments due in those
  days, each on its day (`projections.md`, "Cash pays what the loans paid").

### Cash flows

- A cash flow changed in Financial data records no snapshot, since no balance
  moved. The profile's flows and the newest snapshot's can therefore differ.
- A row that will be the newest once saved opens each cash flow at the
  profile's figure. That covers the newest row, an older row re-dated past it, a
  duplicate dated after it, and a new snapshot. The fields follow the date
  field: moving the date so the row is no longer the newest shows what it
  recorded instead.
- Any other row opens each cash flow at what it recorded. One it recorded
  nothing for opens at zero when the row is edited, also after a re-date. In a
  new or duplicated row it opens at the app's estimate for the date: the
  nearest earlier snapshot's figure, or zero when that recorded none either.
- A typed amount keeps the frequency its field showed when it was typed, and
  the count of periods with it ("every 2 months"). Moving the date afterwards
  changes the frequency of the untouched fields only.
- Saving a row as the newest records its cash flows on it and writes them onto
  the profile, even when no field was changed. Since untouched fields hold the
  profile's figures, a raise entered since the last snapshot stays. This is the
  one place an edit saves a field that was not typed; every other figure of an
  edited row is saved only when typed.
- The newest snapshot's cash flows are therefore the profile's as of the last
  save, not the flows running on its date. Once a newer snapshot is saved, they
  stay as recorded.
- Saving any other row records its cash flows on it and leaves the profile's
  alone.
- A cash flow the newest snapshot has no entry for keeps its profile figure.
- An entry recorded for a cash flow the profile has since lost stays on its
  row.
- Deleting a snapshot leaves the profile's cash flows alone, including when it
  rewinds balances to the snapshot before.

## Worked examples

### Unknown figures

Cash is 1,000 on 1 January and 2,200 on 1 May. On 1 March it is unknown. That is
59 of the 120 days, so History shows 1,000 + 1,200 x 59 / 120 = 1,590.

Quick update on 1 May leaves cash untouched at its estimate of 2,200, and
nothing newer exists. The snapshot stores no cash, the profile holds 2,200, and
1 May reads 2,200. If the user later enters 3,000 on 1 June, 1 May is calculated
between 1 January and 1 June instead.

Deleting the 1 May snapshot above, with 1 March unknown, sets the profile's cash
to 1,590.

With only 1 March, cash unknown, and 1 May at 2,200 in the history, deleting
1 May leaves the profile's cash at 2,200. 1 March is then the newest date and
reads 2,200.

Editing the 1 March snapshot of the first example and moving it to 1 April
shows cash at 1,000 + 1,200 x 90 / 120 = 1,900 and saves it unknown. Moving it
to 1 June makes it the newest snapshot, so it shows the profile's 2,200.
Duplicating it onto 1 June shows 2,200 the same way.

An ETF is 50,000 on 15 January and unknown on 15 March and 15 May, with cash
entered at 10,000 on all three dates. It is sold on 15 July, leaving cash at
60,000 and no entry for the ETF. History shows the ETF at 50,000 on both unknown
dates, so net worth stays at 60,000 throughout.

A flat is 100,000 on 1 January and 112,000 on 1 May. On 1 March its value is
unknown and its mortgage is entered at 79,000. History shows the flat at
100,000 + 12,000 x 59 / 120 = 105,900 and the mortgage at 79,000.

In the flat example the tooltip for 1 March shows net worth at regular weight
and runway and Financial independence bold. The table's row for 1 March shows
total assets and net worth at regular weight, and liabilities and Financial
independence bold. The rows for 1 January and 1 May are bold throughout.

A car has no entry on 1 January, an unknown value on 1 February and 1 March,
and 18,000 on 1 May. History shows it at 18,000 on both unknown dates and
counts nothing for it on 1 January.

### Loans

A loan of 12,000 at 0%, repaid at 1,000 a month, has a balance as of 15 January
and 12 months left.

- On 14 February it owes 12,000, on 15 February 11,000, on 15 June 7,000 with 7
  months left.
- Quick update confirms only cash every 20 days until 1 January. The loan owes
  1,000 then, as it does when nothing is confirmed.
- On 15 June the user saves a snapshot and types 9,000 for the loan. History
  shows 9,000 on that day. The loan still owes 7,000, and so does the
  dashboard.
- On 20 June the user types 7,500 in Financial data. The card shows 20 June, the
  installment stays 1,000 and 8 months are left: seven of 1,000 and a last one
  of 500. Set to 1 June instead, the balance counts from there.
- They type 7,300. 7 months are left, and the last payment is 1,300.

A mortgage owes 391,949 at 4.5%, repaid at 2,013.45 a month. The installment is
rounded by the bank, and the remaining term is 350 months.

### Cash flows

January records a salary of 3,000 a month and June 4,000. The user then raises
it to 5,000 in Financial data; no snapshot is recorded.

- Editing June opens the salary at 5,000. Confirm untouched: June records 5,000,
  the profile keeps 5,000. History now shows the raise as in by June. A rent
  increase entered the same way would also move June's Financial independence,
  which counts expenses but not income.
- Editing June and typing 5,500: June records 5,500 and the profile becomes
  5,500.
- Re-dating June to 1 March keeps it the newest: it still opens at 5,000.
- Re-dating June to 1 December 2025 puts it behind January: it opens at its
  recorded 4,000. Typing 4,100 records 4,100 on that date and the profile keeps
  5,000.
- Duplicating January dated 1 August opens at 5,000 and saves 5,000, so the raise
  survives. Dated 1 March, the same duplicate is behind June and opens at
  January's 3,000.
- Editing January opens at 3,000, and saving it leaves the profile at 5,000.
- Correcting January's salary to 3,100 and then re-dating the row to 1 August,
  past June, in the same dialog: the typed 3,100 is kept, the row is saved as
  the newest, and the profile becomes 3,100 over the 5,000 raise.
- Deleting June rewinds balances to January's but leaves the salary at 5,000.
- Editing June and typing only a new cash figure: June records 5,000 beside the
  new cash, and the profile keeps 5,000.

The profile instead holds the salary as 60,000 a year; January recorded 3,000
a month.

- Editing January, typing 3,100 (the field reads per month) and re-dating the
  row to 1 August: the field still reads per month, the row records 3,100 a
  month and the profile's salary becomes 3,100 a month.
- Editing June, typing 61,000 (the field reads per year) and re-dating the row
  to 1 December 2025: the row records 61,000 a year and the profile keeps
  60,000 a year.

## Open questions

- The History chart's tooltip and the Snapshots table show a calculated figure
  at regular weight. Should the chart's line and dots mark one too? There it
  reads as any other figure, and the net worth card says "Actual data" (#372).
- An unknown with no earlier number reads as 0, so history backfilled without a
  cash figure draws cash at 0 on every past date. Should the item be left out
  and the date marked incomplete instead (#372)?
- A financial data edit on the day of a Quick update replaces that day's
  snapshot with numbers, so its unknowns are lost. Should they survive?
- A financial data edit records carried-forward figures as numbers. Should
  those be unknown too?
- Should the snapshot dialog have a control to make a figure unknown?
- Does one unknown concept also cover cash flows never recorded on old snapshots
  (#287)?
- Should a debt be able to be unknown, on a financed asset and on a liability?
  A missing asset debt already means owned outright, so it needs its own
  marker, and a loan's own terms may estimate it better than a straight line.
- Should an unknown asset value with a number on one side only follow the
  asset's own yearly change (`value_rate`) from it? Today it holds that number.
- Quick update and a financial data edit record an asset's value as a number
  on every new snapshot, so a value corrected once in three years draws a
  step. Should a value left untouched be unknown, as cash and investments are?
- Re-dating the newest snapshot to before an unknown one rewinds the profile
  onto the unknown figure, at the value History calculated before the move. In
  the first example, moving 1 May to 1 February sets the profile's cash to
  1,590, a value on the way to a May figure that is no longer there; History
  then reads 1,000, 2,200 and 1,590. Should the figure be calculated from the
  history as it stands after the move, which gives 2,200?
- After a rewind onto an unknown figure the profile states it, so it no longer
  follows the history. With 1 May deleted in the first example and cash at
  1,590, correcting 1 January to 5,000 leaves 1 March at 1,590. Should an
  unknown figure on the newest date be recalculated when an earlier snapshot
  changes?
- Should the newest row's cash flows stay history, opening at what it recorded
  and writing only typed fields onto the profile? That keeps June at 4,000 in
  the first example, at the cost of the newest row showing a figure the
  dashboard no longer runs on, and of a typed field overwriting a profile
  figure it does not show. A variant opens at what the row recorded, shows the
  profile's figure beside it, and asks whether to update Financial data.
- Should the dialog say that saving the newest row changes the profile's
  incomes and expenses? Tracked in #493.
- Should a figure typed as a correction of an older row still reach the profile
  when the row is re-dated past the newest in the same dialog, as in the
  January example?

## In the code

- `src/lib/snapshots.ts`: `resolveSnapshots`, `withUnknownBalances`,
  `unknownCategories`; `withSavedSnapshot`, `withRecordedFlows`,
  `withDeletedSnapshot`
- `src/lib/loan-balance.ts`: `loanOn`, what a loan owes on a date;
  `enterBalance` and `keepUntouchedLoans` for the cards. `withLoansOn`,
  `asLastRecorded` and `withLoansDated` in `src/lib/snapshots.ts` apply it to a
  profile. `src/lib/components/balance-date-field.svelte` is the field
- `src/lib/schemas.ts`: `snapshotSchema`
- `src/routes/(app)/quick-update-dialog.svelte`, `quick-update-confirm.ts`
- `src/lib/snapshot-form.ts`: the snapshot dialog. `buildSnapshotSections`
  picks what a field opens at, `snapshotWithEdits` saves an edit, and
  `withTypedFrequencies` keeps a typed cash flow's frequency
- `src/routes/(app)/snapshot-dialog.svelte`
- `src/lib/history-series.ts`: `isGiven` and `RESTS_ON`, which figures are bold
- `src/lib/snapshot-rows.ts`: `given` on each row of the Snapshots table
- `src/lib/components/history-chart.svelte`: the tooltip;
  `src/routes/(app)/history/snapshots-table.svelte`: the table
- Tests for the cash flows: "a snapshot saved as the newest" in
  `src/lib/snapshot-form.test.ts`, and `withSavedSnapshot` in
  `src/lib/snapshots.test.ts`
