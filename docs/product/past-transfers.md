# Past transfers and investment performance

Normative, present tense. How Kalkul records money that moved between the
user's balances in the past, and what it works out from it: how much each
investment really gained.

This is a prototype. The rules below are the ones the code follows; the open
questions list what the team has not decided, and several of them change the
rules.

## Vocabulary

| UI label               | Field / code                                             | Meaning                                                                                                 |
| ---------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Past transfers         | `Profile.past_transfers`, `pastTransferSchema`           | Amounts that moved between two balances on a past date                                                  |
| not shown              | `Snapshot.transfers`                                     | The recurring transfers running on a snapshot's date                                                    |
| Investment performance | `investmentPerformance`                                  | One row per investment, measured from its first recorded balance to the last its transfers are known to |
| Paid in                | `InvestmentPerformance.paidIn`                           | What went into the investment less what came out                                                        |
| Cost basis             | `InvestmentPerformance.costBasis`, `RecordedBalance`     | What the balance still held cost: paid in, less the share each withdrawal took                          |
| Gain                   | `InvestmentPerformance.gain`                             | The change in balance the transfers do not explain                                                      |
| Return                 | `InvestmentPerformance.returnPercent`, `annualized`      | The rate at which what was paid in became the closing balance                                           |
| Opening balance        | `Profile.investment_openings`, `investmentOpeningSchema` | What an investment held at the start of a date before its first recorded balance                        |
| Past balance           | `Profile.past_balances`, `pastBalanceSchema`             | What one investment was worth at the end of a past date                                                 |
| Recorded balances      | `recordedBalances`, `RecordedBalance`                    | An investment's opening, the snapshots that record it, its past balances and its closing, in date order |
| Past investment        | `Profile.past_investments`, `pastInvestmentSchema`       | An investment no longer held, with the date it closed and what was left                                 |
| Transfers complete to  | `Profile.past_transfers_complete_to`                     | The date up to which an investment's past transfers are all entered                                     |
| Removed investment     | an end whose id is no longer in `Profile.investments`    | A past transfer outlives the investment it names                                                        |
| Actual return          | `actualReturns`, `ActualReturn`                          | The Return of an investment held, as the rate a projection can grow it at                               |
| Actual returns         | `withActualReturns`, the switch on the plan page         | Grows a projection's investments at their actual returns in place of their Annual returns               |

## Rules

### A past transfer is history, not planning

- A past transfer is an amount that moved from one balance to another on a
  date no later than today. It lives on the profile in `past_transfers`,
  beside `snapshots`.
- It is not planned timing. `Profile.transfers` still holds only the recurring
  transfers that are running, and `profileSchema` still rejects a dated or
  one-time item there (`projections.md`).
- Its two ends are cash or an investment, held or past, and they differ. The
  amount is above zero; the direction is from the first end to the second.
- Past transfers are entered on the History page. The Past transfers section
  lists them all. An investment's own are also listed, newest first, signed
  as money in or out and named by the other end, in two places: under its row
  of Investment performance on History, and in its card on the Financial data
  Investments page. A transfer added there starts as one from cash into it.
  A card lists them once the investment is saved; the onboarding editor does
  not. Editing them there edits history, not financial data: no balance moves
  and no snapshot is recorded. A projection never writes them, and reads
  them only as the actual return they explain (below).

### A past transfer explains a change; it never makes one

- Snapshots and past balances are the record of what a balance was. Adding,
  editing or deleting a past transfer changes no balance, records no snapshot
  and leaves today's estimates (the dashboard's figures, Quick update's
  suggestions) as they are.
- A past transfer is kept when its investment is deleted from financial data.
  It is listed with "Removed investment" in place of the name.

### A snapshot records the recurring transfers running on its date

- Each snapshot records the recurring transfers of financial data as they
  stand that day: the id, the two ends, the amount and the frequency. A "Max"
  transfer has no rate and is not recorded.
- The transfers a snapshot records are taken to have run for the whole period
  that snapshot closes, from the snapshot before it. This is the assumption
  the carry-forward to today already makes with today's transfers.
- A snapshot saved before this was recorded has no list. Its period counts no
  recurring transfers, and the History page says so under the table.
- The snapshot dialog has no fields for them. Editing a snapshot keeps what it
  recorded; a snapshot added between two others records what the later one
  does.

