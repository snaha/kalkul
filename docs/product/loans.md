# Loans

Normative, present tense. This is how Kalkul models borrowed money: what a loan
is, what the user enters, what each edit does, and how a loan is paid, in a
projection and up to today.

Three other docs hold rules a loan takes part in, and this one points to them
instead of repeating them:

- `projections.md`: a projection is a copy of financial data, the order of
  things within a month, the start month, what happens when cash runs out, the
  down payment of an asset a projection buys, and the sidebars.
- `net-worth.md`: which loans count against net worth and portfolio value.
- `financial-independence.md` and `runway.md`: installments as outflows.

## Two kinds of loan

- **A liability** is a standalone loan: a car loan, a student loan, money owed
  to family. It is an item of its own in `liabilities`.
- **The financing of a tangible asset** is the loan secured by the asset: a
  mortgage on a house. It is not an item. It is a set of fields on the asset,
  present while the asset's status is Financed. The engine runs it as a
  liability of its own (`financingToLiability`), and every list names it after
  the asset.

Both have the same fields, are entered through the same rows of a form and are
paid the same way. A rule below holds for both unless it names one.

## Vocabulary

| Term in this doc | UI label                             | Field                                              | Meaning                                                              |
| ---------------- | ------------------------------------ | -------------------------------------------------- | -------------------------------------------------------------------- |
| Balance          | Outstanding balance, Principal       | `outstanding_balance`                              | What is owed: today in financial data, at its start in a projection  |
| Rate             | Annual percentage rate               | `annual_rate`                                      | The nominal yearly interest rate, in percent                         |
| Frequency        | Installment frequency                | `installment_frequency`                            | How often an installment is paid: weekly, monthly or yearly          |
| Installment      | Installment amount                   | `installment_amount`                               | What is paid each period                                             |
| Term             | Remaining term, Term                 | `remaining_term`, `remaining_term_unit`            | How long the loan still runs, in years or months                     |
| Interest type    | Interest type, Compounding frequency | `interest_type`, `compounding_frequency`           | Simple, or compound at a cadence                                     |
| Start            | Start                                | `start`, `start_year`, `start_month`, `start_age`  | When a projection takes a liability on                               |
| Pay-off          | Pay-off                              | `pay_off`, `pay_off_year`, `pay_off_month`         | When a projection settles a liability in one go                      |
| Down payment     | Down payment                         | `down_payment`                                     | The cash paid when a projection buys a financed asset                |
| The pair         | Installment amount ⇄ Remaining term  | `LoanPairState`                                    | The installment and the term, which describe each other              |
| Recorded loan    | not shown                            | `LoanPairMode` `'recorded'`                        | A loan that exists: in financial data, or imported into a projection |
| Designed loan    | not shown                            | `LoanPairMode` `'designed'`                        | A loan a projection takes on                                         |
| Existing debt    | "Local override" on its dialog       | id in `base.liabilities` or `base.tangible_assets` | A loan a projection was created with                                 |

The balance is labelled Principal on a liability a projection takes on, and
Outstanding balance everywhere else. The term is labelled Remaining term on
the financial data cards and on an imported liability, and Term on a liability
a projection takes on and on every asset dialog.

Kalkul stores what a loan is now: what is owed and how long it still runs. It
does not store the amount first borrowed or the day the loan began.

## Rules

### A loan is recorded or designed

- A loan in financial data is recorded: the user copies its figures from a
  statement. It has no start and no pay-off; those exist only in a projection
  (`projections.md`, "Financial data carries no planned timing").
- A loan a projection was created with, a liability or a financed asset whose
  id is in `base`, is recorded too. Its dialog is a local override of figures
  that came from financial data.
- A loan a projection takes on, a liability or a financed asset added in the
  plan, is designed: the user is choosing its figures.

### A designed loan's installment and term follow each other

- One of Installment amount and Term is always calculated from the other and
  the balance, rate and frequency.
