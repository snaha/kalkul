# Loans

Normative, present tense. This is how Kalkul models borrowed money: what a loan
is, what the user enters, what each edit does, and how a loan is paid, in a
projection and up to today.

Four other docs hold rules a loan takes part in, and this one points to them
instead of repeating them:

- `snapshots.md`: the date a recorded loan counts from, what editing its card
  does to its installment and term, and what a snapshot records of it.
- `projections.md`: a projection is a copy of financial data, how a change to a
  loan is modelled, the order of things within a month, the start month, what
  happens when cash runs out, the down payment of an asset a projection buys,
  and the sidebars.
- `net-worth.md`: which loans count against net worth and investable net worth.
- `financial-independence.md` and `runway.md`: installments as outflows.

## Two kinds of loan

- **A liability** is a loan of its own: a car loan, a student loan, money owed
  to family. It is an item in `liabilities`, and assets may secure it.
- **The financing of a tangible asset** is the loan secured by the asset: a
  mortgage on a house. It is not an item. It is a set of fields on the asset,
  present while the asset's status is Financed. The engine runs it as a
  liability of its own (`financingToLiability`), and every list names it after
  the asset.

Both have the same fields, are entered through the same rows of a form and are
paid the same way. A rule below holds for both unless it names one.

## Vocabulary

| Term in this doc | UI label                            | Field                                              | Meaning                                                                   |
| ---------------- | ----------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------- |
| Balance          | Outstanding balance, Principal      | `outstanding_balance`                              | What is owed: on its date in financial data, at its start in a projection |
| Balance date     | Balance date                        | `balance_date`                                     | The day the balance and the term are from; financial data only            |
| Rate             | Annual percentage rate              | `annual_rate`                                      | The nominal yearly interest rate, in percent                              |
| Frequency        | Installment frequency               | `installment_frequency`                            | How often an installment is paid: weekly, monthly or yearly               |
| Installment      | Installment amount                  | `installment_amount`                               | What is paid each period                                                  |
| Term             | Remaining term, Term                | `remaining_term`, `remaining_term_unit`            | How long the loan still runs, in years or months                          |
| Repayment        | Repayment                           | `repayment_type`                                   | How the loan is repaid: in installments, interest only or all at the end  |
| Security         | Secured by                          | `secured_by`                                       | The tangible assets that secure a liability                               |
| Start            | Start                               | `start`, `start_year`, `start_month`, `start_age`  | When a projection takes a liability on                                    |
| Pay-off          | Pay-off                             | `pay_off`, `pay_off_year`, `pay_off_month`         | When a projection settles a loan in one go                                |
| Down payment     | Down payment                        | `down_payment`                                     | The cash paid when a projection buys a financed asset                     |
| The pair         | Installment amount ⇄ Remaining term | `LoanPairAnchor`                                   | The installment and the term, one calculated from the other               |
| Existing debt    | "Local override" on its dialog      | id in `base.liabilities` or `base.tangible_assets` | A loan a projection was created with                                      |

The balance is labelled Principal on a liability a projection takes on, and
Outstanding balance everywhere else. The term is labelled Remaining term on
the financial data cards and on an imported liability, and Term on a liability
a projection takes on and on every asset dialog.

Kalkul stores what a loan was on one day: what was owed and how long it still
ran. What it owes on a later day is calculated from that. It does not store the
amount first borrowed or the day the loan began.

## Rules

### A loan is repaid in one of three ways

"Repayment" is chosen in every loan form, for a liability and for the loan of a
financed asset:

- **Installments** (`amortizing`, the default when nothing is stored): each
  installment pays the interest and part of the balance. While it is owed, such a
  loan needs an installment or a term, in financial data and in a projection: one
  with neither would never be repaid, which is what "All at the end" without a
  term says. A card in Financial data says "Enter an installment or a term" and
  is not saved until it has one; a projection's dialog cannot be saved.
- **Interest only** (`interest_only`): each installment pays exactly the
  period's interest, and the balance does not move.
- **All at the end** (`accruing`): nothing is paid, and the interest is added to
  the balance every month. Such a loan has no Installment frequency to choose
  and is stored as monthly.