### Past transfers stated complete replace the recurring assumption

- A standing order can reach Kalkul twice: as a recurring transfer a snapshot
  records, and payment by payment as past transfers, from a bank export for
  instance. Counted both ways it is paid in twice.
- An investment, held or past, may state the date its past transfers are
  complete to: every transfer into and out of it up to that date is in the
  list.
- Up to that date only its past transfers count. The recurring transfers a
  snapshot records are assumed only for the part of its period after the
  date, and not at all when the date is on or after the snapshot.
- A past transfer entered after the date still counts.
- Where the past transfers are complete, a snapshot that recorded no recurring
  transfers leaves nothing out, so it is not reported as unrecorded.
- After the date, a period whose snapshot recorded no recurring transfers has
  nothing to go on: what was paid in is not known. The investment is measured
  only as far as its transfers are known, to its last recorded balance before
  the first such stretch. Its row says "Measured to" that date, and the
  recorded balances after it are listed without paid in, gain or return.
- A past transfer entered after the date does not make the stretch known.
  Moving the date does.
- When that would leave only the first recorded balance, the investment is
  measured over all of them and reported as unrecorded, as one that states no
  date is.
- Nothing states the date by default: recurring transfers are assumed for
  every period between two snapshots, as before.
- It is set from the investment's row on the History page, and shown under
  its name.

### An opening balance starts the measurement before the first recorded balance

- An investment may state one opening balance: what it held at the start of a
  date before its first recorded balance, which is the first snapshot that
  records it above zero or its earliest past balance. Zero means it was opened
  that day.
- It is history, kept in `investment_openings` beside the snapshots and not on
  the investment, which a projection copies and compares: stating an opening
  never makes a projection outdated.
- With an opening, the investment is measured from its date and balance, and
  every past transfer from that date on counts, one dated on it included.
- Before the first snapshot only past transfers count. No snapshot recorded
  the recurring transfers of that time, so none are assumed.
- An opening dated on or after the investment's first recorded balance is
  ignored; the dialog does not accept one.
- It is set from the investment's row on the History page and changes no
  balance, no snapshot and no net worth figure.

### A past balance records one investment on a past date

- A past balance states what one investment, held or past, was worth at the
  end of a past date: read off a statement, or worked out from what was held
  and its price that day. It lives in `past_balances`, beside the snapshots.
  An investment has at most one for a date.
- It is not a snapshot. A snapshot records everything the user has on its
  date, and what it leaves out was not held. A past balance says nothing about
  anything else, so it is in no net worth figure, not on the History chart and
  not in the list of snapshots.
- It is history only. Adding, editing or deleting one changes no balance of
  financial data, records no snapshot, leaves today's estimates as they are
  and never makes a projection outdated.
- An investment's recorded balances are its opening, the snapshots from the
  first that records it above zero, its past balances and, for a past
  investment, its closing, in date order. It is measured from the first of
  them to the last, and each stretch between two that follow each other is a
  period with its own paid in, gain and return.
- A past balance is the balance at the end of its day, like a snapshot's: a
  past transfer dated on it is already in it.
- A past balance dated before the first snapshot starts the measurement when
  the investment has no opening. One dated after the newest snapshot ends it.
- Recurring transfers are still assumed only between two snapshots. Before
  the first snapshot and after the last one only past transfers count,
  whatever past balances lie there. A past balance between two snapshots
  splits that period: each part takes the recurring transfers the later
  snapshot records, for its own length, as one sum in its own middle.
- Not counted, and not accepted by the dialog: a past balance on a date a
  snapshot records the investment with a figure, since the snapshot is the
  record of that day; one on or before the investment's opening; one on or after the closing
  of a past investment. A past balance that is not counted is listed apart, so
  it can be corrected or deleted.
- Past balances are entered on the History page, from the investment's row of
  Investment performance. The row opens to its recorded balances, newest
  first, each with what was paid in, the gain and the return since the one
  before, and to a chart of the balance against the first recorded balance
  plus everything paid in since.

### A past investment is measured from its opening to its closing

- A past investment is one the user no longer holds: a name, the date it
  closed and the balance left in it then, nothing when not stated. It lives in
  `past_investments`, beside the snapshots.
- It is history only. It is not financial data, so it is in no balance, no net
  worth figure, no snapshot dialog, no Quick update and no projection.