- The side typed last is kept and the other is calculated. When the dialog
  opens the term is kept.
- Changing the balance, the rate, the frequency, the term's unit or the
  interest options recalculates the calculated side.
- The ⇄ between the two fields is a sign, not a control.

The calculated installment is the one that repays the balance in equal
payments over the term, to two decimals. The calculated term is in the term's
own unit, to two decimals. Nothing is calculated from a side that cannot
describe a loan: an empty field, or an installment that does not cover one
period's interest.

### A recorded loan keeps its figures as typed

- Installment amount and Remaining term both keep what was typed or stored.
  Changing the balance, the rate or anything else leaves both alone.
- A statement's four figures rarely agree to the cent, so none of them is
  rewritten to fit the others.
- A new loan, one with neither an installment nor a term yet, is the
  exception: the first of the two typed fills the other, and keeps doing so
  while it is edited. Typing into the filled side, or clearing it, ends that,
  and both stay as they are from then on.
- A stored loan that has either of the two is left as it is, however little
  the other says.
- The ⇄ is a switch. Switched on, it calculates the side that is empty. When
  both are filled it calculates the side that was not typed last (the
  installment when neither was typed since the form opened). That side follows
  every edit until the switch is turned off or the user types into it or
  clears it. Switched on with both sides empty, the first one typed fills the
  other, as on a new loan.
- Switching it off puts back the figure the calculated side had when it was
  switched on, unless that side was empty or the user typed into it since. A
  figure calculated into an empty side stays.
- While the switch is off, its label says which side switching on calculates.
- A side cannot be calculated while the other does not describe a loan: a
  term from an installment that does not cover the interest. It then keeps the
  figure it had.
- The switch's state is not stored. A loan that is opened again keeps its
  figures as stored, so a figure is put back only while the form is open.

### The form says where typed figures lead