On the last two:

- There is no installment to enter. The form shows what an interest-only one
  comes to; a stored `installment_amount` is not read.
- The whole balance falls due at the end of the term, at a pay-off or at the
  sale of the asset, whichever comes first. The form says so under the choice.
- The term is optional. Without one the loan stays owed until a pay-off or a
  sale, and is still owed at the end of a projection that has neither.
- The balance at the end is paid from cash and listed under Loans paid off, not
  as an installment. When cash cannot cover it, the projection says "Missing
  funds".

Changing how a loan is repaid keeps its term. Going back to installments
calculates the installment from the term.

### A loan's installment and term follow each other

This holds for a loan repaid in installments, in every form: the financial data cards, an imported loan's dialog
and the dialog of a loan a projection takes on.

- One of Installment amount and Term is always calculated from the other and
  the balance, rate and frequency.
- The side typed last is kept and the other is calculated. What is kept when
  the form opens depends on the form:
  - **A card in financial data keeps the installment**, which is what the
    contract says. A new balance or rate changes the term. A loan without an
    installment keeps its term.
  - **A projection's dialog keeps the term**, and so the month the loan ends. A
    new balance or rate changes the installment.
- Changing the balance, the rate, the frequency or the term's unit
  recalculates the calculated side. A new frequency on a card
  always keeps the term and calculates the installment.
- A loan nobody edits keeps the figures it has, agreeing or not.
- The ⇄ between the two fields is a sign, not a control.

The calculated installment is the one that repays the balance in equal
payments over the term, to two decimals. The calculated term is the nearest
whole number of installments, at least one, written in the term's own unit to
two decimals; the last payment clears what is left. A term within that rounding
of a whole number of installments counts as that many. Nothing is calculated
from a side that cannot describe a loan: an empty field, or an installment that
does not cover one period's interest. The other side then keeps the figure it
had.

### Interest

The rate is nominal and yearly. One period's interest is the balance times the
yearly rate divided by the installments in a year: 52 for weekly, 12 for
monthly, 1 for yearly. There is nothing else to choose. A bank that counts
interest daily, or compounds it on another schedule, differs slightly; the
installment from the contract can be typed as it is.

A loan has one rate for its whole term; a new rate is a pay-off and a new loan
(`projections.md`, "A change to a loan is a pay-off and a new loan").

### A loan is paid on its schedule

- Each period adds that period's interest to the balance and takes one
  installment off. A payment is never more than what is owed.
- The term counts the periods. The last one pays whatever is still owed,
  however large or small, so a loan ends with its term.