- It is measured to its closing: the stated balance on the closing date. A
  past transfer dated on that day, such as the sale that emptied it, counts.
  Snapshots and past balances from the closing on, and past transfers after
  it, are left out.
- Its start is the same as for an investment held: its opening balance, or
  without one its first recorded balance. One that no snapshot ever recorded
  needs an opening, and the dialog asks for it.
- From its last snapshot to its closing only past transfers count, as before
  the first snapshot.
- It is added, edited and deleted on the History page. The dialog saves the
  past investment and its opening together. Deleting it leaves its past
  transfers in the list.
- A past investment whose id is held in financial data again is the held one.

### Investment performance is measured between recorded balances

- Each investment in financial data is measured from the first of its
  recorded balances to the last: from its opening when it has one, otherwise
  from the first snapshot that records it above zero or an earlier past
  balance, to the newest snapshot or a later past balance. One whose past
  transfers are stated complete to a date can stop sooner, where they are no
  longer known (above). One with a single date to go on has a row without
  figures.
- Past investments are listed after those held, each measured to its closing.
- It is not measured to today. Today's balance is an estimate grown at the
  Annual return the user entered, so it would feed the assumption back into
  the result.
- Without an opening, nothing before the first balance above zero is counted.
  A snapshot that records the investment at zero before then is not an opening
  balance: the snapshot dialog writes a zero for every investment a snapshot
  did not have.
- Counted between the two dates:
  - every past transfer into or out of the investment dated after the first
    recorded balance and on or before the last. A transfer dated on a
    snapshot or a past balance is already in that balance;
  - the recurring transfers each later snapshot records, at their yearly
    amount times the length of the period, as one sum in the middle of it, or
    of each part a past balance splits it into.
- A snapshot that holds the investment as unknown (`snapshots.md`) is not a
  recorded balance of it: the user gave no figure, and the one History
  calculates for it is an estimate. The measurement neither starts nor ends
  there and has no period boundary there. It still closes the period of the
  recurring transfers it records, as every snapshot does.
- A period between two recorded balances is worked out the same way from what
  falls inside it. A past transfer belongs to the period closed by the first
  recorded balance dated on or after it.
- Paid in is what went in less what came out. Gain is the closing balance less
  the opening balance less paid in.
- A transfer counts at its amount on both ends. Fees are not taken out, so an
  entry fee reads as a loss.
- Return is money-weighted: the constant rate at which the opening balance and
  every transfer, each growing from its own date, come to the closing balance.
  A year is 365.25 days, as in the carry-forward. It is the Annual return
  that, entered on the first date with the same transfers, would have landed
  on the closing balance.
- A window of 365 days or more shows the return as a yearly rate ("a year").
  A shorter one shows the return over the window itself ("so far").
- No return is shown when no rate explains the figures.
- All figures are nominal and in the profile's currency.
- The return is shown, never stored: it does not change an investment's
  Annual return.

### Cost basis follows average cost

- Cost basis is what the balance an investment still holds cost. It is shown
  beside Paid in on History, for each investment held and for each of its
  recorded balances, and as the dotted line on an investment's balance chart, beside the dashed
  one of the opening balance plus paid in.
- The first recorded balance is its own cost: an opening balance when there is
  one, otherwise the first balance measured from. What was paid before it is
  not known.
- Money paid in adds its amount.
- A withdrawal takes off the share of the basis it takes of the balance: one
  that takes a tenth of the balance takes a tenth of the basis. The rest of
  the withdrawal is gain taken out. Paid in, by contrast, loses the whole
  amount, so it can fall below zero; the cost basis cannot.
- The balance on the day of a withdrawal is not recorded. It is the one the
  return of the period between the two recorded balances around it puts
  there, with the period's earlier transfers counted. When no rate explains
  the period, the balance is taken not to have grown.
- A withdrawal of the whole estimated balance or more leaves no basis.
- Money paid in and withdrawn on the same day counts as paid in first.
- The recurring transfers of a period count as they do for the return: one
  sum in the middle of it, paid in or withdrawn by its sign.
- A recorded balance the transfers are not known to has no cost basis, and
  the line on the chart stops before it.
- A past investment's row shows none: it holds nothing. Its recorded balances
  show theirs up to the closing.
- It is shown, never stored, and nothing is taxed or projected from it yet.

