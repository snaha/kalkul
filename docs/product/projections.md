# Financial data and projections

Normative, present tense. This is the one-way rule the rest of the product is
built on: projections read financial data and never write it. Moved here from
AGENTS.md on 2026-10-29; the rules are unchanged.

## Two kinds of data

**Financial data** is what the user has today: the profile's cash, investments,
tangible assets, liabilities, incomes, expenses and transfers.

A **projection** (a "plan", `Portfolio` in code) is a scenario computed from it.
The dependency is one-way: projections read financial data, they never write it.

## Vocabulary

| Term in this doc   | UI label                     | Code                                                                                          |
| ------------------ | ---------------------------- | --------------------------------------------------------------------------------------------- |
| Financial data     | Financial data, Quick update | `Profile`, written through `updateProfile`                                                    |
| Projection         | Projection, plan             | `Portfolio`                                                                                   |
| Base               | not shown                    | `Portfolio.base`, the financial data the plan was created from                                |
| Outdated           | "Financial data has changed" | `isPlanOutdated`                                                                              |
| Current projection | Current projection           | `buildCurrentProjectionPlan`, built fresh on every read                                       |
| Down payment       | Down payment                 | `down_payment` on a tangible asset added in a projection                                      |
| Pay-off            | Pay-off                      | `pay_off`, `pay_off_year`, `pay_off_month` on a liability or a financed asset in a projection |
| Imported           | "Local override"             | an item whose id is in its list in `base`, `isImportedPlanItem`                               |
| Birth month        | Date of birth, in Settings   | `Profile.birth_date`, a month and a year                                                      |
| Cost basis         | not shown                    | `costBasisNominal` in the projection run, `costBasisByItem`                                   |

## Rules

### Financial data is edited in exactly three places

The Financial data pages (`src/routes/(app)/financial-data/`, plus the
onboarding editors that share their components), Quick update
(`confirmBalances`), and the History page (`saveSnapshot`, `deleteSnapshot`),
where saving the latest snapshot sets the profile's balances and cash flows.
Nothing under `src/routes/(app)/plan/` and no
projection-side MCP tool may call `updateProfile`, `confirmBalances` or
`saveSnapshot`. An ESLint rule in `eslint.config.mjs` rejects profile writes
under the plan routes.

### A projection is a copy

A projection is built on a copy of financial data taken when it is created, or
on nothing when the user chooses not to start from their current finances. The
`Portfolio` holds that copy: `cash_amount` and its own `investments`,
`tangible_assets`, `liabilities`, `incomes`, `expenses` and `transfers`.

Whatever the user changes while working on a projection lands on that copy
only, including cash, edits, duplicates and deletes. "Delete" inside a
projection means "this projection no longer has it"; the item stays in
financial data and in every other projection.

The reverse holds too: a projection's items stay out of financial data and out
of every other projection. Current-data readers (totals, the dashboard,
snapshots, Quick update, onboarding) never see a projection's items.

### A projection does not follow financial data

After creation a projection does not change when financial data does. The
`base` is the financial data it was created from, kept untouched.
`isPlanOutdated` (`src/lib/plan-base.ts`) compares it with current financial
data so the plan page can say the projection is outdated.

The plan page says so in a yellow bar across the top, under the navbar: "Your
financial data has changed since this projection was created, so the numbers
may be out of date." Its "I understand" button hides the bar on that
projection for the rest of the browser session (`sessionStorage`). It is back
when financial data changes again, and in a new session for as long as the
projection is outdated.

Bringing a projection up to date with current financial data is a planned
feature, not built yet. When it comes, `base` is the common ancestor of the
three-way merge.

**Never write `base` after creation.** Only `createPlan` and
`buildCurrentProjectionPlan` set it. No dialog, store method or MCP tool may
change it; an update that touched it would make the outdated check and the
future merge lie. The one exception is `repairStoredData`, which brings a
stored `base` up to the current schema exactly as it does the profile: a repair
changes the shape of what was recorded, not what the user had, and leaving
`base` behind would make the outdated check report the repair as a change.

### Financial data carries no planned timing

When something starts, ends, is bought, sold or paid off is a modelled change.
It lives on the projection's copy of the item, never on the profile. A profile
item is always already running: start `immediately`, end `never`,
pay-off at term, no exit or sale date, and never one-time. `profileSchema`
rejects anything else, so a new projection always starts every financial-data
item at the plan's start with no end.