- A loan without a term is paid until nothing is owed, and grows when its
  installment does not cover the interest (`projections.md`, "A loan without a
  term is paid until nothing is owed").
- An installment that is too small therefore leaves a large last payment. One
  that does not cover the interest lets the balance grow until then. An
  installment of 0 pays everything, interest included, in the last period.
- An installment that is too large repays the loan before its term ends, and
  nothing is paid after.
- A term that is not a whole number of periods ends in the month it runs out,
  which settles what is left with the interest of the part period: 82 months of
  yearly installments is six installments and a last payment in the 82nd month.
- Installments fall on their cadence from the month the loan runs from:
  monthly every month, weekly 52 a year spread over the months, four in some
  and five in others. A yearly one falls on the loan's anniversary: a year
  after a projection takes the loan on, and in the month of the Loan start for
  existing debt. Existing debt without a Loan start pays in every twelfth month
  (`projections.md`, "A yearly installment falls on the loan's anniversary").

### What secures a loan

- The loan of a financed asset is secured by that asset, always and only.
- A liability is secured by the tangible assets picked in "Secured by", in
  financial data and in a projection: none, one or several, financed or not.
  The field is shown once there is a tangible asset.
- A liability is secured while at least one of its assets is held. Its balance
  then does not come off the investable net worth (`net-worth.md`) and its
  installments are FI outflows (`financial-independence.md`). With none, it is
  the reverse.
- In a projection, and in the runway's drawdown, the sale of the last of its
  assets pays the liability off. The sale of an earlier one changes nothing. A
  lender that wants the money back sooner is entered as a pay-off.
- An asset sold before the loan starts does not secure it, nor does a purchase
  the projection could not afford. An asset removed from the list no longer
  secures anything, and its removal pays nothing off.
- A loan that repays others is secured by everything that secured those, until
  the user picks something else, which may be nothing (`projections.md`, "A loan
  may repay other loans").

### When a loan runs in a projection

- **Existing debt** runs from the projection's start month. Nothing is paid
  into cash for it: that money is already in today's balances, however the
  projection has edited the loan since (`projections.md`, "Existing debt versus
  a loan the plan takes on").
- **A liability a projection takes on** pays its balance into cash in the
  month it starts and runs from there. One that starts "When projection starts"
  starts with the projection, as does one dated before it.
- **The loan of an asset a projection buys** runs from the month of the
  purchase. A purchase on a date or at an age, from the projection's start month
  on, takes the price less the balance owed out of cash. That is the down
  payment, as the dialog keeps the balance at the price less the down payment.
  The loan pays nothing into cash. A purchase the projection cannot afford does
  not happen, and neither does its loan (`projections.md`, "An asset added in a
  projection is bought there").
- An asset added with the purchase "When projection starts" is bought in the
  projection's first month, and its loan starts then. One dated before the
  projection is held as already owned: nothing leaves cash for it, and its loan
  runs from the projection's start month.
- A loan's payments leave cash in step 4 of the month, with the expenses
  (`projections.md`, "The projection runs month by month"). What happens when
  cash cannot cover them is decided there too, not here.
- A loan is listed among the liabilities for every year of the projection, at
  0 before it starts and after it is repaid. Its regular payments are listed
  under Liability installments in the years it pays them. The last payment of a
  loan repaid in installments is one of them, whatever it comes to.

### Pay-off and sale

- A loan with no pay-off, "Auto — at term", runs its whole term.
- "On specific date" pays that month's installment and then the rest of the
  balance from cash, in one go, with interest to that month
  (`projections.md`, "A loan follows its start and pay-off month"). The loan of
  a financed asset has a pay-off too, and the asset is kept.
- A pay-off before the start of a liability the projection takes on means the
  loan never happens: nothing is borrowed and nothing is paid. Existing debt
  with a pay-off before the projection is settled in the first month.
- Selling a financed asset pays that month's installment and then settles what
  is still owed; the sale price goes to cash, so cash ends up with the price
  less what was owed.
- What clears a loan in one go is listed under Loans paid off and is not in the
  year's cash flow: what a pay-off or a sale settles, and the balance of an
  interest-only loan or one repaid at the end when its term ends. That month's
  installment stays an installment.

### A loan is carried forward to today

A loan in financial data counts from its own balance date (`snapshots.md`,
"Loans"). The dashboard, and the Current projection's opening balances, show it
as of today (`getCurrentProfile`):

- Each installment due since the balance date adds its interest and comes off
  the balance, on the schedule above, the last one settling the rest. Monthly
  installments fall on the balance date's day of each month, yearly ones on its
  anniversary and weekly ones every seven days. A yearly loan with a Loan start
  is paid on the first day of that month instead.
- The same installments come off the remaining term, so the loan still ends
  when it did.
- However little of the term is left, one more payment settles the loan: the
  next installment of a monthly or weekly loan, and a month after the balance
  date for a yearly loan with less than half a month left.
- Cash pays each installment on the day it falls due, the last one in full
  (`projections.md`, "Cash pays what the loans paid"). When it cannot cover them
  the dashboard reads "Missing funds" (`projections.md`, "Today's cash that
  cannot cover what was paid"); the loan is paid down all the same.

### Snapshots and Quick update

- A snapshot records what each loan owed on its date and the term it had left.
  It never changes the loan (`snapshots.md`, "Loans").
- A financed asset's snapshot entry records its debt too. An entry without a
  debt means the asset was fully owned on that date.
- Quick update asks for cash and investments only, and records what each loan
  owes that day.
- A newer balance, from a statement, is typed on the loan's card in financial
  data with its date. One typed into a snapshot stands in History only.

### On the dashboard

- Net worth subtracts every loan. Investable net worth subtracts liabilities
  only; the loan of a financed asset stays out with the asset
  (`net-worth.md`).
- Every installment is an outflow in the savings rate and the runway. FI %
  counts only those of loans secured by an asset (`financial-independence.md`,
  `runway.md`). A loan with a balance of 0 costs nothing, whatever installment
  it still states.
- The runway pays no loan whose installment is 0: its balance is still owed,
  but nothing leaves cash for it (`runway.md`). The projection pays such a
  loan in its last period.

## Worked examples

The examples from 6 on use one household. Jan has cash of 30,000, a salary of
8,000 a month and living expenses of 5,000 a month, and three loans:

| Loan        | Kind                     | Balance | Rate  | Installment      | Term       |
| ----------- | ------------------------ | ------- | ----- | ---------------- | ---------- |
| House       | Financing, worth 401,000 | 391,949 | 4.5%  | 2,013.45 a month | 350 months |
| Land        | Financing, worth 182,000 | 182,000 | 1.75% | 265.42 a month   | 51 months  |
| Family loan | Liability                | 32,800  | 0%    | 400 a month      | 82 months  |

The land's installment covers little more than its interest, so it does not
agree with its term. The forms cannot enter it so; it stands for a loan stored
by an AI client and not edited since.

Projections start in January 2027 with inflation at 0, and assets have no value
rate, so every figure is nominal.

### The forms

1. **A new mortgage.** Financial data gets a new loan: 391,949 owed at 4.5%,
   monthly. Typing a remaining term of 350 months gives an installment of
   2,012.91. The statement says 2,013.45, and typing that leaves the term at 350
   months.
2. **A new rate.** The loan is opened again and its rate changed to 5%. On its
   card the installment stays 2,013.45 and the term becomes 401 months. In a
   projection's dialog the term stays 350 months and the installment becomes
   2,130.15.
3. **A rate the installment cannot cover.** On the card, a rate of 8% then
   leaves the term at 401 months, since 2,013.45 no longer covers the interest.
4. **An installment close to the interest is not an interest-only loan.**
   182,000 at 1.75% over 51 months, with 265.42 typed as the installment, gets
   a term of 7,744 months: the payment covers the interest and almost nothing
   else. Picking "Interest only" keeps the 51 months.
5. **An installment sets the term.** 12,000 at 0% over 2 years, with 1,000 a
   month typed as the installment, is a term of 1 year.
6. **A newer balance.** The family loan's balance is corrected to 30,100 on its
   card when 76 months are left. The installment stays 400 and 75 months are
   left; the last payment is 500.
7. **The rate is all there is to interest.** The house loan over 350 months has
   a calculated installment of 2,012.91: 4.5% a year is 0.375% a month.

### In a projection

8. **The mortgage runs its term.** Without the land, the house loan pays
   24,161.40 in 2027, twelve installments, and owes 385,289.06 at the end of the
   year. It owes 3,615.29 at the end of 2055. In 2056 it pays 3,634.91: the
   installment in January and a last payment of 1,621.46 in February, the 350th
   month. It is listed at 0 from 2056 on, and from 2057 has no row under
   Liability installments.
9. **The family loan ends in October 2033.** Without the land, it pays 4,800
   a year, owes 4,000 at the end of 2032 and pays that in the ten months of 2033.
10. **A last payment of almost the whole balance.** The land loan pays
    3,185.04 a year and still owes 181,999.83 at the end of 2030. Its 51st
    month is March 2031, so 2031 pays 182,796.08: two installments and a last
    payment of 182,265.24. Jan's cash, 45,414.24 at the end of 2030, cannot
    cover it, so the projection stops there with Missing funds.
11. **Selling the asset settles its loan.** Jan plans to sell the land in June
    2029 at 182,000. 2029 lists 1,592.52 for the land under Liability
    installments, six of them, and 181,999.90 under Loans paid off. The year's
    cash flow is +5,446.08. Cash ends 2029 at 43,153.30, against 41,560.68 had he
    kept it: the six installments not paid, and the 0.10 the sale left over.
    From 2029 on the land is gone and its loan is listed at 0.
12. **A projection takes on a loan.** Without the land, Jan adds a car loan of
    20,000 at 6% over 5 years, 386.66 a month, starting January 2028. Cash at
    the end of 2028 is 59,437.28 instead of 44,077.20: the 20,000 came in and
    4,639.92 of installments went out. The loan owes 16,463.89 then, and pays
    4,639.64 in 2032, its last year.
13. **Editing existing debt pays nothing in.** Without the land, Jan changes the
    family loan's balance to 40,000 in a plan. The term stays 82 months and the
    installment becomes 487.80 a month. Cash at the end of 2027 is 35,985.00
    instead of 37,038.60, lower by the larger installments; the loan owes
    34,146.40.
14. **Paying a loan off.** Without the land, Jan sets the family loan to be paid
    off in December 2028. 2028 lists 4,800 of installments for it and 23,200
    under Loans paid off. Cash ends 2028 at 20,877.20 and the loan is at 0.
15. **A loan with no installment.** Without the land, the family loan with an
    installment of 0 and a term of 24 months pays nothing in 2027 and 32,800
    in December 2028.
16. **Buying a financed asset.** Without the land, Jan buys a cabin in May
    2029 for 100,000 with 20,000 down, the rest at 5% over 10 years, 848.52 a
    month. 2029 pays eight installments, 6,788.16, and cash ends the year at
    24,327.64: the down payment and those installments are out, and no
    principal came in. The loan owes 75,817.90 then and pays its last
    installment in April 2039. Had he sold the cabin in September 2031 at
    100,000, 2031 would list 7,636.68 for it, nine installments, and 64,154.48
    under Loans paid off, and cash would end 2031 at 56,431.44 instead of 18,040.36.
17. **Weekly and yearly installments.** Without the land, the family loan at
    100 a week pays 5,200 a year. At 4,800 a year over 82 months it pays 4,800
    each December from 2027 to 2032 and the last 4,000 in October 2033, when the
    term runs out.

### Today and the dashboard

18. **Carrying the loans forward.** Jan's loans and his snapshot are dated
    1 December 2026. On 1 June 2027 six installments have fallen due on each
    loan: the house owes 388,656 with 344 months left, the land 182,000 with
    45, the family loan 30,400 with 76. On 31 May only five have. On 15 June
    the loans are as on 1 June, and cash is 33,245: 30,000 plus 196 days of the
    36,000 a year left after expenses, less six installments of 2,678.87.
19. **Debt service.** Jan's installments are 32,146.44 a year:
    (2,013.45 + 265.42 + 400) × 12. Income is 96,000 and expenses 60,000, so
    3,853.56 a year is saved, a savings rate of 4.01%.

### Interest only and all at the end

These use loans of their own, in projections from January 2025.

20. **Interest only.** 100,000 at 6% over 3 years pays 500 a month: 6,000 in
    2025 and in 2026, and 106,000 in 2027, the last installment with the whole
    balance. Without a term it pays 6,000 every year and still owes 100,000 at
    the end. Paid off in June 2026 instead, 2026 pays 103,000.
21. **All at the end.** 10,000 at 12% over 2 years pays nothing in 2025 and owes
    11,268 at its end. December 2026 pays 12,697. Without a term it owes 20,471
    at the end of 2030, with nothing paid.
22. **On the dashboard.** The first loan as of 15 January 2026 still owes
    100,000 on 20 June, with 2,500 paid from cash. The second owes 10,510, with
    nothing paid. The first counts 6,000 a year in the savings rate, the second
    nothing.
23. **In the runway.** 5,000 in cash against 500 a month of expenses and the
    first loan without a term lasts 5 months.

### What secures a loan

A flat worth 100,000 and a cottage worth 50,000, both fully owned, 10,000 of
cash, and a liability of 30,000 at 0%, 250 a month, secured by both. The
projection starts in January 2025.

24. **On the dashboard.** The investable net worth is 10,000 and the outflows
    3,000 a year. With nothing securing the loan they are −20,000 and 0.
25. **One asset sold, then the other.** The cottage is sold in June 2026: the
    loan runs on, and 2026 ends with 54,000 of cash and 24,000 owed. The flat
    sold in December 2027 pays off the remaining 21,000: cash ends at 130,000.
26. **A refinancing releases an asset.** A new loan repays the 26,750 owed in
    January 2026 and is secured by the cottage only. The cottage's sale in June
    2026 pays off the 25,250 left, and cash ends the year at 30,000. Secured by
    both, as by default, it still owes 23,750 at the end of 2026.
27. **In the runway.** With 1,000 of cash, nothing paid on the loan, 1,000 a
    month of expenses and asset sales on, the money lasts 121 months: 151,000
    less the 30,000.

## Open questions

A decision an open pull request makes. It rewrites its rule here when it lands:

- **An empty term is stored as a term of 0.** #471 stores such a loan without a
  term.

Behaviour no decision backs yet:

- **A secured loan repaid at the end does not show in FI %.** It has no
  installments, so it adds nothing to the outflows, and the loan of an asset is
  not taken off the investable net worth. Its growing balance therefore counts
  only when it is repaid.
- **A loan that changes how it is repaid**, such as a building loan that is
  interest only first, is a pay-off and a new loan. Whether it gets a way of its
  own is not decided.
- **A financed asset stored with a term and an installment of 0** is given
  the calculated installment when its form opens. That rewrites a stored
  figure; whether it stays is not decided.
- **The same field has two labels.** Principal or Outstanding balance, and
  Term on an imported asset against Remaining term on an imported liability.
- **An AI client's `update_profile` stores a loan's installment and term as
  given**, agreeing or not. Whether it should derive one from the other is not
  decided.

The questions about a loan's date and about debts in a snapshot are in
`snapshots.md`.

## Where this lives in the code

- Schemas: `profileLiabilitySchema` and `profileTangibleAssetSchema` in
  `src/lib/schemas.ts`.
- `rederiveLoanPair` in `src/lib/loan-pair.ts` calculates one of the pair from
  the other; `openingAnchor` picks the side a card keeps when it opens.
  `setRepaymentType` and `storedRepayment` there change and store how a loan is
  repaid; `scheduledInstallment` in `src/lib/plan-projection.ts` is what it pays.
- Forms: `src/lib/components/liabilities-editor.svelte` and
  `src/lib/components/tangible-assets-editor.svelte` (financial data);
  `src/routes/(app)/plan/[id]/liability-edit-dialog.svelte` and
  `src/lib/components/tangible-asset-fields.svelte` (projections).
- Interest and the calculated side: `installmentPeriodRate`,
  `installmentAmountForLoan` and `termYearsForLoan` in
  `src/lib/plan-projection.ts`.
- Security: `securingAssets` in `src/lib/loan-security.ts`, and
  `resolvePlanLoans` in `src/lib/plan-projection.ts`. The field is
  `src/lib/components/secured-by-field.svelte`.
- The schedule, existing debt, purchase and sale: `simulateLiability`,
  `financingToLiability` and the month loop of `projectPlan` in
  `src/lib/plan-projection.ts`.
- Carrying forward: `loanOn` in `src/lib/loan-balance.ts`, applied to a profile
  by `withLoansOn` in `src/lib/snapshots.ts` and `getCurrentProfile` in
  `src/lib/current-values.ts`.
- Snapshots: `snapshotBalances` in `src/lib/snapshots.ts`; the History page's
  snapshot fields in `src/lib/snapshot-form.ts`; Quick update's rows in
  `src/routes/(app)/quick-update-dialog.svelte`.
- Dashboard totals: `getAnnualDebtServiceTotal` and `getInvestableNetWorth` in
  `src/lib/financial-totals.ts`.
- The worked examples are tests: 1 to 7 in `src/lib/loan-pair.test.ts`, 8 to
  17 in `src/lib/plan-projection.test.ts`, 18 in
  `src/lib/current-values.test.ts`, 19 in `src/lib/financial-totals.test.ts` and
  20 to 23 in `src/lib/loan-repayment.test.ts` and 24 to 27 in
  `src/lib/loan-security.test.ts`.