### A projection can grow investments at their actual returns

- An investment's actual return is the Return above, for an investment held:
  measured over the whole time between its first recorded balance and the
  last its transfers are known to, never over a part of it, with the money
  moved in and out taken off. A past investment has none.
- It is stated beside the Annual return it stands against: under the field in
  the investment's card on the Financial data Investments page and, for an
  imported investment, in a projection's investment dialog. "+6.8 % a year
  since" the first recorded balance, or "so far" under a year.
- The plan page has an Actual returns switch, on the Current projection and on
  a saved one. With it on, every investment of the projection whose actual
  return is measured over three years or more grows at it in place of its
  Annual return.
- Three years is 1,095 days between the two recorded balances measured
  between. An investment measured over less, one with a single recorded
  balance, one no rate explains and one added in the projection keep their
  Annual return. A return of under three years is still stated beside the
  Annual return; it is only not carried into a projection.
- An investment is matched by its id: one imported into a projection is the
  one in financial data, whatever the projection has changed on it since.
- The actual return is what the balances did after the fees taken from them.
  With it the TER, the success fee and the ongoing part of an entry fee are
  not taken off again, and the investment lists no fees for them. What a
  transfer is charged stays: the upfront part of an entry fee and the exit
  fee. The estimated tax on a transfer out of the investment is worked out
  from the actual return.
- It is measured on the stored history, not on today's estimates, which are
  grown at the Annual return.
- The switch is a way of looking at a projection, not part of it. It is off
  when the page opens, is not stored, and changes nothing on the projection,
  its base or financial data. With it on, a saved projection is drawn with
  what was recorded since it was created.
- The switch shows when at least one investment of the projection has an
  actual return measured over three years or more. Its tooltip lists every
  investment of the projection with its Annual return and its actual return,
  those the switch leaves at their Annual return dimmed.

## Worked examples

1. **Nothing paid in.** An ETF is recorded at 100,000 on 1 January 2024 and
   at 121,000 on 1 January 2026. Paid in 0, gain 21,000, return 9.99 % a year.
2. **A past transfer in.** The ETF is at 100,000 on 1 January 2025 and 110,000
   on 1 January 2026, and 6,000 moved from cash into it on 2 July 2025. Paid
   in 6,000, gain 4,000, return 3.89 % a year. Without the transfer the same
   balances read as a gain of 10,000.
3. **A past transfer out.** 100,000 on 1 January 2025, 20,000 moved to cash on
   2 July 2025, 85,000 on 1 January 2026. Paid in −20,000, gain 5,000, return
   5.55 % a year.
4. **Recurring transfers, under a year.** 400,000 on 1 January 2025 and
   431,000 on 1 July 2025, whose snapshot records 950 a month from cash into
   the ETF. That is 11,400 a year for 181 days: paid in 5,649.28, gain
   25,350.72, return 6.29 % so far.
5. **Both, over several snapshots.** 400,000 on 1 January 2025, 431,000 on
   1 July 2025, 520,000 on 1 January 2026 and 571,000 on 26 November 2026,
   every later snapshot recording the 950 a month, plus 60,000 moved in on
   15 October 2025. Paid in 81,660.78, gain 89,339.22, return 10.12 % a year.
   Without the 60,000 on record: paid in 21,660.78, gain 149,339.22, return
   17.75 % a year.
6. **Between two investments.** A snapshot on 1 January 2026 records 500 a
   month from Bonds to the ETF; the one before it is a year older. Bonds went
   from 50,000 to 46,000 and the ETF from 10,000 to 16,500. Bonds: paid in
   −5,995.89, gain 1,995.89. ETF: paid in 5,995.89, gain 504.11.
7. **Outside the recorded balances.** With snapshots on 1 January 2025 and
   1 January 2026, a transfer dated 1 June 2024 or 1 January 2025 is already
   in the opening balance, and one dated 1 February 2026 is in no recorded
   balance yet. None is counted. One dated 1 January 2026 is.
8. **Zero is not an opening balance.** A fund first holds money in the
   snapshot of 1 June 2025, at 20,000, and an older snapshot records it at 0.
   It is measured from 1 June 2025; the 20,000 is not a gain.