Typed figures that disagree lead somewhere the user may not expect (see "A
loan is paid on its schedule"), and a line under the two fields says where:

- When the last payment is more than two installments: "These installments
  leave <amount> for the last payment."
- When the loan is repaid at least one whole period before its term ends: "The
  loan is repaid with installment <n> of <total>, before its term ends." A term
  that is not a whole number of periods counts the next whole number as
  <total>, and a loan repaid in the period before that part period is not
  early.
- Nothing when the figures agree to within one installment, or on a designed
  loan. A calculated side fits the other, so the line shows for figures typed
  apart, and for a side that could not be calculated.
- The amount is shown as every other amount in the form: in whole units, with
  the currency.

### Interest

The rate is nominal and yearly. One period's interest is the balance times a
period rate:

- **Simple**: the yearly rate divided by the installments in a year.
- **Compound** at a cadence (daily, monthly or yearly): the yearly rate
  compounded at that cadence gives an effective yearly rate, and the period
  rate is the one that compounds to it over a year of installments.
- **Not set**: compound at the installment frequency, which is the same period
  rate as simple interest. Every loan whose interest options were never opened
  is this.

A loan that says Compound must say at what cadence. A loan has one rate for
its whole term.

### A loan is paid on its schedule

- Each period adds that period's interest to the balance and takes one
  installment off. A payment is never more than what is owed.
- The term counts the periods. The last one pays whatever is still owed,
  however large or small, so a loan ends with its term.
- An installment that is too small therefore leaves a large last payment. One
  that does not cover the interest lets the balance grow until then. An
  installment of 0 pays everything, interest included, in the last period.
- An installment that is too large repays the loan before its term ends, and
  nothing is paid after.
- A term that is not a whole number of periods ends on the period it runs
  into: 82 months of yearly installments is six installments and a seventh
  that pays the rest.
- Installments fall on their cadence from the month the loan runs from:
  monthly every month, yearly in every twelfth month, weekly 52 a year spread
  over the months, four in some and five in others.

### When a loan runs in a projection

- **Existing debt** runs from the projection's start month. Nothing is paid
  into cash for it: that money is already in today's balances, however the
  projection has edited the loan since (`projections.md`, "Existing debt versus
  a loan the plan takes on").
- **A liability a projection takes on** pays its balance into cash in the
  month it starts and runs from there. One that starts "immediately" starts
  with the projection. One that starts on a date or at an age starts in
  January of that year: its start month is not read.
- **The loan of an asset a projection buys** runs from the month of the
  purchase. A purchase on a date or at an age, from the projection's start
  month on, takes the price less the balance owed out of cash. That is the
  down payment, as the dialog keeps the balance at the price less the down
  payment. The loan pays nothing into cash. A purchase the projection cannot afford does not happen,
  and neither does its loan (`projections.md`, "An asset added in a projection
  is bought there").
- An asset added with the purchase "When projection starts" or "Now", or
  dated before the projection, is held as already owned: nothing leaves cash
  for it, and its loan runs from the projection's start month.
- A loan's payments leave cash in step 4 of the month, with the expenses
  (`projections.md`, "The projection runs month by month"). What happens when
  cash cannot cover them is decided there too, not here.
- A loan is listed among the liabilities for every year of the projection, at
  0 before it starts and after it is repaid. Its payments are listed under
  Liability installments only in the years it pays.

### Pay-off and sale

- A liability with no pay-off, "Auto — at term", runs its whole term.
- "On specific date" pays the scheduled installments through December of the
  pay-off year and then the rest of the balance from cash, in one go. The
  pay-off month is not read.
- A pay-off before the start means the loan never happens: nothing is
  borrowed and nothing is paid.
- A financed asset has no pay-off. Selling the asset pays that month's
  installment and then settles what is still owed; the sale price goes to
  cash, so cash ends up with the price less what was owed.
- The amount a pay-off or a sale settles is listed with that year's Liability
  installments and counts in the year's cash flow.

### A loan is carried forward to today

Financial data holds each balance as of the last snapshot. The dashboard, and
the Current projection's opening balances, show them as of today
(`getCurrentProfile`):

- Each whole period since the snapshot adds its interest and takes one
  installment off, on the schedule above, the last period settling the rest.
- A period is a twelfth of a year of 365.25 days for a monthly loan, so the
  count is of elapsed days, not of calendar months.
- The same periods come off the remaining term, so the loan still ends when
  it did.
- Cash is charged for installments evenly over the elapsed days.

### Snapshots and Quick update

- A snapshot records each loan's balance and its remaining term with it, so a
  date in history restores the term that was true then.
- A financed asset's snapshot entry records its debt too. An entry without a
  debt means the asset was fully owned on that date.
- Quick update asks for cash and investments only. Confirming it records each
  loan carried forward to that day, its term with it. A loan's balance is
  typed into a snapshot on the History page, or on its financial data card.

### On the dashboard

- Net worth subtracts every loan. Portfolio value subtracts liabilities only;
  the loan of a financed asset stays out with the asset (`net-worth.md`).
- Every installment is an outflow in the savings rate, FI % and runway
  (`financial-independence.md`, `runway.md`). A loan with a balance of 0 costs
  nothing, whatever installment it still states.
- The runway pays no loan whose installment is 0: its balance is still owed,
  but nothing leaves cash for it (`runway.md`). The projection pays such a
  loan in its last period.

## Worked examples

The examples from 7 on use one household. Jan has cash of 30,000, a salary of
8,000 a month and living expenses of 5,000 a month, and three loans:

| Loan        | Kind                     | Balance | Rate  | Installment      | Term       |
| ----------- | ------------------------ | ------- | ----- | ---------------- | ---------- |
| House       | Financing, worth 401,000 | 391,949 | 4.5%  | 2,013.45 a month | 350 months |
| Land        | Financing, worth 182,000 | 182,000 | 1.75% | 265.42 a month   | 51 months  |
| Family loan | Liability                | 32,800  | 0%    | 400 a month      | 82 months  |

Interest options are not set. Projections start in January 2027 with inflation
at 0, and assets have no value rate, so every figure is nominal.

### The forms

1. **A mortgage from its statement.** Financial data gets a new loan: 391,949
   owed at 4.5%, monthly. Typing a remaining term of 350 months fills the
   installment with 2,012.91. The statement says 2,013.45, and typing that
   leaves the term at 350 months. No line shows: at 2,013.45 the loan needs
   349.81 months, so the 350th payment is only smaller.
2. **Correcting a figure later.** The same loan is opened again and its rate
   changed to 5%. The installment stays 2,013.45 and the term 350 months. The
   line reads "These installments leave 94,039 for the last payment."
3. **Recalculating on request.** With the rate at 5%, the user types the
   installment again and switches ⇄ on: the term becomes 400.81 months and the
   line goes. Had nothing been typed since the form opened, the switch would
   keep the term and set the installment to 2,130.15, and switching it off
   would put back 2,013.45. Had the installment been
   cleared, the switch would fill it with the same 2,130.15. With the term
   calculated, a rate of 8% leaves it at 400.81 months, since 2,013.45 no
   longer covers the interest, and the line reads "These installments leave
   1,595,467 for the last payment."
4. **An interest-only loan.** 182,000 at 1.75% with 265.42 a month and 51
   months left is recorded as typed. The line reads "These installments leave
   182,265 for the last payment."
5. **An installment that is too high.** 12,000 at 0% with 1,000 a month and a
   term of 2 years: "The loan is repaid with installment 12 of 24, before its
   term ends."
6. **A loan a projection takes on.** In a plan, a new loan of 391,949 at 4.5%
   over 350 months shows an installment of 2,012.91. Typing 2,013.45 changes
   the term to 349.81 months, and changing the rate to 5% then changes the
   term to 400.81 months.
7. **Interest type.** The house loan over 350 months has a calculated
   installment of 2,012.91 with interest not set, simple, or compound monthly;
   2,014.80 compound daily; 1,992.10 compound yearly.

### In a projection

8. **The mortgage runs its term.** Without the land, the house loan pays 24,161.40 in 2027,
   twelve installments, and owes 385,289.06 at the end of the year. It owes
   3,615.29 at the end of 2055. In 2056 it pays 3,634.91: the installment in
   January and a last payment of 1,621.46 in February, the 350th month. It is
   listed at 0 from 2056 on, and from 2057 has no row under Liability
   installments.
9. **The family loan ends in October 2033.** Without the land, it pays 4,800
   a year, owes 4,000
   at the end of 2032 and pays that in the ten months of 2033.
10. **An interest-only loan ends with its balance.** The land loan pays
    3,185.04 a year and still owes 181,999.83 at the end of 2030. Its 51st
    month is March 2031, so 2031 pays 182,796.08: two installments and a last
    payment of 182,265.24. Jan's cash, 45,414.24 at the end of 2030, cannot
    cover it; `projections.md` says what the projection does then.
11. **Selling the asset settles its loan.** Jan plans to sell the land in June
    2029 at 182,000. 2029 lists 183,592.42 for the land: six installments and
    181,999.90 settled. Cash ends 2029 at 43,153.30, against 41,560.68 had he
    kept it: the six installments not paid, and the 0.10 the sale left over.
    From 2029 on the land is gone and its loan is listed at 0.
12. **A projection takes on a loan.** Without the land, Jan adds a car loan of
    20,000 at 6% over 5 years, 386.66 a month, starting January 2028. Cash at
    the end of 2028 is 59,437.28 instead of 44,077.20: the 20,000 came in and
    4,639.92 of installments went out. The loan owes 16,463.89 then, and pays
    4,639.64 in 2032, its last year.
13. **Editing existing debt moves no cash.** Without the land, Jan changes the
    family loan's balance to 40,000 in a plan. Cash at the end of 2027 is
    37,038.60, as before; the loan owes 35,200.
14. **Paying a loan off.** Without the land, Jan sets the family loan to be
    paid off in 2028. 2028 lists 28,000 for it: twelve installments and 23,200
    settled in December. Cash ends 2028 at 20,877.20 and the loan is at 0.
15. **A loan with no installment.** Without the land, the family loan with an
    installment of 0 and a term of 24 months pays nothing in 2027 and 32,800
    in December 2028.
16. **Buying a financed asset.** Without the land, Jan buys a cabin in May
    2029 for 100,000 with 20,000 down, the rest at 5% over 10 years, 848.52 a
    month. 2029 pays eight installments, 6,788.16, and cash ends the year at
    24,327.64: the down payment and those installments are out, and no
    principal came in. The loan owes 75,817.90 then and pays its last
    installment in April 2039. Had he sold the cabin in September 2031 at
    100,000, 2031 would list 71,791.16 for it, nine installments and 64,154.48
    settled, and cash would end 2031 at 56,431.44 instead of 18,040.36.
17. **Weekly and yearly installments.** Without the land, the family loan at
    100 a week pays 5,200 a year. At 4,800 a year over 82 months it pays 4,800
    each December from 2027 to 2032 and the last 4,000 in December 2033.

### Today and the dashboard

18. **Carrying the loans forward.** Jan's snapshot is dated 1 December 2026.
    On 15 June 2027, 196 days later, six installments have fallen due on each
    loan: the house owes 388,656 with 344 months left, the land 182,000 with
    45, the family loan 30,400 with 76. On 1 June, 182 days later, only five
    have. Cash on 15 June is 32,068: 30,000 plus 196 days of the 3,853.56 a
    year left after expenses and installments.
19. **Debt service.** Jan's installments are 32,146.44 a year:
    (2,013.45 + 265.42 + 400) × 12. Income is 96,000 and expenses 60,000, so
    3,853.56 a year is saved, a savings rate of 4.01%.

## Open questions

Decisions that open pull requests make. Each rewrites its rule here when it
lands:

- **Which installments are FI outflows.** Every installment is one today.
  #504 counts only those of loans secured by an asset, takes a standalone
  loan's balance off investable net worth instead, and reads a projection
  year from the loans still paying in December.
- **A liability's start month and pay-off month are not read** (#456). A loan
  starting in June is taken out in January, and a pay-off in June settles in
  December. #524 makes both follow their month, with the interest of the part
  period a pay-off falls in, simple when interest options are not set. It also
  ends a term that is not a whole number of periods in the month it runs out:
  example 17's last 4,000 moves from December to October 2033. And it stores
  a start or purchase of "Now" in a plan as the month it is saved in.
- **Existing debt given a later start** is listed at 0 until that start and
  never pays its balance into cash (#458). #525 makes existing debt run from
  the projection's start whatever start it stores, and holds an imported
  asset or investment from the start whatever purchase or start it stores.
- **A loan with a term of 0 is never repaid in a projection.** Its
  installment is never taken and its balance stays for good. Carried forward
  to today its balance stays too, while cash is charged its installments; the
  runway pays it until nothing is owed. #467 and #471 make it a loan paid
  until nothing is owed everywhere, stored without a term.
- **When cash cannot cover a payment** the month's expenses are flagged, not
  the loan. #520 and #523 make the projection stop at the loan.
- **Carrying forward charges cash evenly**, so cash never pays the last
  period's larger payment, and **counts days, not months**. Example 18: from
  1 December to 1 June is five installments, not six. #468 charges cash what
  the loans paid, and has installments fall on fixed dates: the 1st of each
  month, 1 January, or each Monday. #532 keeps the rest: when cash cannot
  cover them it stops at 0 and nothing unpaid is carried.
- **A yearly installment falls in every twelfth month** from the month the
  loan runs from, while carrying forward (#468) pays it on 1 January. #532
  moves it to 1 January in projections too, and an engine PR implements it:
  example 17's installments then fall in January.
- **A loan has one rate.** A mortgage whose rate is fixed for some years and
  then changes cannot be entered. #532 stores the month a fixation ends on
  the loan in financial data and the rate after it in a projection, with
  extra repayments and a new installment as dated changes in a projection.
  They are the first block of #526's Part 2.
- **Kalkul stores a remaining term, which ages.** #532 makes the month a loan
  ends a contract date stored in financial data; storing it in place of the
  remaining term is the last step of #526's Part 1. What the form then shows,
  and whether to store the amount first borrowed, is not decided.

Behaviour no decision backs yet:

- **The switch and the line under the pair have no Figma frame.** The frames
  for the financial data cards and the imported override draw the ⇄ as a sign.
- **The line's thresholds**, more than two installments for the last payment
  and one whole period early, are a first guess.
- **A financed asset stored with a term and an installment of 0** is given
  the calculated installment when its financial data card opens. That rewrites
  a stored figure; whether it stays is not decided.
- **A settlement is listed as an installment.** In the year a loan is paid
  off or its asset sold, Liability installments and the cash flow include the
  whole settled balance, while the sale price is in neither. Example 11 shows
  a cash flow of −176,553.82 in a year Jan's cash went up.
- **The same field has two labels.** Principal or Outstanding balance, and
  Term on an imported asset against Remaining term on an imported liability.
- **A plan's liability can be saved with neither an installment nor a term.**
  A financed asset cannot.
- **Simple interest and compound at the installment cadence are the same.**
  The option changes a figure only for a cadence other than the installments'.

## Where this lives in the code

- Schemas: `profileLiabilitySchema` and `profileTangibleAssetSchema` in
  `src/lib/schemas.ts`.
- `src/lib/loan-pair.ts` holds the pair: `openLoanPair`, `editLoanPair` and
  `toggleLoanPair` are the three things a form does to it, `calculatedSide`
  is the side the switch's label names, and `loanPairNote` is the line under
  the fields.
- `src/lib/components/loan-pair-link.svelte` is the ⇄ and
  `src/lib/components/loan-pair-note.svelte` the line.
- Recorded forms: `src/lib/components/liabilities-editor.svelte` and
  `src/lib/components/tangible-assets-editor.svelte` (financial data).
- Recorded or designed, by `isImportedPlanItem`:
  `src/routes/(app)/plan/[id]/liability-edit-dialog.svelte` and
  `src/routes/(app)/plan/[id]/asset-edit-dialog.svelte`, the latter through
  `src/lib/components/tangible-asset-fields.svelte`.
- Interest and the calculated side: `installmentPeriodRate`,
  `installmentAmountForLoan` and `termYearsForLoan` in
  `src/lib/plan-projection.ts`.
- The schedule, existing debt, purchase and sale: `simulateLiability`,
  `financingToLiability` and the month loop of `getYearlyPlanProjection` in
  `src/lib/plan-projection.ts`.
- Carrying forward: `amortizeLoan` and `getCurrentProfile` in
  `src/lib/current-values.ts`.
- Snapshots: `snapshotBalances` and `withRecordedDebt` in
  `src/lib/snapshots.ts`; the History page's snapshot fields in
  `src/lib/snapshot-form.ts`; Quick update's rows in
  `src/routes/(app)/quick-update-dialog.svelte`.
- Dashboard totals: `getAnnualDebtServiceTotal` and `getInvestableNetWorth` in
  `src/lib/financial-totals.ts`.
- The worked examples are tests: 1 to 7 in `src/lib/loan-pair.test.ts`, 8 to
  17 in `src/lib/plan-projection.test.ts`, 18 in
  `src/lib/current-values.test.ts` and 19 in
  `src/lib/financial-totals.test.ts`.