The month a loan was taken out is a date of its contract, not planned timing,
so financial data holds it (see "A yearly installment falls on the loan's
anniversary").

A pay-off of a financed asset's loan is planned as well, and is rejected in
financial data like a liability's.

Stored data from before this rule is repaired on load: every plan first takes
its copy of the items it included, timing intact, and only then is the profile
stripped. An item that is running on the repair date is set to running; one
that has not started yet, or has already ended, been sold or been paid off, is
dropped from financial data with a console warning. The plans keep their timed
copies.

### Existing debt versus a loan the plan takes on

The engine tells a loan the plan takes on from debt the user already carries by
one fact: whether the liability's id is in `base.liabilities`. Never by dates
or names. A new loan pays its balance into cash in the month it starts; existing
debt pays nothing in, however the plan has edited it since.

Existing debt has no start. It is owed from the projection's first month, its
dialog offers no Start, and a start stored on the plan's copy of it is not
read. Saving the dialog drops such a start (`storedLiabilityStart` in
`src/lib/liability-form.ts`).

### A yearly installment falls on the loan's anniversary

| UI label   | Field                               | Meaning                                                             |
| ---------- | ----------------------------------- | ------------------------------------------------------------------- |
| Loan start | `taken_out_year`, `taken_out_month` | The month a loan the user already carries was taken out             |
| Start      | `start` and its year, month or age  | The month a projection takes a loan on                              |
| Purchase   | `purchase` and its year, month, age | The month a projection buys a financed asset, and takes on its loan |

- A loan paid yearly pays one installment a year, in the month it was taken
  out, from the year after. It pays nothing in the month it is taken out.
- A loan a projection takes on counts from its start month, and the loan of
  an asset added in a projection from the purchase month. One that starts or
  is bought before the projection, and an asset added with no purchase date,
  counts from the projection's start month. A Loan start stored on either is
  not read.
- Debt the user already carries, standalone or behind an asset already owned,
  counts from its Loan start. The field shows on the loan's card in financial
  data, and in the projection's dialog for an imported loan, while the
  installment frequency is Yearly. The forms store it for a yearly loan only,
  and only once both the year and the month are picked. A button beside the
  field empties it. One stored on a loan
  paid monthly or weekly is not read.
- Without a Loan start, such a loan pays in every twelfth month from the
  projection's start month, and on the dashboard on the anniversary of its
  Balance date.
- Each installment is charged a whole year of interest, wherever it falls in
  the projection.
- A pay-off, a sale and a term in months count from the same month as the
  installments. Between two installments, the interest is that of the months
  since the last anniversary: December to the next January is one month. In
  the month the loan is taken out no interest is owed yet. A term of 18 months
  ends 18 months after the loan is taken out or, for existing debt with a Loan
  start, after its last anniversary before the projection. When that is before
  the projection, the loan is settled in the projection's first month.
- A loan taken on in the projection's first month, with a term as long as the
  projection, still owes its last installment at the end: it falls due in the
  month after.
- The dashboard carries a loan forward on the same dates: an installment is
  paid on the first day of the Loan start month. Cash pays it that day, and
  the last one with whatever is left. One due on the day the
  balance is from is taken as already paid, and one due today as paid.
  The Current projection opens with the installments due before its first
  day paid; one due on that day is paid in its first month. A saved
  projection opens with the balances as last recorded.
- Monthly and weekly installments do not read the Loan start: they fall every
  month a loan runs, from its first.

### A change to a loan is a pay-off and a new loan

A loan has one rate, one installment and one term. Nothing changes them from a
date. What a lender calls a new fixation, an extra repayment, a new installment
or a refinancing is modelled the way the lender books it: the old loan is paid
off and a new one is taken out. The new loan says which loans it repays, and the
month and the amount follow from that (see "A loan may repay other loans").

- A longer term with nothing else changed is not a new loan: the term is
  edited.
- A loan may also be paid off from cash with no new loan. A liability has a
  Pay-off date in "Pay-off"; the loan behind a financed asset has
  one in "Financing details", and the asset is kept.
- A pay-off of a financed asset's loan settles it from cash in its month,
  after that month's installment. Dated before the loan's first month, which
  only an MCP tool can write, it settles in that first month. A sale in that
  month or before it settles the loan from the proceeds instead.
  The asset's value, property tax and sale are untouched.
- A pay-off is listed under Loans paid off and is not in the year's cash flow.
  It can be what the projection stops at (see "The projection stops at its first
  error").

### A loan may repay other loans

| UI label                   | Field                                 | Meaning                                                                                     |
| -------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------- |
| Repays                     | `repays_ids`                          | The loans this one pays off in the month it starts: liabilities, and financed assets' loans |
| Principal: What is owed    | `repays_principal` absent             | It borrows what those loans owe then; `outstanding_balance` is not read                     |
| Principal: Specific amount | `repays_principal: 'specific_amount'` | It borrows `outstanding_balance`                                                            |
| Installment ⇄ Term         | `repays_keeps`                        | Which of the two stays as entered while the principal follows: `term` or `installment`      |

- Only a liability added in a projection repays other loans. Debt the plan was
  created with never does, and financial data rejects the fields: the change
  happens in a month of a plan.
- Each loan named is paid off in the new loan's start month, after that
  month's installment. It needs no Pay-off of its own: its dialog reads "Paid
  off in January 2026 by New mortgage." in place of the Pay-off row. A Pay-off
  or a sale dated earlier still comes first.
- The new loan borrows what those loans owe then, so the amount is never
  typed and follows every later edit: of an old loan's balance, rate or
  installment, and of the new loan's start. Of Installment ⇄ Term, the side the
  user edited last is kept and the other follows from the principal, the
  installment in whole cents. A new loan that is interest only or repaid at the
  end has no installment to follow (`loans.md`).
- What is owed is everything due in that month beyond the regular installment.
  An interest-only loan refinanced in the month its balance falls due therefore
  passes the whole balance on.
- With "Specific amount" it borrows the amount typed. Less than what is owed
  is an extra repayment: cash pays the rest. More is a top-up: the rest stays
  in cash.
- The principal is paid into cash before the old loans are paid off that same
  month, so the change itself needs no cash. Cash is still checked for the
  whole pay-off, so an extra repayment the plan cannot afford stops the
  projection at the old loan.
- What the new loan covers of a pay-off is not listed. Only what cash paid is:
  that month's installment under Liability installments, and the part an extra
  repayment left to cash under Loans paid off. The new loan's principal is not
  income.
- The month of the change still pays the old loan's last installment, and the
  new loan's first when it is paid monthly or weekly.
- One loan may repay several, as a consolidation. It borrows what they owe
  together, and a typed amount pays them in the order they were picked. One
  that owes nothing by then adds nothing.
- A loan that repays others may be repaid in turn, so a mortgage refixed every
  few years is a chain, and an edit of one fixation carries down it.
- A loan is repaid by one loan at most. The dialog does not offer a loan that
  another one already repays, nor one that repays the loan being edited, and a
  projection in which two loans repay the same one is rejected.
- A loan that finds nothing owed in its start month is not taken out: it
  borrows nothing and stays listed at 0. That is so when every loan it names
  was sold with its asset or paid off earlier, starts later than it does,
  belongs to a purchase the plan could not afford, is gone from the
  projection, or names it back. Its dialog says so under Principal.
- The new loan is secured by everything that secured the loans it repays, and so
  is the loan that repays it in turn. "Secured by" shows it, and picking
  something else, or nothing, releases the rest (`loans.md`, "What secures a
  loan").
- Deleting the new loan needs no question: the loans it repaid run their terms
  again. Deleting a loan that another repays asks what becomes of that one.
  "Delete all" removes it too, and the loan that repays it in turn. "Delete
  this one only" keeps it. One that still repays other loans goes on following
  them. One with none left becomes an ordinary loan of what it borrowed, on the
  terms it ran on and secured by the assets that are left.
- A Pay-off date and a new liability with a typed principal, with no Repays,
  still work as two unrelated items. Nothing then keeps the amount or the
  month right.

### The liabilities breakdown lists every loan

A projection's per-year liabilities breakdown (`liabilitiesByItem`, the plan
page's Liabilities rows and the MCP `get_projection` output) lists every
liability, so its rows add up to the liabilities total. That includes the loan
behind each financed tangible asset: one row per asset, named after it and
carrying the asset's id as `assetId`. A loan stays listed at 0 while it is not
owed: before a planned purchase, after it is paid off or settled by a sale, and
when the plan could not afford the purchase.

### A loan without a term is paid until nothing is owed

A loan's term is optional. With a term, the loan runs for that many
installments and the last one settles whatever is left. Without one (stored as
`remaining_term: 0`), the loan has no scheduled end: each period adds the
interest and takes the installment off, until nothing is owed, and the last
installment is only what is left. If the installment does not cover the
interest, the debt grows for as long as the projection runs. With no
installment at all nothing is paid and the whole interest is added each
period; at 0% such a loan stays at the balance entered.

Interest that is not paid joins what is owed at the end of its installment
period and earns interest from then on. How fast
an unpaid loan grows therefore depends on its installment frequency: 1,000 at
10% owes 1,100 after a year on a yearly cadence and 1,104.71 on a monthly one.

A loan that is never paid down is repaid by giving it an end: a planned
pay-off date in a plan, which settles what is owed then, interest included, or
a term, whose last installment does the same.

A loan with any term left, however short, is not a loan without one. Carried
forward to today, it keeps that term until a payment settles it.

The same holds for the loan behind a financed asset, and for the balances
carried forward to today on the dashboard. The runway is the exception: a loan
with no installment is not paid there and its balance does not move
(`runway.md`).

### The left sidebar lists what the plan is made of

The plan page's left sidebar is where a plan's items are added and edited; the
right sidebar is where their figures are read. It has two sections, Cash flows
(Transfers, Income, Expenses) and Assets (Cash, Investments, Tangible assets,
Liabilities), with no tabs and no search.

- A section's Add button opens the type picker. The + on a group, shown on
  hover or focus and always on a touch screen, adds an item of that type
  directly, skipping the picker. A group with no items still shows, so its
  first item can be added.
- A click on an item opens its edit dialog. Cash is a single row that opens
  the plan's opening cash balance.
- A cash flow shows the amount as entered: a rate for a recurring one
  ("1,000 EUR/m"), the bare amount for a one-time one, "Max" for a transfer of
  the whole balance. An icon marks an amount that follows inflation.
  The amount field in the dialog carries the same unit: "EUR/m" for a
  recurring flow, following its frequency, and "EUR" for a one-time one.
- A recurring flow repeats every so many months or years ("Repeat every",
  `repeat_every` periods of `frequency`; an absent count is 1). Its unit
  shows the count when it is not 1: 300 every 3 months reads "300 EUR/3m".
  The projection does not yet pay it on that cadence: it spreads the yearly
  total evenly over the months, so 300 every 3 months is paid as 100 a month
  (#490). The dialog's occurrence count is the number of payments the flow
  stands for, counted over the whole plan and rounded once: 1,500 every 3
  years over 36 years is 12 occurrences and 18,000. When the plan is not a
  whole number of periods the count times the amount is not the total, since
  the total is what the months paid: 1,500 every 5 years over 36 years is 7
  occurrences and 10,800, and a flow that pays anything counts once at least.
  A recurring "Max"
  transfer stores the count and shows it in its label, but sweeps when it
  did before; its cadence is #490 too.
- An asset shows its name only. The entered value is just where the plan
  starts; the value in the selected year is in the right sidebar.
- When the projection stops at an error, a "Missing funds" summary sits above
  the sections, and the two rows it names are red: the balance that ran short
  (Cash or an investment) and what it could not cover (see "The projection
  stops at its first error").
- On the Current projection nothing can be edited: the items open nothing and
  every add offers to start a plan instead.
- Both sections start open and their groups closed.
- Hovering an item shows on the chart when it is active: the bars of its
  active years keep their colours, every other bar is desaturated and faded.
  It is a mouse's hover: a tap or keyboard focus highlights nothing, and
  opening the item's dialog drops the highlight. It works the same on the
  Current projection.
  - A cash flow is active in the years the projection lists it in: from start
    to end for a recurring one, whatever its frequency, and the single year
    of a one-time one. The chart is yearly, so a flow that starts or ends
    within a year highlights that year.
  - An investment, a tangible asset or a loan is active in the years it is
    worth or owes something: at the end of the year or of the one before, so
    the year of a sale or of a last installment counts, and a loan also in
    the years it is paid in. What the plan opens with counts in its first
    year, by the rule the projection opens its balances with: held from the
    plan's first month, so not one it buys or takes on later, and not one sold
    before it starts.
  - Hovering one of those also greys the other categories, and of its own
    category keeps only its share of each year's bar: its value at the end of
    the year over the category's, at the end of the segment nearer the
    baseline. A year it ends at 0 has no coloured part. A financed tangible
    asset keeps the loan behind it as well, as its part of the liabilities.
  - Cash is there every year: its segment keeps its colour in all of them,
    the other categories go grey and no bar fades.
  - A projection that stops at an error has no years after the stop, so the
    highlight ends there.

### The right sidebar shows one year in three sections

The plan page's right sidebar describes the selected year. It opens on the
current year, clamped to the plan's range, and the year moves with the slider,
the previous and next buttons, or a click on a bar. Every amount is in the
chart's terms: real, deflated to the plan's first year.

| UI label               | Field / code                                                     | Meaning                                                               |
| ---------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| Net worth              | `netWorth`                                                       | As in `net-worth.md`                                                  |
| Cash flow              | `cashFlow`                                                       | Income less what the year costs                                       |
| Income                 | `totalIncome`, `incomesByItem`                                   | The incomes that fire in the year                                     |
| Expenses               | `expensesByItem`                                                 | The expenses that fire in the year                                    |
| Liability installments | `installmentsByItem`, `totalInstallments`                        | The installments paid on each loan in the year                        |
| Fees and taxes         | `investmentFeesByItem`, `transferTaxByItem`, `propertyTaxByItem` | Investment fees, transfer tax and property tax paid in the year       |
| Transfers              | `transfersByItem`                                                | What left the source of each of the plan's transfers                  |
| Loans paid off         | `loansPaidOffByItem`                                             | What cash paid to clear a loan in one go                              |
| Investable net worth   | `investableNetWorth`                                             | The investable net worth of `net-worth.md`                            |
| Runway                 | `runwayYears`                                                    | The dashboard's drawdown on the year's closing balances (`runway.md`) |

- Net worth lists cash, investments, tangible assets and liabilities, the last
  three opening to one row per item. The rows add up to the headline.
- Cash flow is income less what the year costs: the expenses, the loan
  installments, and the fees and taxes. Money a new loan pays into cash is not
  income and is not counted; neither are transfers, which only move money
  between the plan's own balances, nor loans paid off, which take the same
  amount off cash and off the debt. The fees and transfer tax are counted
  although they do not leave cash (they come off a return or a transfer), so
  the groups under Cash flow add up to it.
- Expenses lists each expense by its name. Liability installments lists the
  installments paid on each loan, named after the loan: a standalone loan by its
  name, the loan behind a financed asset by the asset's.
- Loans paid off comes last, under Transfers, and shows only in a year with one.
  It lists what cash paid to clear each loan in one go: at a pay-off, at the
  sale of its asset, or when the balance of a loan not repaid in installments
  falls due (`loans.md`, "Pay-off and sale").
- Fees and taxes lists, in this order:
  - "<investment> fees": what an investment lost to fees in the year, its TER
    taken off its growth plus the entry fee on
    what was paid in and the exit fee on what was taken out, the planned buy
    and sell of the investment included. The TER is charged each month the
    balance grows, the first year's months included.
  - "<transfer> tax": the estimated tax a transfer deducted.
  - "<asset> property tax": the property tax of a taxed asset. It is the
    yearly amount entered as "Yearly property tax" (`property_tax`), paid as
    entered: it does not follow inflation or the asset's value.
- A row opens the dialog of its item, the same one its row in the left
  sidebar opens: Cash opens the cash balance, a fees row its investment, a
  tax row its transfer, and a property tax row, the loan behind a financed
  asset, its installments and its pay-off open the asset. On the Current projection,
  where nothing can be edited, the rows open nothing.
- Only what is active in the year is listed among the cash flows: an income or
  expense outside its dates, a paid-off loan and a sold asset have no row.
- Transfers shows what left each source: the amount to withdraw, or the
  amount to deposit with its fees and tax on top. The planned buy and sell of an asset are
  not transfers the user entered and are not listed.
- Investable net worth is the figure the dashboard's financial independence
  is measured on, with the year's FI % and runway under it. Both are the
  dashboard's own calculations on the year's closing balances and the flows
  still running as it closes (`financial-independence.md`, `runway.md`), with
  the withdrawal rate and the runway settings saved on the dashboard. The
  runway is capped at "100+ years" like the dashboard's; FI % reads as a dash
  without outflows and the runway when there is nothing to pay.
- Each headline carries a badge with its change against the year before as a
  percent of that year's magnitude, and the amount of the change in a tooltip
  ("+12,000 EUR vs 2029"), on hover or tap. There is no badge in the plan's
  first year, or when the year before was 0.
- Net worth starts open and the other two sections closed. What is open stays
  open as the year changes.

### An imported item is edited as a local override

An item the projection was created with is imported; one added in the plan is
not. The plan dialogs tell them apart by one fact: whether the item's id is in
its list in `base` (`isImportedPlanItem`), the same fact the engine uses for
existing debt. An imported item's dialog opens with a "Local override" notice
(edits stay in this projection; it calls an income, expense or transfer "this
cash flow" and anything else "this asset") and has no name field. Every dialog, imported or not,
keeps its less-used fields in sections. A section starts closed unless it holds a stored value that is not the default (a fee, a
value rate or property tax, a planned sale, a pay-off date, a start, end or
change over time) or an empty one that keeps the dialog from being saved (a financed asset with
neither a term nor an installment). For an imported item:

| Item           | Always shown                                                         | Section                                            | Not shown              |
| -------------- | -------------------------------------------------------------------- | -------------------------------------------------- | ---------------------- |
| Investment     | Initial balance, Annual return                                       | Fees                                               | Start                  |
| Tangible asset | Initial value, Status, Outstanding balance when financed             | Financing details (financed), Value & tax, Sale    | Purchase, Down payment |
| Liability      | Outstanding balance, frequency, rate, Installment ⇄ Remaining term   | Pay-off                                            | Start, Principal       |
| Income/expense | Schedule, Repeat every, Amount, Adjust for inflation, the totals box | Timeline (Start, End, Change over time), recurring |                        |
| Transfer       | From, To, Amount, switches, Type, Repeat every, timing, breakdown    |                                                    |                        |

A dialog cannot be saved while a value it needs is missing: an amount for an income, expense or
transfer, a value for a tangible asset, and a balance owed for a liability or a financed asset. A
financed asset also needs a term or an installment, since a loan with neither is never repaid; one
added in the plan whose down payment covers the whole price says so beside the down payment. An
investment may be saved empty, to be fed by transfers, and cash may be 0.

A loan paid yearly also shows Loan start when it is imported: under the Installment ⇄ Remaining
term row of a liability, and in Financing details of a financed asset.

Financing details of a financed asset ends with a Pay-off row, imported or not, like the
liability's: "Auto — at term" or "On specific date" with a year and a month. A pay-off dated
before the projection's start month, or before the purchase month of an asset added in the
plan, cannot be saved. A loan that
another loan repays shows that loan and its month in place of the row, and its section starts open.

A liability added in the plan has a Repays row under its name once the projection has another loan:
a select of the other liabilities and the financed assets that takes several. With a
loan picked, the Principal row is a select, "What is owed" or "Specific amount", beside the amount,
which cannot be edited while it follows; under it the dialog says what is owed, on which loans and
in which month, or that nothing is owed and the loan is not taken out. Such a loan can be saved
while nothing is owed. Deleting a liability or a financed asset that another loan repays opens a
question in place of the confirmation: "Delete all", "Delete this one only" or "Cancel" (see "A loan
may repay other loans").

Balances and values are as of the projection's start. A field that is not
shown keeps whatever the item stores, except the Start of an imported
investment or liability and the Purchase of an imported tangible asset, which
saving the dialog drops. An imported item is not renamed in a
projection: its name is the one financial data gives it. An item added in the
plan keeps the name and its start or purchase, with the same sections: Fees for an investment,
Financing details (financed), Value & tax and Sale for a tangible asset, Pay-off for a
liability, Timeline for a recurring income or expense. A transfer has no section: under From and To
come the amount, "Adjust for inflation" and "Deduct estimated tax" with its rate, then Type with the
date or "Repeat every", and for a recurring transfer Start, End and Change over time, always shown. Financing details holds the down
payment too, and opens as soon as Financed is picked. The amount comes first, right under the name
(under From and To for a transfer), and the start or purchase after it.
The cash dialog always shows the notice, since
a plan's opening cash is always copied from financial data. The planned sale of a tangible asset is
the same field for both. An investment has no exit in any dialog: money leaves it through a transfer,
whose "Max" amount empties it.

### An asset added in a projection is bought there; an imported one is already owned

**Added in the plan.** The asset is a purchase the plan makes, so the dialog
asks for the purchase date, the purchase price, the payment method and,
whenever that is Financed, the down payment: the cash paid at purchase. The
balance owed is the purchase price less the down payment, recomputed when
either is edited, and the installment or term follows from it. Nothing fills
the down payment in from the price: a new asset opens with it empty, so an
untouched one is financed in full. The user may change it whether the purchase
is in the past or the future; the projection reruns from its first year either
way.

**Imported.** The asset is already owned, so there is no purchase and no down
payment. The dialog opens with a "Local override" notice (edits stay in this
projection) and shows what financial data knows, as of the projection's
start: the Initial value, the Status (Fully owned or Financed) and, when
financed, the Outstanding balance, which is edited directly. Editing the
value does not change the balance, so an asset owing more than it is worth
keeps its balance.

An imported asset has no purchase date. It is owned, and its loan runs, from
the projection's first month, and nothing leaves cash for it. A purchase
stored on the plan's copy of it is not read and does not stop the dialog
saving; saving the dialog drops it (`storedPurchase` in
`src/lib/tangible-asset-form.ts`). A sale date is read: selling an imported
asset is a plan edit.

An imported investment is already held in the same way: it is held from the
projection's first month and nothing leaves cash for it. A start stored on the
plan's copy of it is not read, does not stop the dialog saving, and is dropped
when the dialog saves (`storedInvestmentStart` in `src/lib/investment-form.ts`).
A transfer's preview counts the years it has been held from the projection's
start.

An asset an MCP tool wrote into a plan with a balance but no down payment
opens at the price less the balance owed. Financial data does not store a
down payment: `profileSchema` rejects it, and the MCP `update_profile` and
`upsert_plan_item` descriptions say which copy carries which field.

**When projection starts.** An investment or asset added in the plan with a
start or purchase of "When projection starts" (`immediately`, or none) is
bought with cash in the plan's first month, as a dated purchase in that month
would be: its balance or price leaves cash, and when cash cannot pay for it
the projection stops there, naming it. A financed one pays its down payment
and its loan starts that month. An imported item with the same start is
already owned: it is in the balances the plan opens with and costs nothing.
An added item with an exit or sale before the plan's first month is never
bought.

### "Now" is the month it is picked in

A plan item starts "When projection starts" (`immediately`), on a date or at
an age. "Now" in a Start or Purchase field is not stored: picking it stores
the current month as a date, and the dialog shows a start dated in the
current month as "Now" until another option is picked. From the next month
on it shows the date. So a plan does not change by itself as months pass.

The month then counts as any date does. A start before the plan's first month
is part of what the plan opens with. From the first month on, the plan makes
the change in that month: it buys an investment or asset with cash, takes on
a loan or starts a flow. A new plan starts on the first of the next month, so
"Now" picked while making it falls before its first month and the item is
part of what the plan opens with, while one added with "When projection
starts" is bought in the first month. In a plan that has
already started, "Now" is a purchase made this month.

### An age is reached in the birthday month

A start or end "when your age is N" on an income, expense or transfer resolves
to a month, not a year: the month the user turns N, from the birth month and
year in the profile. A start at an age runs from that month. An end at an age
runs until the month before it, so a flow ending at an age and one starting
at the same age hand over with no gap and no overlap. With a January birthday
an end at an age leaves no month in that year, and the flow stops with the
previous year. The previews in the dialogs count the same months.

A start and an end at the same age, or an end at an earlier age, is an empty
range: `profileSchema` rejects it and the dialogs say so under the end age,
as they do for a same-year date range that ends before it starts. An end at
an age reached in the plan's first year is rejected the same way when no
month of that year is left before the birthday.

A planned purchase or sale timed by an age happens in the birthday month, so
a sale at 60 pays for an expense that starts at 60. A loan the plan takes on
at an age is taken out in the birthday month too.

### The projection runs month by month

A projection steps month by month, from its start month through December of
its last year, and reports a figure per year. The plan's end date only names
its last year: the last year always runs through December.

Each month, in this order:

1. Investments and tangible assets grow by a month: (1 + yearly rate)^(1/12).
   An investment's rate is its APY net of TER; an
   asset's is its value rate, or inflation when it has none. What a balance
   holds at the start of the month earns that month, so money moved in during
   a month earns from the next.
2. Income is paid into cash, and so is the principal of a loan the plan takes
   on that month.
3. Transfers run, the planned buy of an asset first and its planned sale last.
   A transfer moves all of its amount or nothing. What the source has to
   cover is what leaves it (see "A transfer's amount is what leaves or what
   arrives"). A "Max" transfer out of an empty source moves nothing.
4. Loan installments, a twelfth of each year's property tax and the expenses
   are paid from cash, in that order, the expenses in the order they are
   listed.

The first thing a month cannot pay for stops the projection there (see "The
projection stops at its first error").

A recurring amount is spread evenly over the months it runs: 1,200 a year is
100 a month. A one-time item is paid in its month, a planned purchase in its
start month (January when it has none) and a planned sale in its sale month
(December when it has none); one timed by an age, in the birthday month. A loan's installments fall on its cadence from
the month it runs from: monthly every month, a yearly one on the loan's
anniversary (see "A yearly installment falls on the loan's anniversary").

A year's balances are those at the end of its December; its flows are the sum
of its months.

### A transfer's amount is what leaves or what arrives

| UI label             | Field                    | Meaning                                                                    |
| -------------------- | ------------------------ | -------------------------------------------------------------------------- |
| Amount to withdraw   | `amount_basis: withdraw` | The amount leaves the source; fees and tax come off it on the way          |
| Amount to deposit    | `amount_basis: deposit`  | The amount reaches the destination; the source gives up fees and tax too   |
| Max                  | `transfer_all`           | Whatever the source holds when the transfer runs; fees and tax come off it |
| Deduct estimated tax | `deduct_tax`, `tax_rate` | Tax at that rate on the gain in what leaves an investment                  |
| Transfer breakdown   | `transferBreakdown`      | What the transfer moves over the projection, leg by leg                    |

- A transfer has three costs. The source's exit fee and the estimated tax
  come off what leaves the source; the destination's entry fee comes
  off what is paid in. An entry fee is Fixed, the default and what a fee
  stored without a type is, or Percentage, like an exit fee: a share of the
  deposit, or an amount off it that takes at most the whole deposit. On a
  recurring transfer a fixed fee is charged on the deposit of each month the
  transfer runs in (see the open questions). The tax is the rate times the gain share of what
  leaves, before the exit fee (#483); the gain share comes from the source's
  cost basis, below. Cash has no fees and no gain.
- A new transfer is an amount to withdraw, and so is one that stores no
  `amount_basis`. The link beside the label switches between the two and
  keeps the number. Max has no amount, so it has no link.
- An amount to withdraw is what leaves the source. The destination receives
  it less the three costs.
- An amount to deposit is what the destination receives. The source gives up
  the amount with the three costs on top: for a percentage entry fee _n_, a
  percentage exit fee _x_ and a tax of _t_ of what leaves, amount / (1 − _n_)
  / (1 − _x_ − _t_); a fixed exit fee _F_ makes it (amount / (1 − _n_) + _F_)
  / (1 − _t_). A fixed entry fee _E_ goes on top of the amount in place of the
  division by (1 − _n_): (amount + _E_) / (1 − _x_ − _t_).
- A source that holds less than what has to leave it stops the projection
  there, for either kind of amount. To empty a source, use Max or enter its
  balance as an amount to withdraw.
- The breakdown is read off the projection run with the dialog's values in
  place of the stored transfer, at its place among the plan's transfers (a
  new one runs after the others), so it shows what the plan will show: what
  the transfer moves before the projection stops, when it stops, and for Max
  the balance it would sweep on its date. It lists what is withdrawn, each cost that is not
  zero ("Fees: None" when there is none) and what is deposited. A recurring
  transfer shows totals over the projection, with the number of transfers
  and the first and last month they ran in. The number is approximate for a
  weekly or yearly transfer and for one that repeats every several periods,
  whose amount is spread over the months it runs in: it is rounded, and at
  least one. "Nothing is transferred in this
  projection." shows only when the transfer never runs.
- With "Adjust for inflation" on, a one-time amount to withdraw is shown in
  today's money with its inflation adjustment above what is withdrawn; an
  amount to deposit shows what is deposited in today's money below it. A
  recurring one shows today's money under the totals: both for an amount to
  withdraw, the deposited one for an amount to deposit. An adjustment under
  one unit of currency reads "<1".
- When the projection, run with the dialog's values, stops at this transfer,
  the dialog opens with the "Missing funds" alert above the label. It goes
  away as soon as the values can be covered.
- The breakdown starts collapsed each time the dialog opens, and cannot be
  opened until the dialog can be saved.
- The carry-forward of balances to today (`current-values.ts`) moves a
  recurring transfer the same way, without the tax.

### A transfer is taxed on the gain above what was paid in

A transfer out of an investment that deducts tax pays its tax rate on the
share of what it takes out that is gain. The gain is what the investment holds
beyond its cost basis: what was paid into it and is still in it. The cost
basis follows average cost, the same for every investment and not shown to
the user:

- A balance the plan opens with counts as paid in, since its purchase price
  is not known. So does an investment's balance on the month the plan buys it.
- Money paid in, after any entry fee, adds to the cost basis. Money
  arriving from another investment counts as paid in at what arrives.
- Growth adds to the balance and not to the cost basis: that is the gain.
- A withdrawal takes out the same share of the cost basis as of the balance,
  taxed or not, so the share that is gain does not change.

The share of a withdrawal that is gain is 1 − cost basis ÷ balance, taken
before the withdrawal, and 0 when the balance is below its cost basis. The
tax is the tax rate times that share of what leaves (the _t_ of "A transfer's
amount is what leaves or what arrives"): it comes off an amount to withdraw
and off a "Max" sweep, and goes on top of an amount to deposit. The breakdown shows the gain whatever the rate,
0% included. The cost basis is nominal, never adjusted for inflation, since
tax is due on the nominal gain. The transfer dialog's breakdown is read from
the projection, so its tax changes with every other flow into or out of the
source.

### The projection stops at its first error

| UI label      | Field / code             | Meaning                                                           |
| ------------- | ------------------------ | ----------------------------------------------------------------- |
| Missing funds | `error` of `projectPlan` | The first thing the plan could not pay for, and the month it fell |
| (the source)  | `error.sourceId`         | The balance that ran short: Cash, or an investment                |
| (the item)    | `error.item`             | What it could not cover                                           |

- A projection has an error when a month cannot pay for something:
  - a transfer whose source holds less than what has to leave it: the source
    is its From, the item the transfer;
  - the purchase of an investment or a tangible asset the plan buys, when
    cash does not hold its price or down payment: the source is Cash, the
    item the asset;
  - an installment, a property tax or an expense cash cannot pay in full,
    taken in the order they are paid in: the source is Cash, the item the
    loan (for the loan behind a financed asset, the asset), the taxed asset
    or the expense.
- Everything a loan takes out of cash counts as its installment here: a
  scheduled installment, a planned pay-off (of a liability, or of the loan
  behind an asset that is kept), and the last scheduled payment,
  which settles whatever is still owed. A loan is therefore never paid down
  with money the plan did not have: in the last year shown it still owes what
  it owed. The settlement of a loan by the sale of its asset is not an error
  when the proceeds cover it, since they arrive in the same month before it;
  when cash and the proceeds together fall short, it is, and names the asset.
- The projection stops at the first error. Only that one is shown; the next
  shows once it is fixed.
- The years before the year of the error are projected as usual. The year of
  the error and every year after it have no figures, although part of that
  year ran: a year's balances are those at the end of its December.
- The message reads "Missing funds: <source> can't cover <item> in <month>.
  The projection stops there until this is fixed.", with the month as "Mar
  2046". The source and the item open their dialogs, the asset for a loan
  behind one; on the Current projection, where nothing can be edited, they
  are plain text.
- The left sidebar shows it above the sections, and the rows of the source
  and the item are red.
- The chart draws no bar from the year of the error on. A warning triangle
  sits on the baseline in that year and the baseline runs red from it to the
  end of the projection. Hovering one of those years shows the message in
  place of the year's figures.
- Those years can still be selected. The right sidebar then shows the
  message in place of its three sections.
- A dialog opened for the source or the item starts with the message as an
  alert, above the local override notice: the cash dialog when cash ran
  short, an investment's when it ran short or could not be bought, a tangible
  asset's when its purchase, its loan or its property tax could not be paid,
  a liability's, an expense's and a transfer's. The name of the item the
  dialog is for is plain text; the other name closes the dialog and opens its
  own. A transfer's dialog works the alert out from its own values, so it
  goes away once they can be covered; the others show the plan as saved.
- A dashboard thumbnail draws the bars up to the stop and leaves the rest of
  the plan's years empty. The MCP tool `get_projection` returns the error
  with the years before it.
- The landing page's sample comparison does not stop. It projects with
  `stopAtFirstError: false`, which skips what cannot be paid for, carries a
  cash shortfall to the next inflows and flags the year, and it would mark
  such a year on its chart and in its caption. The sample it ships with has
  none: both of its projections pay for every year. Nothing in the app
  projects this way.

### A loan follows its start and pay-off month

| UI label | Field / code                                      | Meaning                                   |
| -------- | ------------------------------------------------- | ----------------------------------------- |
| Start    | `start`, `start_year`, `start_month`, `start_age` | The month a loan the plan takes on begins |
| Pay-off  | `pay_off`, `pay_off_year`, `pay_off_month`        | The month the rest of the loan is settled |

- A loan the plan takes on begins in its start month: the given month of a
  date or the birthday month of an age. Its
  balance is paid into cash that month and its installments fall on their
  cadence from it, so a monthly loan pays its first installment that month. A
  start before the plan's first month begins with the plan.
- A loan with a pay-off date is settled in that month: the installment due
  that month is paid, then whatever is still owed, interest to that month
  included. Nothing is paid or owed afterwards.
- Between two installments, the interest to that month is the interest of the
  part of the installment period that has run: a yearly loan paid off six
  months after its last installment owes half a period's interest. The
  same holds when a pay-off or the
  sale of a financed asset settles its loan.
- A term that is not a whole number of periods ends in the month it runs out,
  which settles what is left with the interest of the part period, as a
  pay-off would. A pay-off after that month finds nothing owed.
- A pay-off in the month the loan starts borrows and repays it in that month.
  A pay-off before the start means a loan the plan takes on is never taken
  out. The dialog does not accept a pay-off before the start month of a loan
  the plan takes on.
- Existing debt is still owed when the plan starts, so a pay-off dated before
  the plan's first month settles it in the first month, after that month's
  installment. The dialog does not accept a pay-off before the plan's first
  month; one after the plan's last year is accepted and the loan runs to the
  end of the plan.

### A projection starts in its start month

A projection's first year has only the months from its start month on. What
happened earlier that year is already in the balances the plan opens with, so
nothing before the start month is paid or received again.

A projection steps from the first day of a month, never from a day inside
one. One taken now (a new plan, the Current projection, and "Now" in a plan's
settings) starts on the first of the next month, or today when today is the
first. The balances it opens with are today's and already hold the days of
the current month that have passed, so starting in the current month would
count those days twice.

The Current projection opens with the balances carried forward to its start,
the same carrying the dashboard does up to today (`getCurrentProfile`): cash
with the income and expenses of the days in between and the installments due
in them, investments with their growth and transfers, loans paid down from
their own date (`snapshots.md`). So no day falls between its balances and the
first month it pays, and none is counted twice. An installment due on the start
itself is left to the first month. When the balances were recorded on that very
day, with the installment already paid, it is put back on both the loan and
cash. A yearly loan without a Loan start opens with it paid, since its next
installment is in the projection's twelfth month.

- A recurring income, expense or transfer runs from the start month, even
  when it starts "immediately" or on an earlier date that year.
- A one-time item dated before the start month does not happen.
- A loan runs from the start month: its installments fall on their cadence
  from there, a yearly one on its anniversary, and the rest of its term
  follows on. A loan the plan takes on runs from its own start month instead,
  when that is later.
- Property tax is paid a twelfth a month, so the first year pays for its
  months only.
- Balances grow from the start month.
- A one-time date, or an end date, in the first year before the start month
  is rejected in the dialogs, since it would never happen.
- FI % and runway are measured on the yearly rate of the flows still running
  as the year closes (`financial-independence.md`, `runway.md`), so a first
  year of a few months needs no scaling of its own.

### A typed installment gives whole installments

In a projection's dialogs a typed installment gives the nearest whole number of
installments, at least one, and the last payment clears what is left. A loan of
1,800 at 0% with 500 a year runs for 4 years and ends with 300. A term rounded
to two decimals stands for the whole installments it was rounded from: 0.17
years of a monthly loan is 2. A new balance in these dialogs keeps the
remaining term and calculates the installment, unless an installment was typed
since the dialog opened.

### Cash pays what the loans paid

Carried forward to today, cash pays exactly what each loan's schedule paid
since the balances were last recorded, for liabilities and the loans of
financed assets alike.

- Each installment leaves cash on the day it falls due (`snapshots.md`,
  "Loans"), and nothing leaves in between.
- The last payment of a loan leaves cash with whatever was still owed. A
  payment moves cash and debt together, so net worth changes by the interest
  alone.
- A loan that is repaid costs nothing afterwards.
- A yearly loan whose term is not a whole number of years ends on the day its
  term runs out, with the interest of the part year, as in a projection. A
  monthly or weekly loan with any term left has at least one installment.
- Income, expenses, growth and transfers are carried by the day.

### Today's cash that cannot cover what was paid

The dashboard does not stop the way a projection does, since it shows one
day. It says the same thing in the same words.

- Carried forward to today, a loan is paid on its schedule whether or not cash
  could pay it: what is owed falls by every installment that fell due.
- When the expenses and installments since the balances were last recorded
  take cash below zero, after the income and the transfers into cash of the
  same days, cash has no figure. The Cash row of the net worth card reads
  "Missing funds" in red, and an alert above the dashboard's cards reads
  "Missing funds: Cash can't cover your expenses and installments since
  <date>. It is not shown until you update your balances.", with the Quick
  update button. On the dashboard the alert takes the place of the "Last
  updated" notice and cannot be dismissed. The History page keeps the notice.
- A transfer out of cash never makes cash short: it is cut to what cash
  holds, where a projection would stop at it.
- Every other figure counts cash as 0: net worth, total assets, FI %, runway,
  the History chart's last point, and the cash that Quick update and the
  History page's Add snapshot dialog suggest.
- Cash short by less than half a unit of currency is not short.
- Recording the balances clears it: Quick update, a new cash figure in
  financial data, or any other edit of a balance there, which records every
  balance as carried to today and so records cash as 0. A Quick update that
  leaves cash untouched clears it as well: the snapshot holds cash as unknown
  and the profile's cash becomes 0 (`snapshots.md`).
- Every flow runs at today's amount over the whole stretch since the record.
  A changed income, expense or transfer therefore changes what was paid, and
  can clear Missing funds or cause it with nothing recorded.
- The Current projection opens with cash at 0 when cash is short on its first
  day, the first of next month, and stops at the first month it cannot pay,
  as any projection does. Cash can still have a figure on the dashboard
  then.

### Inflation counts months

A projection's today's money is the money of its start month. Prices rise by
the plan's inflation rate a year, a month at a time: an amount paid `n` months
after the start month costs (1 + rate)^(n / 12) as much.

- An income, expense or transfer set to "Adjust for inflation" is entered in
  today's money. Each payment is that amount times the factor of the month it
  is paid in: every month of a recurring flow, the transaction month of a
  one-time one. A payment in the start month is the amount as entered.
- Any other flow is paid as entered, every month.
- Every payment's figure in today's money (incomes, expenses, transfers,
  installments, property tax), in the right sidebar and in the dialog's "in
  today's money", divides it by its own month's factor. A flow that adjusts
  for inflation therefore reads as entered; one that does not shrinks month
  by month.
- A year's balances (cash, investments, assets, loans) are divided by the
  factor at the end of its December, `n` + 1 months after the start month. A
  tangible asset that follows inflation keeps its value; idle cash loses a
  little every month.
- "Change over time" (a yearly raise or cut) still steps once a year, from the
  flow's own start year.
- Amounts are shown in whole units, so a small amount shows the monthly steps
  only once they add up to a unit.

### When a feature seems to need a projection to write financial data

The answer is a projection-level setting, never a profile write. Raise it
rather than papering over it.

## Worked examples

1. **An edit in a projection stays there.** Claire's financial data has an ETF
   contribution of 1,200 a month. In her "Retire at 50" she raises it to
   1,500. Financial data still says 1,200, her other plan keeps its own
   figure, and the dashboard's savings rate is computed from 1,200.
2. **Financial data changing does not reach a projection.** Claire then changes
   the contribution to 1,300 in Financial data. Both plans keep what they had.
   The plan page marks both as outdated, because their `base` says 1,200 and
   financial data now says 1,300.
3. **Delete inside a projection.** Claire deletes the rental apartment from
   "Buy a holiday home in 2030". The apartment is still in Financial data and
   in "Retire at 50". The dashboard's tangible assets total still
   includes it.
4. **Timing lives on the plan.** Jan's pension starts at 65. It is not
   something Jan has today, so it does not exist in the financial data at all;
   it exists only on the retirement plan, with its start age. A new plan
   created from the financial data does not have it.
5. **A plan takes on a loan.** Claire adds a 20,000 loan to a plan. In the
   plan's first year cash goes up by 20,000 less that year's installments. If
   she instead edits her existing renovation loan's balance from 14,500 to
   30,000 inside the plan, cash does not move; only the debt and its schedule
   change.
6. **A down payment lives on the projection.** Claire adds a financed car to a
   plan and types a price of 30,000. The down payment stays empty, so the car
   is financed in full. She types 5,000 down: the loan is 25,000 and the
   installment re-derives. Her house (420,000, 235,000 owed) came from
   financial data, so its dialog has no down payment: it shows an initial
   value of 420,000 and an outstanding balance of 235,000. Changing the value
   there to 430,000 leaves the plan's loan at 235,000; typing a balance of
   200,000 makes the plan's loan 200,000 and re-derives the installment,
   while Financial data still says 235,000 owed.

7. **Every loan is in the breakdown.** A plan starting in January holds a standalone loan of
   1,000 paid off at 250 a year, and a house financed with 3,000,000
   outstanding paid off at 300,000 a year, both at 0% interest, both from
   financial data with no Loan start. Its first year
   lists "Loan" at 750 and "House" at 2,700,000, the house's row marked as tied
   to the house; they add up to the liabilities total of 2,700,750. From the
   fourth year "Loan" stays listed at 0.
8. **An age is a month.** Jan is born in March 1979. In his plan the salary
   ends at 60 and the pension starts at 60. In 2039 the salary pays January
   and February and the pension March to December: twelve months of income,
   none of them doubled. Were Jan born in January, the salary's last month
   would be December 2038. A flow set to run from 45 to 45 is rejected in
   the dialog, since it would have no month to run.

9. **A year's cash flow.** A salary of 60,000 a year, rent of 24,000, a house
   taxed 2,000 a year and a car loan repaid at 500 a month. Income reads
   +60,000; Expenses −24,000 (rent); Liability installments −6,000 (the car
   loan); Fees and taxes −2,000 ("House property tax"); Cash flow is +28,000.
   A transfer of 10,000 from cash to an ETF with no fees shows 10,000 under
   Transfers and changes none of these. The year after the loan is paid off,
   Liability installments has no row and Cash flow reads +34,000: the badge
   shows 21.4% up and its tooltip "+6,000 vs" the year before.
10. **Fees and taxes.** An ETF of 10,000 at 5% with a 1% TER grows at 4% a
    year, compounded monthly; the 1% it does not earn is listed as "ETF fees":
    97.79 in a first year from January and 101.71 in the second, and the cash
    flow is that much lower.
    Paying 1,000 into an ETF with a 2% entry fee lists "ETF fees" at 20 in
    that year, and so does a fixed entry fee of 20: an entry fee, like an exit
    fee, is Fixed (an amount off the deposit, the default) or Percentage (a
    share of the deposit), and never more than the deposit itself. A fixed
    fee comes off the deposit of each month a transfer runs in: 1,000 a month
    into a fund with a fixed entry fee of 20 pays in 980 a month, 11,760 a
    year, and 1,200 a year pays in 100 − 20 = 80 a month. A transfer named "Sell" that deducts tax on what it takes
    out of an investment lists that tax as "Sell tax", and it comes off the
    cash flow. With an ETF that opens at 100,000 at 10% in January 2025 and a
    15% tax rate, a sale in January 2027 finds it grown 25 months:
    1 − 1.1^(−25/12) ≈ 18.0% of it is gain. As 1,000 to withdraw, "Sell tax"
    reads 27.01 and 972.99 arrives; as 1,000 to deposit, 1,027.76 leaves the
    ETF and "Sell tax" reads 27.76.
11. **Inflation by the month.** A projection starts in November 2026 with 2%
    inflation. A one-time transfer of 100 that adjusts for inflation costs 100
    in November 2026, 100.17 in December 2026, 100.33 in January 2027 and
    102.17 in December 2027; the breakdown reads "Amount (in today's money)
    EUR 100" each time, with "Inflation adjustment <EUR 1" for the first
    three and "+EUR 2" for the last. A salary of 1,000
    a month that adjusts for inflation pays 1,001.65 in December 2026 and
    1,003.31 in January 2027, and the right sidebar shows 12,000 of income in 2027.

12. **A plan that starts in November.** It opens with 10,000 of cash, a
    salary of 1,000 a month, rent of 400 a month and a transfer of 500 a
    month into an ETF, all starting "immediately", and a car loan of 12,000
    repaid at 1,000 a month. The first year has November and December only:
    Income +2,000, Expenses −800, Liability installments −2,000, and 1,000
    under Transfers. The loan's remaining 10,000 is repaid over the next
    year's ten months. A one-time expense dated March of the first year never
    happens.

13. **FI % and runway in a first year of two months.** A plan that starts in
    November opens with 120,000 of cash and pays rent of 1,000 a month, with
    no inflation. The first year pays 2,000 and ends with an investable net
    worth of 118,000. The rent still runs in December, at 12,000 a year:
    runway 118,000 / 12,000 = 9.8 years, and at the default 4% FI % is
    118,000 / 300,000 = 39%. The next year pays 12,000 and ends at 106,000: runway 8.8
    years, FI % 35%.

14. **The Current projection on 26 November.** Cash was last recorded on 20
    November at 10,000, with a salary of 5,000 and expenses of 3,000 a month.
    The projection starts on 1 December and opens with the cash carried there:
    11 days at 24,000 a year, 10,000 + 24,000 × 11 / 365.25 = 10,723. Its first
    year has December only: Income +5,000, Expenses −3,000, cash 12,723. On
    1 November it would start that day, with November and December.

15. **Growth by the month.** A plan starts in November 2026 with an ETF of
    10,000 at 6%. At the end of 2026 it holds 10,000 × 1.06^(2/12) = 10,097.6,
    and at the end of 2027 10,000 × 1.06^(14/12). A transfer of 1,000 into it
    in March 2027 earns from April. A plan holding no cash with rent of 100 a
    month and a one-time income of 1,200 in December stops at the rent in
    January: the year adds up, but January's rent cannot be paid.

16. **The first unpaid item is named.** A plan from January 2025 holds 1,100
    of cash and pays rent of 400 and food of 300 a month, listed in that
    order. January is paid, and so is February's rent; the projection stops
    with "Cash can't cover Food in Feb 2025". With 300 of cash it stops at
    the rent in January. With a loan installment of 200 a month as well, 100
    of cash stops at the loan and 500 at the rent, since the installment is
    paid first; and a house taxed 100 a month stops 250 of cash at the house,
    after the installment and before the rent.

17. **A sale at an age.** Born in March 1965, with an ETF of 50,000 at 0% sold
    at 60 and rent of 1,000 a month from 60, in a plan from January 2025 with
    no cash. The ETF is sold in March 2025, the month the rent starts: the
    projection does not stop and 2025 ends with cash at 50,000 − 10 × 1,000 = 40,000.

18. **An amount to withdraw and an amount to deposit.** Fund has a 2% exit
    fee and Other a 1% entry fee, and neither grows. A one-time
    transfer of 1,000 from Fund to Other as an amount to withdraw takes 1,000
    out of Fund, loses 20 to the exit fee and 9.80 to the entry fee, and pays
    970.20 into Other. As an amount to deposit it pays 1,000 into Other:
    1,030.72 leaves Fund, 20.61 of it the exit fee and 10.10 the entry fee.
    With a fixed exit fee of 5 and cash as the destination, 1,005 leaves.
19. **Tax on either amount.** A fund opens at 1,000 in January 2025, doubles
    every year and is sold into cash in January 2026, with tax at 30%. It
    holds about 2,119 that month, of which 1,000 was paid in, so 52.8% of
    what leaves is gain. As 1,000 to withdraw the breakdown reads "Tax (on
    EUR 528 estimated gain) -EUR 158" and 841.58 is deposited. As 1,000 to
    deposit, 1,188.24 is withdrawn, the tax is 188.24 on a gain of 627.47,
    and 1,000 is deposited. 2,100 to deposit would need 2,495.30, so the
    projection stops there, while 2,100 to withdraw runs and deposits
    1,767.32.
20. **A recurring transfer the source runs out for.** 1,000 a month out of
    2,500 of cash with no income runs twice, and the projection stops in
    March 2025. The breakdown reads "2 transfers from Jan 2025 to Feb 2025",
    2,000 withdrawn and 2,000 deposited.
21. **The breakdown of one of two transfers.** With 1,000 of cash, two
    one-time transfers of 800 out of cash stand in the plan for June 2027, A
    before B. The projection runs A and stops at B. A's dialog reads 800
    withdrawn; B's reads "Nothing is transferred in this projection." A
    yearly transfer of 1,200 that runs from September to December 2027 only
    reads "1 transfer from Sep 2027 to Dec 2027" and 400 withdrawn.
22. **Missing funds.** The transfer of example 20, named "Savings", opens
    with "Missing funds: Cash can't cover Savings in Mar 2025. The projection
    stops there until this is fixed." The 2,100 to deposit of example 19
    names the fund and Jan 2026. A Max transfer out of an ETF that holds
    nothing moves nothing and stops nothing.
23. **A projection that stops.** A plan from January 2025 to 2030 draws 100 a
    month from an ETF of 2,900 that does not grow. The 30th transfer, in June
    2027, cannot be covered: "ETF can't cover Drawdown in Jun 2027". The
    chart shows 2025 and 2026, with cash at 2,400 at the end of 2026, a
    triangle at 2027 and a red baseline to 2030; selecting 2027 or later
    shows the message in the right sidebar; ETF and Drawdown are red on the
    left. With 7,200 in the ETF it runs to the end. A fund of 5,000 bought in
    March 2026 by a plan holding 1,000 of cash stops with "Cash can't cover
    Fund in Mar 2026".
24. **What was paid in is not taxed.** A plan starts in January 2025 with an
    ETF of 10,000 at 7% and pays 500 into it each month of 2025 and 2026.
    In January 2027 it holds 24,399.79, of which 22,000 was paid in, so
    9.84% of it is gain. A sale of 1,000 to deposit that deducts 30% tax
    takes 1,030.40 out of it, and the tax is 30.40. The cost basis falls by
    the same share as the balance, 1,030.40 ÷ 24,399.79 of it, to 21,070.94.
25. **A loan the plan cannot pay.** A plan from January 2025 holds 600 of
    cash and owes 1,000 at 0%, debt from financial data with no Loan start,
    repaid at 250 each December for four years.
    December 2025 and 2026 are paid, leaving cash at 350 and then 100 and
    the debt at 750 and then 500; December 2027 is not: "Cash can't cover
    Loan in Dec 2027", and the chart ends at 2026 still owing 500. The same
    1,000 with a planned pay-off in December 2026 and 400 of cash stops there,
    owing 1,000 at the end of 2025. A loan of 10,000 with nothing to pay for
    two years falls due whole in December 2026; with 5,000 of cash it stops
    there. A house worth 100,000, financed with 50,000 still owed and sold
    in June 2026 by a plan with no cash, settles the loan from the proceeds
    and ends 2026 with 50,000 of cash. Worth 30,000, it stops in June 2026:
    "Cash can't cover House in Jun 2026".
26. **Hovering an item shows its years.** On a plan from 2025 to 2030, a
    salary that ends in December 2027 highlights 2025 to 2027 and a one-time
    expense in June 2028 highlights 2028. A boat bought in January 2026 and
    sold in June 2028 highlights 2026 to 2028, with nothing coloured in 2028,
    which it ends at 0. Bonds of 5,000 added in the plan with a
    start in January 2028 are worth 0, 0, 0, 5,000, 5,000, 5,000 and highlight 2028 to
    2030, not 2025. Savings of 5,000 held from the start and moved to cash in
    March 2025 highlight 2025 only, and so does a car bought in 2020 and sold
    in May 2025. Existing debt of
    10,000 with a planned pay-off in December 2024 is settled in January 2025
    and highlights 2025. An ETF of 3,000 beside bonds of 1,000 keeps three quarters of
    the investments segment in every year. A house with 48,000 owed on it,
    beside a loan with 24,000 owed, keeps two thirds of the liabilities
    segment.
27. **"Now" in a plan that has started.** A plan from January 2027 holds
    5,000 of cash. In June 2027 an investment of 1,000 at 0% is added with a
    start of "Now", stored as June 2027: the plan buys it then, and 2027
    ends with 4,000 of cash and 1,000 invested. Opened in 2028, it still
    buys it in June 2027, and the dialog shows June 2027. With no cash the
    plan stops: "Cash can't cover Investment 1 in Jun 2027".
28. **Added with "When projection starts".** A plan from January 2027 holds
    5,000 of cash and adds an investment of 1,000 at 0% that starts "When
    projection starts": the plan buys it in January 2027, and 2027 ends with
    4,000 of cash and 1,000 invested. With no cash the plan stops: "Cash
    can't cover Investment 1 in Jan 2027". A tangible asset of 1,000 bought
    the same way ends 2027 with 4,000 of cash and an asset worth 1,000. The
    same investment or asset imported from financial data costs nothing: 2027
    ends with 5,000 of cash beside it. With an entry fee of 10%, 900 of the
    added investment's 1,000 is invested. Added with an exit in June 2026,
    before the plan starts, it is never bought: 5,000 of cash and nothing
    invested.
29. **A loan from December.** A plan from January 2025 takes on 1,200 at 0%,
    repaid at 100 a month for a year, starting in December 2026. December
    pays 1,200 into cash and the first 100 out: 2026 ends with 1,100 owed and
    1,100 of cash. The other eleven installments are paid by November 2027.
    Taken out at 48 by someone born in March 1979 instead, it starts in March
    2027, pays ten installments that year and owes 200 at its end.
30. **A pay-off in January.** Existing debt of 1,000 at 12%
    costs 10 a month, which is only its interest. With a pay-off in January
    2026 the plan pays 120 in 2025 and 1,010 in 2026: January's installment
    and the 1,000 under Loans paid off. With a pay-off in June 2025 it pays 1,060 that year and
    nothing after. Repaid at 120 a year instead, no installment is due before
    December: a pay-off in June 2025 still pays 1,060, the 1,000 and half a
    year's interest, and one in November 1,110. In a plan that starts in June
    2025 with 5,000 of cash, existing debt of 1,000 at 0% with a pay-off
    dated March 2025 is settled in June: the year pays 1,000 and ends with
    4,000 of cash and nothing owed.
31. **A term in months on a yearly loan.** In a plan from July 2025, existing
    debt of 1,000 at 12%, repaid at 120 a year with 18 months
    left, pays its installment in June 2026. Its term runs out in December
    2026, which settles the 1,000 with half a year's interest: 2026 pays 1,180
    and nothing is owed after. A pay-off in March 2027 changes nothing.
32. **A yearly loan paid off after a month.** A plan from January 2025 with
    100 of cash takes on 1,000 at 12%, repaid at 120 a year,
    from December 2026 with a pay-off in January 2027. The first yearly
    installment would fall in December 2027. January pays the interest of one
    month: 2026 ends with 1,100 of cash and 1,000 owed, and 2027 pays 1,010
    and ends with 90 of cash.
33. **Existing debt has no start.** Financial data holds 1,000 of cash and a
    loan of 1,000 at 0%, repaid at 250 a year for four years. The plan's copy
    of the loan carries a start of January 2027. The plan from January 2025
    owes 750, 500, 250 and then nothing, as it would with no start: nothing is
    borrowed in 2027 and the debt is never missing from net worth.
34. **An imported asset has no purchase date.** Financial data holds 1,000 of
    cash and a house worth 5,000, financed, with 1,000 owed at 0%, repaid at
    250 a year for four years. The plan's copy of the house carries a purchase
    in January 2027. The plan from January 2025 holds the house at 5,000 from
    its first year and owes 750, 500, 250 and then nothing; net worth is 5,000
    every year. Nothing is flagged in 2027 and no down payment leaves cash.
    A fund of 1,000 at 0% from financial data, whose plan copy carries a start
    in January 2027, is held at 1,000 from 2025 and cash stays at 1,000. Added
    in the plan instead, the fund is bought in January 2027 and cash drops to 0.
35. **Missing funds on the dashboard.** 100,000 is owed at 0%, repaid at 1,000
    a month; expenses are 1,000 a month, there is no income, and 2,500 of
    cash was recorded on 1 September 2026. On 1 October cash reads 514. On 5
    December three installments have fallen due: the loan reads 97,000, and
    cash has no figure. The Cash row and the alert read "Missing funds", and
    net worth counts cash as 0.
36. **A mortgage paid off, the house kept.** A house worth 100,000 with 50,000
    owed at 0%, repaid at 500 a month, in a plan from January 2025 with
    60,000 of cash. A pay-off in June 2026 pays that month's 500 and the
    41,000 left: the loan reads 44,000 at the end of 2025 and 0 from 2026,
    cash 54,000 and then 10,000, and the house stays at 100,000. 2026 lists
    3,000 under Liability installments and 41,000 under Loans paid off. With 20,000 of cash it stops: "Cash
    can't cover House in Jun 2026". Sold in December 2025, the house settles
    the loan from the proceeds and the pay-off never comes.
37. **Refinancing.** The mortgage of example 36 gets a new installment in
    January 2026: a liability "New mortgage" is added that repays House, with
    a start of January 2026 and an installment of 400. Its Principal reads
    43,500 and its term 9.06 years; the house's Pay-off reads "Paid off in
    January 2026 by New mortgage." The plan holds 400 of cash and a salary of
    500 a month. January 2026 receives the 500 and the 43,500, pays the old
    loan's 500 and its remaining 43,500, and the new loan's first 400, leaving
    nothing. Cash ends 2026 at 1,100 and the debt at 38,700. 2026 lists 500
    for House and 4,800 for New mortgage under Liability installments. Kept
    at a term of 10 years instead, the installment reads 362.50.
38. **A yearly installment on the anniversary.** A plan from January 2025
    takes on 1,000 at 0% in January 2026, repaid at 250 a year for four
    years. 2026 pays nothing and ends owing 1,000; 250 is paid each January
    from 2027, so the following years end at 750, 500, 250 and 0. The same
    loan of 10,000 at 6%, 2,000 a year, pays 600 of interest and 1,400
    of the loan in January 2027, leaving 8,600. A car added to the plan with
    no purchase date, owing 1,000 at 250 a year, counts from January 2025 and
    is paid each January from 2026. A plan that borrows the 1,000
    in January 2025 and spends it in March stops at "Cash can't cover Loan in
    Jan 2026". Claire's family loan of 1,000, 250 a year, was taken out in
    May 2021: a plan from March 2025 pays it each May and ends 2025 to 2028
    at 750, 500, 250 and 0. Taken out in a March, it is due in the plan's
    first month. With no Loan start, it is paid each February from 2026, and
    2025 ends owing 1,000.
39. **A yearly installment carried to today.** The family loan of example 38,
    1,000 as of 1 January 2026, recorded that day. On 30 April the dashboard shows
    1,000 owed; from 1 May, 750 and a remaining term of 3 years; on 1 June
    2028, 250. As of 2 May 2026 instead, it stays at 1,000 until 1
    May 2027. With no Loan start, the balance of 1 January 2026 reads 1,000 on
    2 July and 750 on 2 January 2027. Taken out in a July, recorded on 10
    June 2026 and opened on 20 June, its Current projection starts on 1 July
    owing 1,000 and pays 250 in that first month. With 5,000 of cash recorded
    beside it, that projection opens with the 5,000. On the dashboard, the
    5,000 recorded with the loan on 1 January 2026 stays until 30 April and
    reads 4,750 on 1 May.
40. **Counting from the anniversary.** 1,000 at 12%, repaid at
    120 a year, costs 10 of interest a month. Existing debt taken out in
    September 2021 and paid off in January 2025, the plan's first month, pays
    1,040: the 1,000 and four months since September. Paid off in September
    2025 it pays 1,120, that month's installment and the 1,000, and in October
    1,130. Taken on in January 2026 with a term of 18 months, it pays 120 in
    January 2027 and 1,060 in July 2027, when the term ends.
41. **A last payment carried forward.** Financial data recorded on 1 January
    2026 holds 5,000,000 of cash and a loan of 1,000,000 at 0% with no
    installment and three months left. On 31 March both are as recorded. On 1
    April the loan reads 0 and cash 4,000,000, and net worth is the 4,000,000 it
    was in January. The same holds when the loan is that of a flat. With 10,000
    of cash and 50,000 owed, the loan reads 0 and cash "Missing funds".
    Paid yearly instead, the loan is settled on 1 April as well.
42. **An installment due on the start.** A loan of 12,000 at 0%, 1,000 a month,
    counts from 1 May 2026, and 5,000 of cash was recorded on 10 May. On 20 June
    the Current projection starts on 1 July. It opens owing 11,000 with 4,000 of
    cash: 1 June is paid, and July pays the one due on 1 July. Recorded again on
    1 July, at 10,000 and 3,000, it opens the same.
43. **A loan without a term.** A plan from January 2025 takes on 1,000 at 0%
    in that month, with 250 a year and the term left empty. Its first
    installment falls in January 2026: the years from 2025 end owing 1,000,
    750, 500, 250 and then nothing, exactly as with a term of four years. At
    400 a year they end at 1,000, 600, 200 and then nothing: the third
    installment is the 200 that is left. At 10% interest with 60 a year, the
    interest of 100 is more than the installment, and 2026 to 2028 end at 1,040,
    1,084 and 1,132. At 10% with no installment they end at 1,100, 1,210 and
    1,331; with a pay-off in January 2028, that month takes 1,331 out of cash
    and nothing is owed afterwards. The same unpaid loan with its frequency set
    to monthly owes 1,104.71 at the end of 2025.
    In financial data, 1,000 at 0% as of 15 January with 250 a month and no
    term owes 500 on 20 March, with 500 paid out of cash, and nothing from 15
    May on.
44. **A refinancing follows.** The start of example 37's new loan is moved to
    January 2027 and nothing else: its Principal reads 37,500, and the debt
    ends 2026 at 38,000 and 2027 at 32,700. The house's balance is corrected
    to 60,000 instead: the Principal reads 53,500 and the debt ends 2026 at
    48,700, with cash at 1,100 as before.
45. **An extra repayment and a top-up.** Example 37 with Principal set to a
    specific amount. 33,500 leaves 10,000 to cash: with 10,400 of cash the
    plan runs, 2026 ends owing 28,700 and lists 500 of installments and 10,000
    paid off for House; with 400 it stops at "Cash can't cover House in Jan 2026". 50,000 pays off the 43,500
    and leaves 6,500: cash ends 2026 at 7,600 and the debt at 45,200.
46. **The year of a refinancing.** A household with 5,000 of cash, 300,000 in
    an ETF that does not grow, a salary of 2,000 and expenses of 1,000 a
    month, and the house and the new loan of example 37. 2026 ends with
    17,700 of cash. The new mortgage stays the house's: the investable net
    worth is 317,700 and the outflows 16,800 (12,000 of expenses and 4,800 of
    installments), so FI % reads 75.6%, after 69.1% in 2025 on the old
    installment (311,000 over 18,000). Sold in December 2027, the house
    settles the 33,900 the new mortgage still owes from the proceeds.
47. **A chain of fixations.** The mortgage at 5%. "Fixation 2" repays House
    from January 2026 at 4% over 20 years: Principal 46,112.08, installment
    279.43. "Fixation 3" repays Fixation 2 from January 2029: Principal
    41,170.05. Fixation 2's rate is changed to 6%: its installment reads
    330.36 and Fixation 3's Principal 42,066.92, with no other edit.
48. **Refinancing when the balance falls due.** The house's loan is interest
    only at 6% with a term of 13 months, so its last installment, 250, and its
    balance fall in January 2026. The new loan borrows the 50,000: 2026 lists
    250 for House and 4,800 for New mortgage and ends owing 45,200, with 4,350
    of cash.
49. **Nothing to repay, and a loan deleted.** The house of example 37 is sold
    in December 2025: the sale settles its loan, nothing is owed in January
    2026, and New mortgage is not taken out. With the house kept and then
    deleted from the projection: "Delete all" removes New mortgage as well;
    "Delete this one only" leaves it as an ordinary loan of 43,500 at 400 a
    month from January 2026, whose principal is paid into cash.
50. **A consolidation.** The house of example 37, a car loan of 5,000 at 0%
    repaid at 100 a month, 1,000 of cash and a salary of 600 a month. A new
    loan at 600 a month repays both in January 2026: it borrows 47,200, 43,500
    for the house and 3,700 for the car, and is secured by the house. 2026 ends
    with 400 of cash and 40,000 owed, and lists 500 for House, 100 for Car and
    7,200 for the new loan. With a typed 45,000 and 3,200 of cash, House picked
    first, cash pays the 2,200 left on the car: 2026 lists 100 of installments
    and 2,200 paid off for Car.

## Open questions

- Unpaid interest on a loan joins the balance every installment period, so how
  fast an unpaid loan grows depends on its installment frequency: 1,000 at 10%
  owes 1,104.71 after a year on a monthly cadence and 1,100 on a yearly one.
  Whether the frequency of installments that are never paid should matter at
  all is not decided.
- The Figma frame for the right sidebar's Fees and taxes group also has an
  "<asset> sales tax" row, the tax on a tangible asset's sale. A tangible asset
  has no sales tax today: a sale puts its whole value into cash. The row comes
  with a decision on taxing a sale (#474).
- A saved plan copies the balances as last recorded, a loan's as it stood that
  day, not carried forward to
  its start as the Current projection's are. The days between the record and
  the start are in neither the balances nor the projection, and a plan saved
  earlier that starts in the month its balances were recorded in counts part
  of that month twice. Carrying a saved plan's copy forward needs a decision
  on its base: `isPlanOutdated` compares the base with financial data as
  stored, so a carried base would read as out of date from the first day.
- The change badges compare a first year of a few months with the full year
  after it, so a steady salary reads as "Income +500%" in the second year of
  a plan that starts in November.
- A recurring "Max" transfer sweeps on its frequency: a monthly or weekly
  one every month it runs, a yearly one once a year, in its first month that
  year. Which month a yearly payment falls in is part of #490.
- A balance the plan opens with counts as paid in, so growth before the plan
  is never taxed. An optional "of which paid in" on the investment would fix
  that, but needs a Figma frame (#495).
- A transfer from one investment to another that does not deduct tax still
  gives the destination what arrives as its cost basis, so the gain it
  carried over is never taxed (#495).
- The tax is on the gain share of what leaves the source, before the exit fee.
  Some countries let the exit fee lower the gain (#495).
- Where FIFO is required (Germany, Spain) or LIFO applies (Italy, outside a
  broker that withholds the tax) average cost taxes a withdrawal somewhat
  differently. A country setting could pick the method later,
  without a user-facing switch (#495).
- A fixed fee, entry or exit, is charged in every month a recurring transfer
  runs, whatever its frequency or its "Repeat every" count, because the
  engine spreads a weekly or yearly amount, and one paid every several
  periods, over the months. 300 every 3 months into a fund with a fixed entry
  fee of 5 reads 4 transfers and 60 of fees a year, and 100 every 2 years
  deposits nothing. A yearly 1,200 out of a fund with a fixed exit fee
  of 50 reads "1 transfer" with 600 of exit fees over a year, and into a fund
  with a fixed entry fee of 20 it pays 240 of entry fees, while the
  carry-forward (`current-values.ts`) charges the fee once a year. A fixed
  fee of a twelfth of a yearly amount or more takes all of it: a yearly 1,200
  into a fund with a fixed entry fee of 150 deposits nothing, the fund stays
  at 0, its fees read 1,200 and there is no error. Fixed is the default entry
  fee type. Whether a fixed fee is due per payment or per month is not
  decided.
- A fixed fee, entry or exit, is never adjusted for inflation, even on a
  transfer whose amount is. Whether it should follow inflation is not
  decided.
- The Figma frames for the expense and transfer dialogs' alert (1612:39774,
  1612:42190, linked from #67) are gone from the file; those dialogs follow
  the cash and investment frames.
- Property tax is paid a twelfth of the yearly amount each month the asset is
  held. Whether it is due in one month instead (a fixed month, or 1 January),
  and whether the year of a purchase or a sale pays a part, is not decided
  (#491).
- Missing funds on the dashboard was decided on 2026-12-18 for the MVP and may
  be revoked later (`docs/decisions.md`).
- An edit of another balance in financial data (an investment's, a loan's)
  while cash is short records cash as 0, a figure the user never stated, and
  clears Missing funds. A Quick update that leaves cash untouched sets the
  profile's cash to 0 the same way. Whether only a cash figure the user gives
  should clear it is not decided.
- When cash is short, carrying forward takes installments before transfers out
  of cash, the reverse of a projection's month. Cash of 10,000, a last payment
  of 10,000 and 1,000 a month into a fund: cash and the loan read 0, and the
  fund received nothing. Which goes first is not decided.
- A balance typed on the first of a month is from that day, so its next
  installment is due a month later, while a Current projection starting that
  same day pays one in its first month. Whether the first month should wait is
  not decided.
- Recording clears Missing funds only until what is paid takes cash below
  zero again. With nothing coming in that is the next day: example 35 after a
  Quick update on 5 December that leaves cash untouched is short again on 6
  December, and with 300 given as cash from 15 December. A profile with
  expenses, no income and no cash figure is short the day after every record,
  whatever it holds in investments. The alert cannot be dismissed. Whether it
  should show for cash that was never entered, or again so soon after a
  record, is not decided.
- A transfer out of cash is cut to what cash holds on the dashboard and stops
  a projection. Whether the dashboard should say Missing funds for it is not
  decided.
- Cash recorded below zero, an overdraft, reads Missing funds the next day
  with nothing paid, and counts as 0 from then on. How an overdraft is
  recorded is not decided.
- The History page keeps the "Last updated" notice while cash is short, and
  its chart's last point counts cash as 0 without saying so. Whether History
  shows the Missing funds alert is not decided.
- The Missing funds alert and Cash row on the dashboard have no Figma frame.
- A change to a loan as a pay-off and a new loan was decided on 2026-12-18 for
  the MVP and may be revoked later (`docs/decisions.md`).
- A fee for extending or refinancing a loan (1% of a refinanced mortgage,
  say) has no field. A one-time expense in the month of the change stands for
  it. Whether a loan gets a fee of its own is not decided.
- The Loans paid off line has no Figma frame.
- A loan that repays others can be saved while nothing is owed.
- The Pay-off row of a financed asset has no Figma frame.
- A yearly installment on the loan's anniversary was decided on 2026-12-18 for
  the MVP and may be revoked later (`docs/decisions.md`).
- Loan start is optional. Without it a yearly loan's year runs from its
  Balance date on the dashboard and from the start month in a projection, so the
  two disagree by up to a year. Whether a yearly loan must have one is not
  decided.
- A monthly or weekly loan pays its first installment in the month it is
  taken out; a yearly one, a year later. Whether a monthly loan's first
  installment should fall a month after its start is not decided.
- The runway card spreads a loan's installments evenly over the months
  (`docs/product/runway.md`), so a yearly installment has no date there.
- A balance from the first day of a yearly loan's Loan start month is
  taken as already paid, but the Current projection opened that same day
  starts that day and pays the installment in its first month.
- A Loan start later than today can be picked, in a later month of this
  year, and stored through the MCP tools in any year. The first installment
  is then a year after it: a loan recorded on 1 March 2026 with a Loan start
  of November 2026 pays nothing until November 2027. Whether the field
  refuses a month after today is not decided.
- The Loan start field has no Figma frame.
- The Repays row, the Principal row of a loan that repays others, the line a
  repaid loan shows in place of its Pay-off row, and the question asked when a
  repaid loan is deleted have no Figma frame.

## Where this lives in the code

- `createPlan` (`src/lib/plan-defaults.ts`) and `buildCurrentProjectionPlan`
  (`src/lib/current-projection.ts`) take the copy with `snapshotFinancialData`
  (`src/lib/plan-base.ts`), which also holds `isPlanOutdated`.
- `isImportedPlanItem` (`src/lib/plan-items.ts`) tells an imported item from
  one added in the plan; `local-override-notice.svelte` and
  `src/lib/components/form-section.svelte` are the notice and the sections.
- A plan's items are written through `src/lib/plan-items.ts`: a dialog saves
  an item with `saveEditedPlanItem`, which applies only the fields it changed
  onto the item as stored now, taking fields that belong together (a loan's
  terms, a timing and its year, month and age, a fee and its type) as one group;
  `upsertPlanItem` writes a whole item (the MCP
  tool) and `removePlanItem` drops one. They are read off the `Portfolio`.
- `profileSchema` and `repairStoredData` in `src/lib/schemas.ts` enforce and
  repair the no-planned-timing rule; `repairStoredData` also turns a stored
  `now` into `immediately`.
- "Now" is `nowStart` and `isNowStart` (`src/lib/now-start.ts`), used by the
  start selector `src/lib/components/date-age-selector.svelte`.
- `activeMonthFraction` and `birthOf` in `src/lib/plan-projection.ts` place an
  age in its month; `ageRangeEmpty` in `src/lib/schemas.ts` rejects an empty
  range of ages and `timingWithinPlan` in `src/lib/plan-range.ts` an end
  with no month left in the plan.
- `hasOpenTerm` in `src/lib/plan-projection.ts` says when a loan has no
  scheduled end; `simulateLiability` there and `progress` in
  `src/lib/loan-balance.ts` both follow it.
- `financedAmount` and `seededDownPayment` in `src/lib/tangible-asset-form.ts`
  hold the down-payment rule; the plan asset dialog is their only caller.
- The left sidebar is `src/routes/(app)/plan/[id]/plan-items-panel.svelte`,
  fed by `itemSections` in the page beside it. `activeYearsOfItem` and
  `holdingShareOfItem` in `src/lib/plan-item-years.ts` work out the hover's
  years and shares, `openingHoldingIds` in `src/lib/plan-projection.ts` what
  the plan opens with, and `src/lib/components/stacked-bar-chart.svelte` draws
  them.
- The right sidebar is `src/routes/(app)/plan/[id]/plan-details-panel.svelte`;
  the badge's change is `yearChange` in `src/lib/year-change.ts`.
- `plannedWindow` in `src/lib/plan-projection.ts` decides whether an
  investment or asset is bought with cash or held from the first month; it
  is told which ones the plan added by comparing ids with `plan.base`.
- `transferLegs` in `src/lib/plan-projection.ts` works out what a transfer
  withdraws, loses and deposits, for the projection and for
  `src/lib/current-values.ts`; `transferBreakdown` sums it over a projection
  run for the dialog, drawn by
  `src/routes/(app)/plan/[id]/transfer-breakdown.svelte`.
- `projectPlan` in `src/lib/plan-projection.ts` returns the years and the
  `error` it stopped at; `src/lib/missing-funds.ts` words it,
  `src/routes/(app)/plan/[id]/missing-funds.svelte` draws it, and
  `src/lib/projection-bars.ts` gives the chart its empty years.
- `loanPaid` in `src/lib/loan-balance.ts` is what a loan's schedule paid between
  two days, and `getOpeningProfile` in `src/lib/current-values.ts` the balances
  the Current projection opens with.
- `cashRunsShort` in `src/lib/current-values.ts` says when today's cash ran
  short. The dashboard's alert is
  `src/routes/(app)/missing-funds-alert.svelte`, and the Cash row is in
  `src/routes/(app)/net-worth-card.svelte`.
- `simulateLiability` in `src/lib/plan-projection.ts` runs a loan from its
  start month to its pay-off month; `liabilityTimingValid` in
  `src/lib/liability-form.ts` is what the plan's liability dialog accepts.
- A financed asset's pay-off is read in `resolvePlanLoans`. Its row is in
  `src/lib/components/tangible-asset-fields.svelte`.
- `countsFrom` in `src/lib/plan-projection.ts` is the month a loan's
  installments, part periods and term count from, and reads the Loan start.
  `countsFrom` in `src/lib/loan-balance.ts` is the dashboard's side,
  and `getOpeningProfile` the balances a projection opens with. The Loan
  start field is `src/lib/components/loan-start-field.svelte`.
- `resolvePlanLoans` in `src/lib/plan-projection.ts` works out every loan of
  a plan before the months run: which loans a loan repays, what each borrows
  and when each is settled. `loanRepayment` and `planLoanLinks` give the
  dialogs the same figures. `loanRepaying` and `removePlanItem` in
  `src/lib/plan-items.ts` hold what deleting a repaid loan does;
  `liability-edit-dialog.svelte` and `repaid-loan-delete-dialog.svelte` under
  `src/routes/(app)/plan/[id]/` hold the Repays row and the question.
  `planLiabilitiesSchema` in `src/lib/schemas.ts` rejects a loan repaid twice.
- The engine is `src/lib/plan-projection.ts`; the MCP tools in
  `src/lib/mcp/tools.ts` expose the same helpers, and their descriptions state
  the same rules. Keep them in sync with this doc.