9. **A past transfer moves nothing.** Cash is 15,000 and the ETF 100,000. The
   user adds a past transfer of 5,000 from cash to the ETF. Cash is still
   15,000, the ETF still 100,000, and no snapshot is recorded.

10. **Opened before the first snapshot.** A pension fund is first recorded on
    1 January 2026, at 60,000. The user states it opened on 1 January 2022
    with 0 and enters two past transfers into it: 20,000 on 1 January 2022 and
    20,000 on 1 January 2024. Measured from 1 January 2022: paid in 40,000,
    gain 20,000, return 14.14 % a year.
11. **An opening with a balance.** A statement says a fund held 30,000 at the
    start of 1 January 2024; 12,000 went in on 1 January 2025 and the first
    snapshot, on 1 January 2026, records 50,000. Paid in 12,000, gain 8,000,
    return 10.63 % a year. A transfer dated 1 June 2023 is not counted.
12. **No recurring transfers before the first snapshot.** A fund opened on
    1 January 2024 with a past transfer of 25,000 that day. Snapshots on
    1 January 2025 (26,000) and 1 January 2026 (40,000) both record 950 a
    month into it. Only the second period counts it: paid in 25,000 +
    11,392.20 = 36,392.20, gain 3,607.80, return 6.31 % a year.

13. **A past investment.** A broker account was opened on 1 January 2020
    with a transfer of 100,000 and closed on 1 January 2023, when 150,000 went
    back to cash. Paid in −50,000, gain 50,000, return 14.47 % a year. Had
    145,000 gone back and 5,000 stayed, the gain and return are the same.
14. **Closed while it was tracked.** Snapshots record a fund at 100,000 on
    1 January 2025 and 104,000 on 1 July 2025. It closes on 1 October 2025
    with 106,000 moved to cash. Measured from 1 January: paid in −106,000,
    gain 6,000, return 6 % so far.
15. **Recurring transfers stop at the last snapshot.** The same fund, at
    110,000 on 1 July with 950 a month recorded into it, closes on 1 October
    with 112,000 moved to cash. The 5,649.28 of the first half-year counts;
    nothing is assumed after July. Paid in −106,350.72, gain 6,350.72.

16. **A standing order entered twice.** The ETF is at 400,000 on 1 January
    2025 and 431,000 on 1 July 2025, whose snapshot records 950 a month into
    it. The six payments of the half-year are also entered as past transfers.
    With nothing stated, paid in is 5,700 + 5,649.28 = 11,349.28 and the gain
    19,650.72. With its past transfers stated complete to 1 July 2025, paid in
    is 5,700 and the gain 25,300.
17. **Complete to a date inside the period.** Only January to March are
    entered and the past transfers are stated complete to 1 April 2025. The
    91 days after it take the recurring 11,400 a year: 2,840.25. Paid in
    2,850 + 2,840.25 = 5,690.25, gain 25,309.75.

18. **A balance from a statement, before the first snapshot.** The ETF's first
    snapshot, on 1 January 2026, records 121,000. A statement shows 100,000 at
    the end of 1 January 2024, entered as a past balance. Measured from
    1 January 2024: paid in 0, gain 21,000, return 9.99 % a year. A transfer
    dated 1 January 2024 is in the 100,000 and is not counted.
19. **Year by year.** The pension fund of example 10, with past balances of
    22,000 on 1 January 2023 and 45,000 on 1 January 2024. The whole is as
    before: paid in 40,000, gain 20,000, 14.14 % a year. Its periods:
    - to 1 January 2023: paid in 20,000, gain 2,000, 10.01 % a year;
    - to 1 January 2024: paid in 20,000 (the transfer of that day is in the
      45,000), gain 3,000, 13.65 % a year;
    - to 1 January 2026: paid in 0, gain 15,000, 15.46 % a year.
20. **A past balance between two snapshots.** Example 4 with a past balance of
    410,000 on 1 April 2025. The 950 a month the July snapshot records is
    split at it: 2,809.03 for the 90 days before, 2,840.25 for the 91 after.
    To 1 April: paid in 2,809.03, gain 7,190.97, 1.79 % so far. To 1 July:
    paid in 2,840.25, gain 18,159.75, 4.41 % so far. The whole is as in
    example 4: paid in 5,649.28, gain 25,350.72, 6.29 % so far.
21. **A past investment, year by year.** The broker account of example 13,
    with past balances of 110,000 on 1 January 2021 and 130,000 on 1 January 2022. To 1 January 2021: paid in 100,000, gain 10,000, 9.98 % a year. To
    1 January 2022: paid in 0, gain 20,000, 18.2 % a year. To its closing:
    paid in −150,000, gain 20,000, 15.4 % a year. The whole is as before:
    gain 50,000, 14.47 % a year.
22. **After the newest snapshot.** Snapshots record 100,000 on 1 January 2025
    and 110,000 on 1 January 2026, the second with 950 a month into the ETF.
    3,000 moved in on 1 February 2026 and a past balance states 115,000 on
    1 March 2026. Measured to 1 March 2026: paid in 11,392.20 + 3,000 =
    14,392.20, gain 607.80. Nothing recurring is assumed after 1 January
    2026, and financial data still holds 110,000.
23. **Not counted.** With snapshots on 1 January 2025 (100,000) and 1 January
    2026 (110,000), a past balance of 999 dated 1 January 2026 changes
    nothing: the snapshot is the record of that day. A past balance of
    100,000 on 1 January 2024 with an opening stated on 1 June 2024 is
    measured from 1 January 2024; the opening is ignored.
24. **A past balance moves nothing.** The ETF is 100,000 in financial data and
    net worth is 115,000. The user adds a past balance of 80,000 for
    1 January 2024. The ETF is still 100,000, net worth still 115,000, the
    History chart and the list of snapshots are as they were.

25. **A figure not given.** The ETF is at 400,000 on 1 January 2025. The
    snapshot of 1 April 2025 holds it as unknown and records no recurring
    transfers. The snapshot of 1 July 2025 records 431,000 and 950 a month
    into it. Measured from 1 January to 1 July, with no balance on 1 April:
    the 950 a month counts for the 91 days from April only, 2,840.25. Paid in
    2,840.25, gain 28,159.75. Had the newest snapshot been the unknown one,
    the measurement would end at the snapshot before it.

26. **Actual returns in a projection.** An ETF entered at 7 % with a 1 % TER
    is recorded at 100,000 on 1 January 2023 and 133,100 on 1 January 2026:
    +10 % a year, over three years. A projection from 1 January 2026 with no
    inflation grows its 133,100 at 6 %: 141,086 a year on, with 1,331 of
    fees. With Actual returns on it grows at 10 %: 146,410, with no fees
    listed.
27. **Under a year.** Bonds entered at 3 % are recorded at 400,000 on
    1 January 2025 and 431,000 on 1 July 2025: +7.75 % so far. With Actual
    returns on they still grow at 3 %.
28. **Fees with an actual return.** A fund with an actual return of 4 % and a
    5 % entry fee grows at 4 % however the fee is paid. A deposit of 1,000
    still loses 50 to a fee paid upfront and 20 to one paid 40/60; one paid
    ongoing takes nothing more.
29. **Under three years.** A fund entered at 5 % is recorded at 100,000 on
    1 January 2024 and 121,000 on 1 January 2026: +9.99 % a year, over two
    years. With Actual returns on it still grows at 5 %. Recorded from
    1 January 2023 to 31 December 2025, 1,095 days, it would grow at its
    actual return; from 2 January 2023, a day less, it would not.
30. **Transfers known to a date.** The ETF is at 400,000 on 1 January 2025,
    431,000 on 1 July 2025 and 470,000 on 1 January 2026, and no snapshot
    recorded recurring transfers. Six payments of 950, January to June, are
    entered and its past transfers are stated complete to 1 July 2025.
    Measured to 1 July 2025: paid in 5,700, gain 25,300, +6.28 % so far. The
    balance of 1 January 2026 is listed without figures. Stated complete to
    20 August 2025, with the payments of July and August entered, it is
    still measured to 1 July. Stated complete to 1 January 2026, it is
    measured to that date: paid in 5,700, gain 64,300. Had the snapshot of
    1 January 2026 recorded 950 a month, the measurement would run to it
    with the 184 days after 1 July taking 5,742.92: paid in 11,442.92, gain
    58,557.08. Stated complete to 31 December 2024, before the first
    balance, nothing is known past it: measured to 1 January 2026 and
    reported as unrecorded.
31. **Cost basis after a withdrawal.** The ETF is at 100,000 on 1 January
    2024 and at 200,000 on 1 January 2025. On 2 January 2025, 100,000 moves
    to cash, and the ETF is at 100,000 on 1 January 2026. The withdrawal took
    half the balance, so half the basis: cost basis 50,000, against paid in
    −100,000 and a gain of 100,000. Had 30,000 also moved in on 1 January
    2026, with the ETF at 130,000 that day, the cost basis would be 80,000.
32. **Cost basis of a sale of everything.** An account opened on 1 January
    2020 with 100,000 paid in is at 130,000 on 1 January 2022, and 150,000
    moves out on 1 January 2023, when it closes. The withdrawal takes the
    whole balance: cost basis 0, where paid in is −50,000.

## Open questions

- **Which investments use their actual return.** The switch takes every
  investment measured over three years or more. A volatile holding measured
  over a good run, or one whose contributions are not on record (Other ends,
  below), still has a return that swamps a projection of decades. A choice
  per investment, a cap, and whether three years is the right length for
  every kind of investment are undecided.
- **Where the switch lives.** It is page state, off on every visit. The
  dashboard's thumbnails and the MCP `get_projection` never use it. Whether a
  saved projection should keep it, and whether it would then copy the rates
  or follow the history (`projections.md`: a projection does not follow
  financial data), is undecided.
- **Fees already paid.** An entry fee paid upfront reads as a loss in the
  actual return and is still charged on every deposit the projection makes.
- **Today's estimates and the actual return.** The carry-forward to today,
  Quick update's suggestions and the dashboard's figures grow an investment
  at its Annual return whatever its actual return is.

- **An investment that states no complete-to date** is still measured through
  periods whose snapshot recorded no recurring transfers: paid in is too low
  and the gain too high there. The History page says so under the table, the
  actual return beside the Annual return does not, and a projection can use
  it.
- **Where a measurement that stops short is said.** Only the investment's row
  on History says "Measured to". The actual return under the Annual return
  reads "since" its first date and does not say where it ends.
- **One date per investment.** A whole bank export is complete to one day for
  every investment it feeds; stating it once for all of them is not possible
  yet.
- **A balance that carries the wrong date.** A holding added after the newest
  snapshot is written into that snapshot at today's figure, so its balance is
  dated earlier than it was measured. Past transfers between the two dates
  are in that balance but are left out as later than the snapshot.
- **Returns paid in kind.** Staking interest and similar arrive as more of the
  investment. They are its own return, not money paid in, so they are not
  past transfers; income earned elsewhere and paid in the investment is.
  Nothing in the app tells the two apart.
- **Recurring transfers before the first snapshot.** Only past transfers count
  there. A standing order that ran for years before Kalkul has to be entered,
  for instance as one sum a year.
- **Past balances and net worth.** A past balance is in no net worth figure,
  so the History chart starts at the first snapshot whatever is known about
  single investments before it.
- **Past balances and unknown figures.** History calculates an unknown figure
  between the snapshot figures on either side (`snapshots.md`). A past
  balance of the same investment on or near that date is not used for it,
  and an unknown with no earlier snapshot figure reads as 0 even when a past
  balance states one.
- **A past balance on the date of a snapshot that does not hold the
  investment.** An investment added to financial data later is missing from
  the older snapshots. A past balance on such a date counts for its
  performance but not in that snapshot's net worth, so the History chart
  still steps up where the investment was first recorded. The balance belongs
  in the snapshot; nothing offers to put it there, and the dialog accepts it
  as a past balance.
- **A past balance after the newest snapshot** ends the measurement there
  while financial data, and every estimate for today, still starts from the
  snapshot. Whether it should be refused, or offered as a Quick update, is
  undecided.
- **Periods by calendar year.** A period is the stretch between two recorded
  balances, a quarter or three years alike. Nothing sums them by year.
- **Entering many transfers or balances.** One investment can have hundreds of
  small transfers and a past balance for every quarter. Each dialog adds one
  at a time; the only bulk path is the MCP `update_profile` tool. An import,
  or one sum per period, is undecided.
- **Other ends.** Money reaches an investment without passing through cash
  (income paid into it, an employer's pension contribution), and it moves into
  and out of tangible assets and loans. Only cash and investments are ends
  today, as for recurring transfers.
- **Which snapshot's recurring transfers a period uses.** The closing one
  matches what Quick update showed when the balance was confirmed. The opening
  one is the other reading. A transfer started or stopped inside the period is
  wrong by part of it either way.
- **A past transfer after the newest snapshot.** It is in no recorded balance
  and is ignored until the next snapshot. It could instead adjust today's
  estimates.
- **Closing an investment that is held.** A past investment is entered by
  hand. Selling one that is in financial data still means deleting it there,
  which leaves its snapshots without a name; nothing turns it into a past
  investment with its history. That needs a "close" on the investment itself.
- **Past assets and debts.** Only investments have a past form. A property
  since sold or a loan since repaid can only sit in old snapshots under an id
  financial data no longer has: it counts in their totals, but nothing names
  it and no dialog lists it.
- **A balance that goes to zero** reads as a total loss unless a past transfer
  out is on record. A sale the user did not record looks the same.
- **Cost basis.** Follows average cost (above), for showing only. The
  estimated tax on a transfer (#484) does not use it yet. What was paid in
  before the first recorded balance is still unknown, so the first balance
  stands in for its own cost; an opening could state its cost separately.
  Whether lots (first in, first out) should be an option is undecided, and so
  is whether the withdrawal-day balance should be asked for rather than
  estimated.
- **Saved and earned.** Net worth change less investment gains and asset
  revaluations is what the user actually saved. Not shown anywhere yet.
- **Return.** Money-weighted only; a time-weighted return (what the
  investment did regardless of when money went in) is not shown. Linking the
  returns of the periods between recorded balances gives one, but a period
  with little money in then counts as much as one with a lot, so a balance
  or a transfer that is slightly off moves it far (`docs/decisions.md`,
  2026-12-03). Whether 365 days is the right point to start showing a yearly
  rate is undecided.
- **Inflation.** Figures are nominal. A real return needs past inflation,
  which Kalkul does not have.
- **Past balances in the Financial data card.** The card lists an
  investment's past transfers but not its recorded balances.
- **Design.** No Figma frame covers the History sections, the recorded
  balances with their chart, or the dialogs, and the past transfers in the
  Financial data investment card are not in the card's frame.

## In the code

- `src/lib/schemas.ts`: `pastTransferSchema`, `investmentOpeningSchema`,
  `pastInvestmentSchema`, `pastBalanceSchema`, their lists on `Profile`,
  `Snapshot.transfers`
- `src/lib/snapshots.ts`: `captureSnapshot` records the recurring transfers
- `src/lib/snapshot-form.ts`: `snapshotFromFields` keeps them through an edit,
  `seedSnapshotOn` gives an added snapshot those of the later one
- `src/lib/investment-performance.ts`: `investmentPerformance`,
  `recordedBalances`, `firstRecordedDate`; `costBasisAt` is the average-cost
  rule
- `src/lib/actual-returns.ts`: `actualReturns`, `withActualReturns`;
  `atNetReturn` in `src/lib/plan-projection.ts` is an investment growing at a
  return its fees are already out of
- `src/lib/past-balances.ts`: the past balance list and dialog helpers
- `src/lib/investment-openings.ts`: the opening list and dialog helpers
- `src/lib/past-transfers.ts`: the list and dialog helpers
- `src/lib/past-investments.ts`: the past investment list and dialog helpers
- `src/lib/transfers-complete.ts`: the complete-to list helpers
- `src/lib/components/`: `investment-past-transfers.svelte` (one
  investment's list, with its dialog), `past-transfer-dialog.svelte`;
  `investments-editor.svelte` shows the list when asked to;
  `actual-return-note.svelte` is the line under the Annual return
- `src/routes/(app)/history/`: `investment-performance-table.svelte`,
  `investment-balances.svelte` (one investment's recorded balances, with the
  past balance dialog), `investment-balance-chart.svelte`,
  `past-balance-dialog.svelte`, `investment-opening-dialog.svelte`,
  `past-investment-dialog.svelte`, `transfers-complete-dialog.svelte`,
  `past-transfers-table.svelte`
- `src/routes/(app)/plan/[id]/actual-returns-switch.svelte`: the switch and
  its tooltip; the page beside it projects the plan `withActualReturns`
- `src/lib/mcp/tools.ts`: `update_profile` carries `past_transfers`,
  `investment_openings`, `past_investments`, `past_transfers_complete_to` and
  `past_balances`
