# Decisions

Product and strategic decisions, newest first. One entry per decision: the
context in a line or two, the decision, and what it supersedes. Append only;
a reversed decision gets a new entry that names the old one. The reasons live
here, the rules they produce live in `docs/product/`, and the code follows
both.

A PR that makes or changes a decision adds the entry in the same PR. Decisions
made in a review thread or a meeting are added the same day by whoever made
them.

## 2026-12-29 A secured loan repaid at the end comes off the investable net worth

**Context.** A secured loan counts towards FI % by its installments and an
unsecured one by its balance. A secured loan repaid all at the end has no
installments and its balance was left out too, so it counted only once repaid.

**Decision.** Its balance comes off the investable net worth, on the dashboard and
in every year of a projection, for liabilities and financed assets.

**Why.** Every loan then counts exactly once. What is given up: the investable net
worth and FI % drop for such a loan even when its asset could cover it.

## 2026-12-29 A debt typed in a snapshot stays in History, and the dialog says so

**Context.** A debt corrected in the snapshot dialog changes that record and never
the loan (2026-12-22). Nothing said so, and it was open whether a debt should be
typed there at all.

**Decision.** It can still be typed and still changes History only. A note under
the field says so once a debt is typed, and points to Financial data.

**Why.** History needs correcting too, and a loan that followed an old record
would change today's figures. What is given up: correcting both takes two edits.

## 2026-12-29 A loan repaid in installments needs an installment or a term

**Context.** A projection's liability could be saved with neither. It was never
paid and its interest kept adding up. Only a financed asset's dialog refused it
(2026-11-19). "All at the end" without a term, added on 2026-12-29, describes that
loan.

**Decision.** A loan repaid in installments that is still owed needs an
installment or a term, for liabilities and financed assets, in financial data, in
a projection and through the MCP tools. A stored loan with neither becomes one
repaid at the end. This narrows "A loan without a term is paid until nothing is
owed" (2026-11-19): the term stays optional once there is an installment.
The runway loses its exception for a loan with no installment: one with a term is
paid when the term ends, as in a projection.

**Why.** One way to say a loan is not being repaid instead of two. What is given
up: a loan known only by its balance cannot be saved until one more figure is
entered.

## 2026-12-29 Paying a loan off is not in the year's cash flow

**Context.** What a pay-off or a sale settled was listed under Liability
installments and counted in the year's cash flow, while a sale price was in
neither. Selling land at 182,000 and settling its loan showed a cash flow of
−176,553.82 in a year cash went up.

**Decision.** The year has a line of its own, Loans paid off, outside its cash
flow. It holds what cash pays to clear a loan in one go: at a pay-off, at the
sale of its asset, or when the balance of an interest-only loan or one repaid at
the end falls due. It shows only in a year with one. Liability installments
holds the regular payments, the last one included.

**Why.** Clearing a loan takes the same amount off cash and off the debt, as a
transfer moves money between balances. What is given up: a large pay-off from
savings no longer shows in the year's cash flow, only on its own line.

## 2026-12-29 A liability says which assets secure it

**Context.** Only the loan of a financed asset was secured, by that asset alone.
A loan secured by two properties could not be entered, and a refinancing could
not release one.

**Decision.** A liability has "Secured by": any number of tangible assets. It is
secured while one of them is held, and the sale of the last one pays it off. A
loan that repays others is secured by the assets of all of them until the user
picks others or none. The loan of a financed asset stays secured by that asset
only.

**Why.** Adding or releasing a security is a common reason to refinance. One
asset or none was weighed: it is simpler, but cannot describe a loan secured by
two properties. Paying the loan off at the first sale was not chosen, since a
pay-off date already says that.

## 2026-12-29 A loan may repay other loans

**Context.** A refinancing was a pay-off and a new loan with no workflow ("A
change to a loan is a pay-off and a new loan"): the user typed as the new
principal what the old loan would still owe. Nothing showed that figure, and
once typed it did not follow an edit of the old loan. A refixed mortgage also
became a standalone loan: no sale settled it, its balance came off the
investable net worth and its installments left the FI outflows.

**Decision.** A liability a projection takes on may name the loans it repays,
one or several. They are paid off in its start month, and it borrows what is
owed then, or an amount typed in its place: less is an extra repayment from
cash, more stays in cash. A loan is repaid by one loan at most: two that repay
the same one are rejected. It may be repaid in turn. What a new loan covers of a
pay-off is not listed as an installment. One that finds nothing owed is not
taken out. Deleting a repaid loan asks whether the loan that repays it goes too
or stays as an ordinary loan. This replaces "no workflow"; a loan still has no
dated changes. A fee for refinancing has no field: it is a one-time expense.

**Why.** A projection is for asking what happens if the next fixation is 6% and
not 4%, and an amount typed once is wrong after every such edit, with no error.
Showing what will be owed and leaving the rest manual was weighed: it is less to
build, but the amount still goes stale and the new loan is not the house's.
Repaying one loan only was weighed to keep loans simple, but consolidating
several into one is common. Splitting one loan among several new ones is not,
and is left out. A fee field would add a row to every such loan for what an
expense already does. What is given up: moving the refinancing does not move the
fee.

## 2026-12-29 A loan is repaid in installments, interest only, or all at the end

**Context.** Every loan was repaid in installments. An interest-only loan had to
be entered with its interest worked out by hand as the installment, and nothing
said that the whole balance falls due at the end (#373).

**Decision.** A loan has a repayment type: installments, interest only or all at
the end. The last two have no installment to enter and an optional term, and owe
the balance at the end of the term, at a pay-off or at the sale of the asset.
Interest on a loan repaid at the end is added monthly, with no frequency to
choose. The form says when the balance falls due.

**Why.** Loans from family, bridging loans and interest-only mortgages work this
way. Leaving them out for now, and one choice between installments and all at the
end, were weighed. The monthly interest keeps the compounding setting removed
the same day from coming back.

## 2026-12-29 A loan has a rate and no interest type

**Context.** A liability asked for an interest type, Simple or Compound, and a
compounding frequency for the latter. A financed asset stored the same options
with no field to set them. On 391,949 at 4.5% over 350 months they move the
installment of 2,012.91 to 2,014.80 (daily) or 1,992.10 (yearly).

**Decision.** Both are removed. One period's interest is the yearly rate
divided by the installments in a year, and a part period is charged its share.
Stored options are dropped when the data loads. Supersedes "Interest options
not set are simple interest" (2026-12-10).

**Why.** Loans are kept as simple as they can be. Dividing the yearly rate is
how a mortgage or a consumer loan is normally worked out, few people know
their compounding frequency, and it barely changes the figures. What is given
up is an exact match with a contract that compounds on another schedule; the
difference is largest on a loan paid yearly.

## 2026-12-22 A recorded loan keeps its installment

**Context.** On a loan card in Financial data, a new balance or rate kept the
remaining term and recalculated the installment. 2,000 repaid at 500 a year,
corrected to 1,800, became 450 a year.

**Decision.** The installment stays. The number of installments follows, to the
nearest whole one, and the last payment is a bit smaller or larger: 1,800 is
500, 500, 500 and 300. A new rate when a fixation ends and an extra repayment
stay a pay-off and a new loan (2026-12-18). Loans in a projection keep their
term when their balance changes, as before.

**Why.** The installment is what the contract says and what leaves the bank
account each month. Copying a balance from a statement does not change it.

## 2026-12-22 A recorded loan counts from its own date, and a snapshot never changes it

**Context.** A loan's balance and term were read as of the newest snapshot, so
whatever moved the snapshot moved the loan. Each Quick update restarted the
loan's month: 12,000 repaid at 1,000 a month still owed 12,000 after 200 days
of confirming only cash every 20 days. And a debt edited in the newest
snapshot replaced the loan's balance while its installment and term stayed, so
the difference landed in the last payment with interest on it.

**Decision.** A loan in financial data has a "Balance date" beside its
balance. What is owed on any other day is worked out from there: installments
fall due on that day of each month, on its anniversary for a yearly loan and
every seven days for a weekly one. A snapshot records what was owed on its
date. Saving, editing or deleting one never changes a loan. A newer balance
from a statement is entered on the loan in Financial data.

**Why.** A loan follows its contract, not the days its owner opens the app. The
cost is that a debt corrected in a snapshot corrects History only.

**Supersedes.** In "Today's cash pays exactly what each loan's schedule paid",
installments counting from the last record.

## 2026-12-22 Today's cash pays exactly what each loan's schedule paid

**Context.** Carried forward from the last record to today, a loan's debt came
down by the installments that fell due, the last one with whatever was left,
while cash was charged the installments as a daily rate. A last payment of
1,000,000 cleared the debt without leaving cash, so net worth rose by it, and a
loan that was repaid kept costing cash (#374).

**Decision.** Cash pays the payments each loan's schedule made since the
record, each on its day and the last one in full, for liabilities and financed
assets alike. Installments fall due by calendar month from the last record, a
yearly loan's with a Loan start on its anniversary. The Current projection
leaves an installment due on its start to its first month, and puts it back when
the balances were recorded that day with it paid. A yearly loan whose term ends
between two installments is settled on that day.

**Why.** Money that pays a debt has to come from somewhere. The cost is that
cash steps down on installment days instead of a little every day.

## 2026-12-22 Cash pays a yearly installment on its anniversary

**Context.** Carrying balances from the last record to today took a yearly
loan's debt down on its anniversary, while cash was charged the installment as
a daily rate. The two disagreed for most of the year, and a Current projection
starting on the anniversary paid part of the installment twice.

**Decision.** For a yearly loan with a Loan start, cash pays each installment
on the day the debt falls, the last one with whatever is left. Any other loan
keeps the daily rate until #374 and #529 are settled.

**Why.** Its due dates are known, so both sides can use them. Raised in the
review of #550.

## 2026-12-21 Everything on a yearly loan counts from its anniversary

**Context.** Two rules for a yearly loan met. The installment falls a year
after the loan is taken out (2026-12-18), while a pay-off's part period and
the end of a term counted the start month as a whole month, as if the first
installment fell in the twelfth month. December to the next December was a
year, and December to January two months.

**Decision.** The anniversary wins. The interest up to a pay-off or a sale,
and the month a term ends in, are counted from the month the installments
count from. A loan taken out in December and paid off in January pays one
month of interest. Monthly and weekly loans, and a yearly loan the user
carries with no Loan start, count as before.

**Why.** One count for the installments, the interest and the term. Decided
in the review of #550.

## 2026-12-21 An item added with "When projection starts" is bought in the first month

**Context.** An investment or tangible asset a plan added itself with a start
or purchase of "When projection starts" was held from the plan's first month
without any cash leaving: a plan from January 2027 with 5,000 of cash that
added an investment of 1,000 ended 2027 with 5,000 of cash and 1,000
invested, money from nowhere. That contradicted the rule that an asset added
in a projection is bought there.

**Decision.** Such an item is bought with cash in the plan's first month, as a
purchase dated that month is. When cash cannot pay for it the projection stops
there. An imported item with the same start stays held at no cost, since it is
in the balances the plan opens with.

**Why.** A start the user did not date is the plan's first month, and an
added item is a purchase. Treating it as already owned but missing from
financial data was weighed; that is what a date before the plan's first month
already expresses, and it would leave the default start conjuring money.
Removing "When projection starts" from the asset dialogs was weighed too; it
departs from Figma, where it is the default.

## 2026-12-21 "Now" is not a stored start

**Context.** A plan item could start "When projection starts" or "Now", the
month the projection ran in, worked out each time the plan was opened. On the
day an item was added the two were the same, since a new plan starts on the
first of the next month. Afterwards "Now" moved: a plan from January 2027
taking on 1,200 at 0% at 100 a month from "Now" owed 100 at the end of 2027
when opened in February and 500 when opened in June. In a plan that had
already started, an investment or asset added with "Now" was held from the
first month without being paid for, though an asset added in a projection is
bought there. Financial data could carry `now` too, meaning the same as
`immediately`.

**Decision.** `now` is no longer a start. "Now" stays in the Start and
Purchase fields, as in Figma, and picking it stores the current month as a
date; a start dated in the current month shows as "Now". A stored `now`
becomes `immediately`, in financial data and in plans.

**Why.** Every start is then a month that does not move, and an investment
or asset added in a plan that has started is bought with cash. Dropping "Now"
from the dialogs was weighed; it departs from Figma and the shortcut costs
nothing once it is stored as a date. So was storing "Now" as a date and
keeping `now` for items copied from financial data, which left two meanings
for one value.

## 2026-12-18 A yearly installment falls on the loan's anniversary

**Context.** A projection paid a yearly installment in every twelfth month a
loan ran, so a loan taken on in January paid that December. The dashboard
counted whole years from the day the balances were last recorded, so every
Quick update restarted the year. Moving both to 1 January had been drafted
(#533 and an earlier draft of this record; neither merged). The team decided on the date a lender uses.

**Decision.** A yearly installment falls on the anniversary of the loan, in a
projection and on the dashboard alike. A loan a projection takes on counts
from its start month, the loan of an asset it buys from the purchase month,
and its first installment is a year later. Debt the user already carries
counts from a Loan start, a year and a month on the loan in financial data,
asked for while the installment frequency is Yearly. It is a date of the
contract, not planned timing, so "Financial data carries no planned timing"
stands. Without it such a loan keeps the earlier dates: the twelfth month
from a projection's start, and a year after the last record on the
dashboard. Monthly and weekly installments do not change.

**Why.** The dashboard and a projection have to pay a yearly installment at
the same time, and they did not. Of the dates both can use, the team chose
the loan's anniversary.

**Standing.** Decided for the MVP. It may be revoked later; a reversal gets a
new entry that names this one.

## 2026-12-18 A change to a loan is a pay-off and a new loan

**Context.** Loans change over their life: a mortgage fixed at 5% for three
years moves to 3%, 20% of what is owed is repaid after five years, the
installment is raised or lowered, a 20-year mortgage is refinanced to 30. A
loan in Kalkul has one rate, one installment and one term. A list of dated
changes on the loan (a new rate, an extra repayment, a new installment), and
Extend and Refinance actions, had been drafted and built for a projection
(#534 and an earlier draft of this record; neither merged). The team went
through the cases on a mortgage and a two-year term loan and chose not to add
them.

**Decision.** A loan has no dated changes and no workflow for changing it.
A new rate, an extra repayment, a new installment and a refinancing are all
modelled the same way: the old loan is paid off in a month, and a new loan is
taken out that month for what is still owed, on the new conditions. An extra
repayment is a new loan smaller than what was owed. Extending a loan with
nothing else changed is editing its term. The loan behind a financed asset
gets a Pay-off date for this, as a liability has, and the asset is kept when
it is paid off. How a fee for extending or refinancing is entered is not
decided; a one-time expense stands for it.

**Why.** Scope. For the MVP the team wanted these cases covered without a
workflow of its own for each, and one model covers all of them: a rate
change, an extra repayment, a new installment and a refinancing on new terms
are each a loan paid off and a loan taken out.

**Standing.** Decided for the MVP. It may be revoked later; a reversal gets a
new entry that names this one.

## 2026-12-18 The dashboard says "Missing funds" when cash cannot cover what was paid

**Context.** The dashboard carries the balances forward from the last record
to today. When the expenses and installments of those days came to more than
cash held, cash was shown as 0, with no sign that anything was wrong, while
each loan was still paid down on its schedule. Keeping that had been drafted
(an earlier draft of this record, not merged). The team took the case of 100,000 owed at 1,000 a month,
expenses of 1,000 a month, no income and 2,500 of cash, opened three months
later.

**Decision.** The loan follows its schedule: 97,000 is owed. Cash has no
figure. The Cash row of the net worth card reads "Missing funds", and an
alert above the cards says cash cannot cover the expenses and installments
since the last record, with the Quick update button; it takes the place of
the "Last updated" notice and cannot be dismissed. Every other figure counts
cash as 0, as before. A projection that cannot pay for a loan stops, as
decided on 2026-12-04; the dashboard uses the same words for the same thing.

**Why.** Consistency with a projection. A projection that cannot pay for a
loan stops and says so (2026-12-04). The dashboard shows one day and cannot
stop, so it shows the same error in place of a cash figure.

**Standing.** Decided for the MVP. It may be revoked later; a reversal gets a
new entry that names this one.

## 2026-12-18 Stored data the app cannot read is kept until the user decides

**Context.** When the data in `kalkul-data` was not JSON or failed the
schema, the app logged the error and opened empty, and its first save
overwrote the only copy of the user's data (#99). Earlier drafts kept copies
under extra storage keys, versioned the stored shape and salvaged valid
records; that is more machinery than a pre-production app needs.

**Decision.** The app keeps the unreadable text in memory and saves nothing
while it holds it. A dialog that cannot be closed any other way offers two
actions: download the text exactly as stored, or discard it, which deletes it
from the browser and lets the app start over. Importing a backup, or another
tab saving readable data, replaces it like any other data. When another tab
saves text this one cannot read either, it holds that newer text instead, so
the download and the discard act on what storage holds. Nothing is copied
to another key and nothing is salvaged. A tab that already holds readable
data ignores a save it cannot read and overwrites it with its own next save;
that is left to data versioning (#14).

**Why.** The user is the one who knows whether the data matters. Blocking
saves is enough to make the loss impossible without a choice, and a download
keeps the copy outside the browser, where storage limits and other tabs cannot
reach it.

## 2026-12-18 A dialog saves fields that belong together as one group

**Context.** A dialog applied the fields it changed one by one (2026-10-19).
When another tab or an MCP tool changed the same item meanwhile, fields that
depend on each other came from both sides: a balance from one, an installment
worked out for another, or a timing at a date with no year, which the schema
rejects and the dialog failed to save without a word (#377).

**Decision.** Fields that belong together are written as a group: a loan's
terms (with a tangible asset's status, price and down payment), each timing
with its year, month and age, a one-time item's year and month, and a fee with
its type. When the dialog changed any field of a group, the whole group is taken from the
dialog; a group it left alone keeps the change made elsewhere. This refines
"2026-10-19 A dialog saves only the fields it changed".

## 2026-12-17 Hovering an item in the left sidebar highlights its years on the chart

**Context.** The left sidebar lists what a plan is made of and the chart shows
what it adds up to, with nothing between them: to see when an expense runs or
how much of the investments one fund is, the user opened the item or read the
right sidebar a year at a time. #476 tried a highlight on hover as an
experiment, first for cash flows and then for investments, tangible assets,
loans and Cash.

**Decision.** The highlight stays. Hovering an item keeps the colours of the
years it is active in and fades the rest; a holding also keeps only its share
of its category's bar, and a financed asset its loan's share of the
liabilities. An investment, a tangible asset or a loan the plan opens with is
active in the plan's first year, and what the plan opens with is decided by
the projection's own rule for its opening balances, not worked out a second
time. It is a mouse's hover only: no tap, no keyboard focus. The rule is in
`docs/product/projections.md`, "The left sidebar lists what the plan is made
of".

**Why.** It answers "when" and "how much of this" without opening anything,
and it reads the projection that is already drawn, so it can not disagree
with the chart. Keyboard focus was left out because a dialog that closes
returns focus to its row and would leave the highlight on; a tap was left out
because a row that opens nothing, as on the Current projection, would never
drop it.

## 2026-12-10 A term ends in the month it runs out

**Context.** A term that was not a whole number of periods ended with a last
payment at the end of the period it ran into, with that whole period's
interest, while a pay-off within that period was charged interest only to the
end of the term. 1,000 at 12% simple, 120 a year, 18 months from January 2025:
a pay-off in June, August or November 2026 paid 1,060, one in December or none
at all 1,120.

**Decision.** A loan ends in the month its term runs out, which settles what
is left with the interest of the part period, as a pay-off does. In that
example it pays 1,060 in June 2026 whatever the pay-off.

**Why.** It follows the term the user typed. Running the loan to the end of
the period, with interest by the months passed, was weighed.

## 2026-12-10 Interest options not set are simple interest

**Context.** A loan stored without an interest type compounds at its
installment frequency, which for whole periods is the same as simple
interest, so the dialog shows it as Simple and writes `simple` on save. The
interest of a part period differs: 1,000 at 12%, 120 a year, paid off in June
2025, paid 1,058.30 as stored and 1,060 once the dialog had been opened and
saved with nothing changed.

**Decision.** A loan without an interest type or a compounding frequency is
simple interest in every respect, part periods included. One with a
compounding frequency and no interest type, which is how the asset dialog
stores compound interest, compounds in every respect.

**Why.** One rule, and re-saving changes nothing. Keeping the type unset in
the dialog was weighed.

## 2026-12-09 Existing debt has no start

**Context.** A loan copied from financial data could be given a future start
in a plan. Until that month nothing was owed or paid, and since it is existing
debt nothing was paid into cash when it began, so net worth was overstated by
the whole balance in the years before (#458). The dialog for an imported
liability has not offered Start since the local-override redesign
(2026-11-13); a start already stored was still read. A tangible asset copied
from financial data was in the same position: a purchase date stored on it
(old data or an MCP tool) made the plan buy it again, and abandon it when the
down payment was more than the cash, while its dialog hid Purchase and still
refused to save it. So was an investment copied from financial data, with a
stored start its dialog hid.

**Decision.** Debt the user already carries, a liability whose id is in
`base.liabilities`, is owed from the projection's first month. A start stored
on the plan's copy of it is not read, does not stop the dialog saving, and is
dropped when the dialog saves. The same holds for the purchase of a tangible
asset whose id is in `base.tangible_assets`: it is owned, and its loan runs,
from the projection's first month, and nothing leaves cash for it. Its sale
date is still read. And for the start of an investment whose id is in
`base.investments`: it is held from the projection's first month.

**Why.** A start says when money is borrowed, and this money was borrowed
before the plan began. A purchase says when an asset is bought, and an
imported asset or investment was bought before the plan began. No dialog
shows the field, so a stored value is one the user cannot see or change. Selling an
imported asset is a change the plan makes, so its sale stays.

## 2026-12-09 A loan follows its start and pay-off month

**Context.** The projection has run month by month since 2026-11-25, and a
purchase or sale has followed its month since then, its birthday month since
2026-12-03. Loans were left out both times: a loan the plan takes on began in
January of its start year and a pay-off settled in December, whatever month
the dialog recorded. A loan from December paid twelve installments that year,
and an interest-only loan paid off in January paid a year of interest first
(#456).

**Decision.** A loan the plan takes on begins in its start month: the month
of its date or the birthday month of an age. A pay-off settles in its pay-off month, after that month's installment. A
pay-off between two installments pays the interest of the part of the period
that has run, a share of it on simple interest and compounded otherwise.
Existing debt with a pay-off dated before the plan's first month is settled
in the first month, and the dialog no longer accepts such a date. Nor does it
accept a pay-off before a loan's own start month, which would mean the loan
is never taken out.

**Why.** The dialog asks for a month, so the projection uses it, as it does
for every other dated item. With pay-offs in December only, a pay-off always
fell on an installment; in any month, a yearly loan would otherwise be
settled up to eleven months interest-free. Existing debt is in the balances
the plan opens with, so it cannot be gone before the plan starts: dropping it
unpaid overstated net worth by the whole balance, and settling it at the
start is how a start before the plan is already read. Supersedes "a
standalone loan timed by an age stays in January until its months are read"
in the 2026-12-03 entry.

## 2026-12-04 The projection stops at its first error

**Context.** A plan that could not pay for something skipped it and carried
on: a transfer was skipped, a purchase abandoned, a cash shortfall carried to
the next inflows (2026-12-03), each flagged on its row and its year. Every
later balance then rested on a plan that had already failed, with several
warnings and no single thing to fix. The team decided to show one error, the
first, and stop the calculation there until it is fixed (#67, with frames for
the left sidebar, the chart, the right sidebar and the dialogs).

**Decision.** The projection stops at the first thing a month cannot pay
for: a transfer its source cannot cover, a purchase cash cannot fund, or an
outflow cash cannot pay in full. The years before the year of the error are
shown; that year and the ones after it are not. The message names the source
that ran short, the item it could not cover and the month. A month's outflows
are paid in a fixed order, installments, property tax, then expenses as
listed, and the first one cash cannot pay is the item. A "Max" transfer out
of an empty source moves nothing and is not an error. Stopping is an option
of the engine, on by default: the app stops everywhere it projects a plan
(plan page, dashboard thumbnails, the Current projection, the transfer
breakdown, the MCP tool), and the landing page's sample comparison turns it
off, since it is built on a plan that runs tight in one year and recovers.
This supersedes "2026-12-03 A month cash cannot cover carries its shortfall"
for the app, and the wording and plain-text names of "The transfer dialog
says when the source cannot cover it" below: the alert now reads "The
projection stops there until this is fixed", and the names are links.

**Why.** One error with a month and two names is something the user can act
on; a plan that runs on past it is not one they can trust. The pay order has
to be fixed for the item to be the same every time, and debts come before
spending. An empty "Max" would otherwise stop a plan the first month a
recurring sweep found nothing to sweep. The option stays so that a surface
can choose, and the landing page is the one that needs to today: its copy and
figures point at the years after a tight one.

## 2026-12-04 The transfer dialog says when the source cannot cover it

**Context.** A transfer the source cannot cover is skipped, and the only sign
was a warning icon on its row in the left sidebar. The redesigned transfer
dialog (Figma 1705:58666) opens with a "Missing funds" alert: "Investment 1
can't cover Transfer 1 in Mar 2046. The projection stops there until this is
fixed", with the two names as links.

**Decision.** The dialog shows the alert whenever the projection, run with
the dialog's values, skips the transfer for lack of funds, naming the source
and the first month it was skipped. It ends "It is skipped until this is
fixed", since the projection does not stop at an error (#67), and the names
are plain text. It shows while adding a transfer as well as while editing
one.

**Why.** The breakdown is read off the projection, so a skipped transfer
shows lower totals or none; the alert is what says why. Saying the projection
stops would be false until #67, and the links have nowhere to go from inside
the transfer's own dialog until the sidebars carry the same message.

## 2026-12-04 A transfer's dialog has no Timeline section

**Context.** Since 2026-11-27 every dialog keeps its less-used fields in
sections, and a recurring transfer's Start, End and Change over time sat in a
Timeline section after the Type row, with "Deduct estimated tax" below it.
The redesigned transfer dialog (Figma 1696:70173) draws them otherwise.

**Decision.** In a transfer's dialog "Adjust for inflation" and "Deduct
estimated tax", with its rate, come right under the amount and before Type,
and a recurring transfer shows Start, End and Change over time in the form
itself, with no section. Incomes and expenses keep their Timeline section.

**Why.** The switches say what the amount means, so they belong with it, and
the breakdown at the bottom reads off the timing: the dates that decide "180
transfers from Nov 2026 to Oct 2041" should be in sight above it.

## 2026-12-04 A number field takes a sum

**Context.** A number field took one number. Cash held in several places had
to be added up elsewhere first, and adjusting an amount in Quick update meant
working out the new total by hand (#452).

**Decision.** Every number field reads numbers joined by `+ - * /`, with `*`
and `/` binding tighter, and its value is the result. Each operand follows the
profile's number format. The sum is not stored: leaving the field shows the
result. No parentheses, no `%`, no rounding. A leading `-` stays a sign, so
there is no "apply to the current value" form; appending to the value the
focused field shows covers it. The phone keypad is unchanged, which leaves
sums to hardware keyboards for now. The rule is in
`docs/product/number-inputs.md`, with the last three points as open questions.

**Why.** All number fields share one component and one parser, so the whole
app gets it from one small change, and four operators cover what the issue
asks for.

## 2026-12-04 A transfer's amount is either what leaves or what arrives

**Context.** Since 2026-11-06 a transfer's amount was what arrived after the
tax but before the fees: with a 2 % exit fee and a 1 % entry fee, 1,000
entered landed about 967, and nothing in the dialog said so (#413). The
redesigned transfer dialog (Figma 1696:70173) lets the user say which end the
amount is entered at and breaks the transfer down leg by leg.

**Decision.** A transfer's amount is an amount to withdraw or an amount to
deposit, the user's choice per transfer, an amount to withdraw by default. An
amount to withdraw leaves the source and the exit fee, the estimated tax and
the entry fee come off it. An amount to deposit arrives in full and the source
gives up all three on top. A source that cannot cover what has to leave it
skips the transfer and is flagged, in both cases; the rule that swept a
source holding the amount but not the tax is gone. The dialog's breakdown is
read off a projection run with the dialog's values, so it shows what the plan
will show, skipped months and "Max" sweeps included. This supersedes
"2026-11-06 A transfer's amount is what arrives after the tax". A stored
transfer that deducts tax becomes an amount to withdraw and lands less than it
did.

**Why.** Both questions are real: "I need 3,000 a month to live on" is an
amount to deposit, "sell 10,000 of this fund" an amount to withdraw, and one
fixed meaning served only one of them and left the fees out of both. Grossing
up for the fees as well as the tax is what the 2026-11-06 entry left open.
The sweep existed so that entering exactly the balance emptied the source;
an amount to withdraw now does that, and a transfer that silently deposits
less than asked is what #413 was raised about. Reading the breakdown off the
projection keeps one calculation instead of a preview that has to agree with
it.

## 2026-12-03 A month cash cannot cover carries its shortfall

**Context.** With the cash check monthly, a month cash could not cover had
its expenses counted as paid while cash was held at 0, so the shortfall never
left cash. A plan with no cash, rent of 1,000 a month and 12,000 of income in
December ended the year with 11,000 (review of #489).

**Decision.** The shortfall is carried: the next inflows repay it before cash
holds anything again. While it is open, cash shows 0, it is not subtracted
from net worth, and a transfer out of cash is skipped.

**Why.** Money counted as paid has to come from somewhere, or every later
balance is overstated and the year's cash flow no longer explains the change
in net worth. Stopping the projection at its first error (#67) is the
long-term answer; until then this keeps the balances honest.

## 2026-12-03 A purchase or sale timed by an age happens in the birthday month

**Context.** A flow timed by an age starts in the birthday month, but a
purchase timed by an age fell in January and a sale in December. Rent from 60
with a March birthday started nine months before the sale meant to pay for it
(review of #489).

**Decision.** A planned purchase or sale timed by an age happens in the
birthday month. A standalone loan timed by an age stays in January until its
months are read (#456).

**Why.** One age names one month, whatever it times. Supersedes "a planned
purchase, sale or loan timed by age is still a whole-year event" in the
2026-11-25 entry on ages.

## 2026-12-02 The Snapshots table marks given and calculated figures as the tooltip does

**Context.** The History chart's tooltip shows a given figure bold and a
calculated one at regular weight (2026-12-02). The Snapshots table under the
chart printed the same dates with every figure alike.

**Decision.** The table marks its figures the same way. Total assets and
net worth are bold when cash, investments and tangible assets are all given
on the date, FI when cash and investments are, and liabilities always.

**Why.** The table and the tooltip state the same figures for the same
dates, so one of them marking an estimate and the other not would read as
two different figures. With nothing unknown every figure in the table is
bold, which departs from the table's Figma frame.

## 2026-12-02 The History tooltip shows a given figure bold and a calculated one at regular weight

**Context.** A snapshot can hold a figure as unknown, and History calculates
it between the known ones (2026-11-05, 2026-11-27). The chart's tooltip
printed every figure alike, so a straight-line estimate could not be told
from a figure the user gave. #412 had left this out of scope, following the
2026-11-05 decision on #372 to store unknowns and mark them only in Quick
update.

**Decision.** In the tooltip net worth is bold when every figure behind it
was given on the date: cash, every investment and every asset value. Runway
and FI are bold when cash and investments were. The projected point after the
newest snapshot is at regular weight throughout.

**Why.** Quick update already shows a typed figure bold and an estimate at
regular weight, so the mark means the same in both places. A total is only
as known as its parts, so one unknown item makes net worth calculated.
Runway and FI are measured on cash and investments, so an unknown property
value does not touch them. The chart's line and dots are left as they were;
whether they mark a calculated figure stays an open question.

## 2026-11-27 A recurring flow repeats every N months or years

**Context.** A recurring income, expense or transfer had a Frequency select
with three values: weekly, monthly, yearly. A quarterly or a two-yearly
payment had to be converted by hand (#498).

**Decision.** "Repeat every" takes a count and a unit, months or years. The
count is stored as `repeat_every` beside the existing `frequency`, which is
now the unit; an absent count is 1, so stored data is unchanged. Weeks are no
longer offered. A flow already stored as weekly keeps "weeks" as its unit
until the user picks another, so no stored amount is rewritten. The unit
after an amount carries the count ("EUR/3m"). A snapshot records the count
with the frequency. The projection still spreads a flow's yearly total evenly
over the months; paying it on its own cadence is #490.

**Why.** Months and years with a count cover every real cadence the three
fixed values could not, in one control.

## 2026-11-27 Property tax is a yearly amount, not a rate

**Context.** A tangible asset's property tax was `property_tax_rate`, a
percentage of the asset's value. Property tax in the countries we target is
assessed on a cadastral or assessed value, so a percentage of the price can be
far from the real bill, which the owner knows (#503, #491).

**Decision.** The user enters the yearly amount (`property_tax`), in financial
data and in a projection, for a financed or a fully owned asset. The
projection pays that amount as entered, neither inflated nor following the
asset's value. When it is paid does not change: every year the asset is held.
Stored data with a rate is converted to the amount the rate came to.
Supersedes the percentage.

**Why.** People know their bill; a rate made them work backwards to a number
that was then wrong as soon as the asset's value moved.

## 2026-11-27 A financial-data card opens from its header and keeps less-used fields in sections

**Context.** A card in financial data (and in the initial setup, which uses the
same cards) had its open/close chevrons as a button at the left, renamed the
item by a click on its title or a pencil button, and revealed its less-used
fields with an "Advanced options" entry in the card's menu (#501).

**Decision.** The whole header opens and closes the card, with the chevrons as
an icon at its right. An open card has one "..." menu (Duplicate, Delete) and
a Label field as its first field, which is how the item is renamed. The
less-used fields are always there, in the same collapsible sections the
projection dialogs use: Fees on an investment, Financing details and Value &
tax on a tangible asset, Interest on a liability. A section starts open when
it holds a value that is not the default; Financing details is open whenever
the asset is financed. Supersedes the click-to-rename title and the "Advanced
options" menu entry.

**Why.** The same way to open, rename and reach the less-used fields in
financial data as in a projection's dialogs and the sidebar.

## 2026-11-27 An entry fee is Fixed or Percentage, like an exit fee

**Context.** An investment's entry fee was a percentage with a payment type:
Upfront took it off each deposit, Ongoing took it off the yearly growth
instead, and 40 / 60 split it between the two. The exit fee beside it was a
plain Fixed or Percentage (#500).

**Decision.** The entry fee has the same two types as the exit fee. Fixed, the
default, takes an amount off a deposit; Percentage takes a share of it. How
often a fixed fee is due on a recurring transfer is not part of this decision:
the engine charges it in each month the transfer runs, and the question is
open in `docs/product/projections.md`. No
entry fee is taken off the growth any more, which is the TER's job. Stored
data with an old payment type is read as Percentage. Supersedes the three
payment types.

**Why.** One model for both fees that says what a deposit costs. Ongoing was a
second TER under another name, and 40 / 60 a split few users could place.

## 2026-11-27 An added item's less-used fields are sections, not a switch

**Context.** An imported asset or liability kept its less-used fields in
collapsible sections, while one added in the plan revealed them all at once
with a "Show advanced options" switch in the dialog's footer (#480, #482).

**Decision.** The switch is gone. An investment, tangible asset or liability
added in a projection has the same sections as an imported one, closed until
opened or until they hold a value that is not the default. Financing details
also holds the down payment and opens when Financed is picked. A recurring
income, expense or transfer added in a projection keeps its start, end and
change over time in a Timeline section, like an imported one. In every dialog
the amount moves right under the name, before the schedule and the start
(#497). Supersedes the
"full dialog with the switch" of the imported-items dialogs.

**Why.** One way to reach the fields in every dialog, each group under its own
title, and nothing the user set is hidden when the item is opened again. The
amount is what the user comes to enter, so it comes first.

## 2026-11-27 A property or car value can be unknown, and reads its next known value before the first

**Context.** A snapshot could hold cash or an investment as unknown
(2026-11-05), but an asset entry had to state a value. Backfilled history
knows a flat's purchase price and what it is worth today, and nothing in
between, so every date between had to carry a guess entered as a figure.

**Decision.** A tangible asset entry with no `value` is unknown and is
calculated on read by the same straight line between its nearest known
values. With no earlier number it takes its next known value, where cash and
an investment read 0. Debts stay numbers, on a financed asset and on a
liability. The app never writes an unknown asset value: it comes from an AI
client or a restored backup.

**Why.** A guess stored as a figure cannot be told from one the user gave,
and it does not move when a real figure arrives beside it. The leading rule
differs because of how the things come to be held: cash and an investment
build up from nothing, while an asset is bought whole, so 0 on the first
dates after a purchase would draw a net worth that drops by the price and
climbs back. Holding the next known value also matches how asset values are
carried to today, unchanged until edited. The asset's own yearly change was
set aside: it is a planning assumption, and between two known values it
would miss the later one. Debts were left out because a missing asset debt
already means owned outright, so an unknown one needs a marker of its own.

## 2026-11-27 An unknown figure puts no invented number on the profile and follows its snapshot's date

**Context.** Review of the unknown figures of 2026-11-05 found two cases where
one became a wrong number. A rewind onto an unknown with no number before it
set the profile's cash and balances to 0. A re-dated or duplicated snapshot
showed the value calculated for its old date, and History then calculated
another for the new one. The review also asked whether a missing `cash_amount`
is unknown on snapshots the app did not write.

**Decision.** A rewind leaves the profile's figure as it is when the unknown
has no number before it. The snapshot dialog shows an unknown figure at the
value History calculates on the date being saved, and the figure stays unknown
when its snapshot is re-dated or duplicated. A missing `cash_amount` is unknown
in every snapshot, whoever wrote it; no cash is `cash_amount: 0`. The rule of
2026-11-05 that a number on today's snapshot survives a second Confirm that day
is dropped.

**Why.** The 0 an unknown reads as without an earlier number is a placeholder
on History, still open on #372, and not a figure to project from. Saving the
displayed estimate as a number would turn a guess into a checked figure, which
is what unknown prevents. The app always writes cash, so only an imported
history omits it, and that is the case #372 was opened for. Quick update does
not open on a day that already has a snapshot, so the second Confirm cannot
happen.

## 2026-11-26 FI % and runway are one calculation each, on investable net worth

**Context.** The same figure was "Current portfolio value" in the FI dialog
and "FIRE portfolio" in a projection's right sidebar. FI % divided by
different outflows on the two: the dashboard by the recurring flows
annualized, the sidebar by whatever the year paid, one-time expenses and loan
pay-offs included. The runway was a drawdown on the dashboard and a ratio in
the sidebar (#462). And a loan not secured by an asset was counted twice in
FI %: its balance came off the numerator and its installments went into the
outflows. A survey of FIRE blogs, calculators and tracking apps (2026-11-26)
found "investable net worth" in use for this figure, no use of "portfolio
value" for a figure net of debt, and no source that counts a loan on both
sides.

**Decision.** The figure is "Investable net worth" everywhere. FI % is the
investable net worth over the yearly outflow level × 100 / the withdrawal
rate, where the level is the recurring expenses, property tax and the
installments of loans secured by an asset; the installments of other loans
are left out. Runway is the drawdown everywhere, and it pays property tax like an expense,
as the savings rate now does. A projection year computes
both as the dashboard would on the year's closing balances and the flows
still running as it closes, with the withdrawal rate and the runway settings
saved on the dashboard.

**Why.** One name and one calculation mean the dashboard and a projection
give the same answer for the same balances and flows, and a year's FI % no
longer jumps because of a one-time purchase or a loan's pay-off. Property tax recurs like an expense, so it
belongs in the level. A mortgage's installments stay in the level; whether to
carry a mortgage by its balance instead is left open in
`docs/product/financial-independence.md`.

**Supersedes.** The 2026-11-19 names ("portfolio value" in the UI,
"investable net worth" in the code) and the 2026-11-20 label "FIRE
portfolio"; the part of the 2026-11-05 runway decision that kept a ratio for
projections; and the 2026-11-26 scaling of a partial first year's outflows,
which the yearly level makes unnecessary. Closes #462 and #469.

## 2026-11-26 A transfer's tax is on the gain above the cost basis, by average cost

**Context.** The tax a transfer deducts was estimated from the source's APY
and the years the plan had held it, with 1 − (1 + APY)^−years of a withdrawal
taxed as gain. Money paid in later counted as gain too, and the share taxed
rose towards 100 % however much was paid in (#495).

**Decision.** Each investment carries a cost basis, by average cost: what is
paid in adds to it, a withdrawal takes out the same share of it as of the
balance, and the share of a withdrawal that is gain is 1 − cost basis ÷
balance. A balance the plan opens with, or buys, counts as paid in. The cost
basis is nominal. It is the same for every investment and not shown to the
user. Supersedes the APY estimate.

**Why.** Average cost needs one figure per investment and explains in a
sentence: "60 % of the balance is gain, so 60 % of each withdrawal is taxed".
France (weighted average price for securities, pro-rata gain for life
insurance), the UK (pooling) and Austria (moving average) require it, Czechia
and the US allow it, and when prices rise it falls between
FIFO and LIFO, which suits an estimate the user does not steer. The opening
balance has no known purchase price, so counting it as paid in taxes only the
gain the plan itself makes; the tax on money that grew before the plan is
left out.

## 2026-11-26 A projection taken now starts on the first of the next month

**Context.** A new plan, the Current projection and "Now" in a plan's
settings started on the first of the current month, while the balances they
open with are today's. With the first year counting from the start month, a
projection taken on 26 November paid all of November again on top of
balances that already held 26 days of it.

**Decision.** A projection taken now starts on the first of the next month,
or today when today is the first. A start the user picks is unchanged.

The Current projection opens with the balances carried forward to that start,
as the dashboard carries them to today.

**Why.** The projection pays a month's flows from the month's first day, so
it cannot start mid-month, and the current month is already in the balances.
Carrying the balances to the start leaves no day uncounted. A saved plan
still copies the balances as last recorded; carrying those needs a decision
on its base, listed as an open question in `docs/product/projections.md`.

## 2026-11-26 A partial first year's FI % and runway use a year of outflows

**Context.** A projection's first year has only the months from its start
month, so its outflows are a few months' worth. FI % and runway divide the
portfolio value by the year's outflows: a plan starting in November with
120,000 of cash and rent of 1,000 a month showed a 59-year runway and FI
236% in its first year, the year the right sidebar opens on.

**Decision.** For FI % and runway the first year's outflows are scaled to
twelve months: × 12 / the months in the year. The figures shown under Cash
flow stay what was actually paid.

**Why.** Both measures compare wealth with a yearly outflow level, not with
what happened to be paid in a short year.

## 2026-11-25 The projection runs month by month

**Context.** The projection stepped a year at a time: balances grew once a
year from the second year on, money moved in during a year earned nothing
until the next, and the cash check looked at the year as a whole (#487).

**Decision.** The projection steps month by month and reports per year.
Balances grow by (1 + yearly rate)^(1/12) a month from the start month,
income, transfers and outflows run in their month, and the cash check is
monthly. Loan installments fall on their cadence from the loan's first month.
A year's balances are those at the end of December, deflated by the price
level then; every payment is deflated by its own month. The last year always
runs through December. A recurring amount is still spread evenly over its
months.

**Why.** A plan starts in the current month, and its first months, a
transfer's timing and a mid-year shortfall all matter at that resolution.
Supersedes the yearly growth and cash check of the earlier engine.

## 2026-11-25 A projection's first year starts at its start month

**Context.** A projection usually starts in the current month, but its first
year counted every month from January: a salary starting "immediately" paid
twelve times, on top of opening cash that already held what was paid before
(#487). Loans paid twelve installments and property tax a whole year.

**Decision.** Nothing is paid or received in the first year before the start
month. Recurring flows run from it, one-time items dated before it do not
happen, a loan pays the whole installments in the remaining months and
follows on with the rest of its term, and property tax is prorated by month.

**Why.** The balances a plan opens with are as of its start month, so
counting the earlier months again would count them twice. A loan's remaining
term counts from today as well, so its schedule moves with the start.

## 2026-11-25 Inflation counts months from the projection's start month

**Context.** An amount that adjusts for inflation rose once a year, from the
plan's first year: a one-time transfer cost the same in every month of a year
and jumped in January (#485).

**Decision.** Inflation counts months from the start month: a payment `n`
months later costs (1 + rate)^(n / 12) as much, for every income, expense and
transfer, one-time and recurring. A flow in today's money is its payments
each deflated by their own month, so one that adjusts for inflation reads as
entered. Balances are still deflated once a year, and a yearly change over
time still steps once a year. Amounts stay shown in whole units.

**Why.** The start month is "today" for a new projection, so a payment a month
later should already cost a month more, and the dialog's preview should move
with the month picked. Deflating each payment by its own month keeps an
inflation-adjusted amount equal to what was entered, as the dialog says.

## 2026-11-24 The projection's cash flow lists installments and fees and taxes apart from expenses

**Context.** The right sidebar's Expense group listed a financed asset's
installments under the asset's name only, so a taxed, financed house read
"House property tax" and then "House" (#474). Investment fees and transfer
tax were not shown anywhere.

**Decision.** Cash flow has three outflow groups: Expenses, Liability
installments and Fees and taxes. Fees and taxes lists each investment's fees,
each transfer's tax and each asset's property tax, and the Cash flow headline
subtracts all of them, although fees and transfer tax do not leave cash. Sales
tax on a tangible asset is left for later, since an asset has none today.
Supersedes the single Expense group of 2026-11-23's sidebar.

**Why.** The group labels match the ones used in financial data and the left
sidebar, and each group names its rows without a suffix for the installments.
Counting the fees in the headline keeps the groups adding up to it.

## 2026-11-23 A row of the projection's right sidebar opens its item

**Context.** #320 left open whether a row of the right sidebar opens its item
or focuses the chart on it. Reading a figure there and wanting to change it
meant finding the same item again in the left sidebar.

**Decision.** A row opens the dialog of its item, the one its row in the left
sidebar opens. Cash opens the cash balance; a property tax row, the loan
behind a financed asset and its installments open the asset they belong to.
On the Current projection the rows open nothing, as on the left.
`docs/product/projections.md` states the rule.

## 2026-11-20 The projection's left sidebar is for editing and shows no asset values

**Context.** The left sidebar listed every asset with the value it was entered
at, which reads as its value today while the chart beside it shows another
year (#448). Adding an item meant the button at the bottom and then a type
picker (#420). #470 redesigns the sidebar to match the right one.

**Decision.** The left sidebar is for adding and editing, the right one for
reading figures. Assets show their name only; cash flows keep the amount as
entered, with an icon when it follows inflation. Cash flows and Assets are two
sections of one list, without tabs, search or item counts. Each group has a +
that adds an item of its type directly; the section's Add button keeps the
type picker.

**Why.** An entered asset value is where the plan starts, not what the asset
is worth in the year on screen, and the right sidebar now has that. A cash
flow's entered amount is the rule the user set, so it stays. With both
sections on one short list there is nothing left for tabs or search to do.

**Supersedes.** Nothing recorded; the earlier layout was not in a doc.

## 2026-11-20 A section opens on what it would hide; a financed asset needs a term or an installment

**Context.** In the review of #430: the sections of an imported item's dialog
always started closed, so the dialog could open with Save disabled and the
reason out of sight, or with a stored value that drives the projection unseen.
An imported asset switched to Financed could also be saved with only a balance
owed, a loan the engine never repays, because the term and installment sat in
a closed section.

**Decision.** A section starts open when it holds a stored value that is not
the default, or an empty one that keeps the dialog from being saved; otherwise
closed, and the user may close or open it either way. A financed tangible
asset cannot be saved from the plan dialog without a term or an installment.
An asset added in the plan whose down payment covers the whole price says so
beside the down payment, where Save was disabled without a reason.

**Supersedes.** "Sections that start closed" in "An imported item is edited as
a local override" (2026-11-13).

## 2026-11-20 The projection's right sidebar shows net worth, cash flow and the FIRE portfolio

**Context.** #320 redesigns the right sidebar of the projection page into
three sections, each with a year-on-year badge. The frames left open what the
Cash flow headline counts and what the Transfers row shows, and they have no
Key figures section, where liquid net worth, year-on-year and the income and
expense totals lived.

**Decision.** Cash flow is income less expenses, property tax and loan
installments. Its Expense row lists the expenses first, then the property tax
and the installments, which look like expenses for now. Transfers shows the
amount that left each source and stays out of the headline. The Key figures
section is dropped: total income and total expenses are the head rows of
Income and Expense, the portfolio value is shown as "FIRE portfolio" instead
of liquid net worth, and the badge's tooltip carries the year-on-year amount.
The "Missing funds" panel of the frames waits for #67, since the engine does
not stop at an error yet. `docs/product/projections.md` and `net-worth.md`
state the rules.

**Why.** An installment drains cash like any expense, so a cash flow without
it would overstate what the year leaves over; it is also what the FI number
counts as living cost. The portfolio value is the figure financial
independence is measured on, so it is the one worth following year by year;
liquid net worth differed from it only by the secured loans.

**Supersedes.** "Liquid net worth ... stays a key figure of a projection for
now" in the 2026-11-19 entry below, and the open question on it in
`net-worth.md`.

## 2026-11-19 Net worth, portfolio value and liquid net worth are three figures

**Context.** The app had three wealth totals and no stated definition for
them: the code said "investable net worth", the FI dialog "portfolio value",
the projection page "liquid net worth", and the FI doc left open whether a
mortgage counts against the portfolio.

**Decision.** Net worth is cash, investments and tangible assets minus every
liability. Portfolio value, also called investable net worth, is cash plus
investments minus loans not secured by an asset, and is what FI % is measured
on. Liquid net worth is cash plus investments minus every liability, and
stays a key figure of a projection for now. The code already computes all three this
way, so nothing changes in the app; `docs/product/net-worth.md` states them.

**Why.** A mortgage belongs with the house it financed: counting the debt
while leaving the house out would put most homeowners at FI 0 %. Liquid net
worth keeps the stricter view, what is left if every debt were paid from
cash and investments alone.

**Supersedes.** The open question in `financial-independence.md` on whether a
mortgage counts against the portfolio value.

## 2026-11-19 A loan without a term is paid until nothing is owed

**Context.** #457: the liability dialog saves a loan with an installment and
an empty term, stored as a term of 0, for instance when the installment does
not cover the interest and no term can be derived from it. The projection
read a term of 0 as "no installments left": the principal landed in cash and
the debt stayed at its full balance for the whole plan. The alternative was
to require a term on every loan with a balance.

**Decision.** The term stays optional. A loan without a term is paid by its
installments until nothing is owed; if the installment does not cover the
interest, the debt grows. A loan with no installment either accrues its whole
interest, since leaving it flat would ignore the rate the user entered while
the two neighbouring cases (a term with no installment, an installment below
the interest) both charge it; it is repaid by a planned pay-off date or a
term. Requiring a term was rejected because a term of 0 is also what Quick
update and the history write when they know only a balance (at 0%, so those
stay flat), and because the runway already pays a termless loan by its
installments. The dashboard's carried-forward balances follow the same rule.

**Not decided.** The runway still leaves a loan with no installment at the
balance entered, as `docs/product/runway.md` states. Unpaid interest joins the
balance once per installment period, on simple interest too, so an unpaid
loan grows faster on a monthly cadence than on a yearly one (1,104.71 against
1,100 on 1,000 at 10%), unless it is compound with its own compounding
frequency; that is how the engine already treated an installment
below the interest, and it is listed in `projections.md` as an open question.

**Supersedes.** Nothing written; the engine's unstated reading of a term of 0
as a finished loan.

## 2026-11-17 Saving the newest snapshot writes its cash flows onto the profile

**Context.** #286: the snapshot dialog let the user correct an income or
expense, but saving only recorded it on the snapshot, so the History table
moved while the dashboard and projections kept the old figure. Editing the
newest row had the mirror problem: it opened at the flows it recorded, which
lag the profile's whenever a flow changed in Financial data, since that
records no snapshot. #228 had made every snapshot save leave the profile's
flows alone, because writing them back undid such a raise.

**Decision.** A row that will be the newest once saved opens its cash flows at
the profile's figures, and saving it records them and writes them onto the
profile. Every other row opens at, and saves, what it recorded, and leaves the
profile alone. Deleting a snapshot never touches the profile's flows. So the
newest snapshot's cash flows are the profile's as of the last save, not
history: a June row saved after a raise records the raise, and one saved after
a rent increase records the new rent and moves its Financial independence.

Two narrower write-backs were tried in the PR and dropped. Writing back the
flows that differ from the previous newest snapshot let Duplicate or a re-dated
older row put an old salary back over a raise. Writing back only the flows that
differ from what the dialog opened at fixed that, but such a row then became
the newest while still recording the old salary, and the newest row re-dated
behind another kept today's flows under its old date.

**Why.** A field whose save writes onto the profile has to show the value it
will overwrite. Opened at what June recorded, its salary field would let the
user correct 4,000 to 4,500 without seeing that the profile is at 5,000, and
the raise would be lost. Opening at the profile's figures also makes an
untouched field mean "keep what runs now" on every path to the newest date.
The cost is that the newest row is not history: it shows what it recorded until
it is next saved, and then takes the profile's flows even when the save only
corrected another figure. Keeping the newest row as history, opening at what it
recorded and writing back only typed fields, stays an open question in
`docs/product/snapshots.md`.

**Supersedes.** #228's rule that saving a snapshot never writes the profile's
cash flows. Deleting one still does not. It also narrows two rules to rows that
are not saved as the newest: "A snapshot's unrecorded cash flows stay
unrecorded" (2026-11-05), since the newest row's flows open at the profile's
figures and are recorded on any save, and "an edit saves only what was typed"
(2026-11-12), since an edit of the newest row saves every cash flow. Saving
only the typed ones would leave the row recording a figure the dialog did not
show, and that figure would be written over the profile's.

## 2026-11-16 An investment has no Exit field

**Context.** The plan dialog let an investment be given an exit date, which
sold the whole balance into cash. A one-time transfer with the "Max" amount
now does the same and says where the money goes, so the field was a second
way to do one thing. Agreed with design in the review of #430; frame 1380
draws only Fees.

**Decision.** No investment dialog has an Exit field or section, in a
projection or in financial data. Saving an investment from the plan dialog
drops an exit it stored. The `exit` fields are still read by the schema and
the engine; removing them is a follow-up.

**Supersedes.** The Exit section "An imported item is edited as a local
override" (2026-11-13) gave an imported investment.

## 2026-11-13 An imported item is edited as a local override

**Context.** The plan dialogs showed every item the same fields whether the
plan added it or it came from financial data. For a financed asset that meant
a down payment, which since 2026-11-05 was made up for an imported asset as
the price less the balance owed. The design (Figma frames 1360 to 1366 and
1380 to 1386) treats the two differently: what the plan adds is planned
(a purchase, a price, a down payment, a start); what was imported already
exists, and those fields mean nothing for it.

**Decision.** An item whose id is in its list in the plan's `base` is
imported. Its dialog shows a "Local override" notice and no name field, and
keeps the less-used fields in sections that start closed. An imported
investment has no start; an imported tangible asset no purchase or
down payment, and its outstanding balance is edited directly, untouched by a
change of value; an imported liability no start or principal, only the
outstanding balance. Incomes, expenses and transfers keep their fields, with
the timing in a Timeline section. An item added in the plan keeps the dialog
it had.

**Supersedes.** The part of "A projection stores a financed asset's down
payment" (2026-11-05) that opened an asset copied from financial data at the
price less the balance owed. That fallback now applies only to an asset an
MCP tool wrote into a plan without a down payment.

## 2026-11-13 The outdated and Last updated notices can be dismissed for the browser session

**Context.** #369 and #407 redesign the two notices that say figures are not
current: the outdated bar on a projection and the Last updated alert above the
dashboard's key indicators. Both become yellow and gain a way to close them
("I understand", and an x). The frames do not say what closing remembers. In
#369 David proposed remembering nothing, so the bar would return every time
the projection is opened.

**Decision.** Closing either notice hides it for as long as the browser stays
open (`sessionStorage`), and it is back in a new session while it still
applies. Returning on every page visit would make closing pointless for
someone moving between the dashboard and a projection; forgetting it for good
would remove the only hint that the figures on screen are projected or out of
date. Each is dismissed for the state it was closed in, so it returns in the
same session once that state moves on: the outdated bar per projection and
for the financial data of that moment, so a further change to financial data
brings it back; the Last updated alert for the date it names on that profile,
so it returns once a newer update has gone stale. Closing the Last updated
alert also puts away its Quick update button, the only one on the dashboard
and the History page, until the alert returns; the notice is the nudge to
update, and a user who closes it has declined for now.

## 2026-11-12 Assets and liabilities share one scale on the plan chart

**Context.** #422: the plan chart scaled assets and liabilities separately,
each to fill its own area (assets above a baseline fixed at 75% of the
height, liabilities below it), so a 20 000 EUR loan drew taller than
286 000 EUR of investments. The 75/25 split came from the first chart
prototype, built before it had real data.

**Decision.** One scale covers the range from the largest liability to the
largest asset total, so every bar is proportional to its value. The
baseline sits where that range puts it: at the bottom when there are no
liabilities, higher as they grow. Grid lines stay evenly spaced and are
anchored on the baseline. The plan card thumbnail follows the same rule.

**Supersedes.** The fixed 75/25 split between assets and liabilities.

## 2026-11-12 A History chart dot edits its snapshot, and an edit saves only what was typed

**Context.** #345 asks for a click on a History chart dot to edit that
snapshot, on the dashboard as well as the History page. Frames 1308 (edit)
and 1309 (add) draw one snapshot dialog for both; the History page already
used it for its table's Edit and its Add button, and on Confirm it wrote
every field back, including estimates seeded for items the snapshot never
recorded.

**Decision.** Clicking a recorded dot, on either chart, opens that dialog in
edit mode for the dot's snapshot. The projected "now" dot, shown when today
has no snapshot, opens it in add mode for today, seeded with today's
estimate as the History page's Add is; its tooltip reads "click to add". In
edit mode Confirm writes only the figures the user typed; everything else in
the snapshot stays as recorded, and an item it never recorded stays unrecorded
unless the user types a figure for it. A financed asset's value and debt are
one entry, so editing either writes both; a debt the snapshot never recorded
is written only when the user types one. An untyped field opens at what the
saved snapshot will hold, also after a re-date. Adding or duplicating a snapshot still records every
field. The dialog grows to the window's height less 32px at the top and the
bottom; its title bar and footer stay put and the sections scroll between
them. It edits only what a snapshot records (cash, balances, asset values and
debts, income and expense amounts) as plain inputs: the frames' collapsible
item cards, their add buttons and a transfers section are left out, since a
snapshot holds no item names, settings or transfers. Those are edited in
financial data.

**Why.** An edit corrects a reading the user recorded; writing back
untouched seeded figures would add estimates they never confirmed. A new
snapshot has nothing recorded yet, so every field is its figure.

## 2026-11-06 The History chart tooltip shows the reading on each date

**Context.** #345 adds a tooltip to the History chart's dots (Figma frame
1360-86910). #292 asks for some reward for updating one's data; showing each
figure's change since the previous snapshot in this tooltip was tried and
dropped, since the frame has no room for it.

**Decision.** Hovering (or focusing) a dot draws a vertical guide and shows
the date, net worth, runway and financial independence on that date, as in
the frame, with no change labels. On the History page a recorded dot opens
its snapshot for editing; the dashboard chart has no edit dialog, so it does
not, which leaves #345 open. #292 stays open.

**Why.** The tooltip follows the design. Savings rate is not in it, following
the #345 frame.

## 2026-11-06 An age is reached in the birthday month

**Context.** A cash flow or transfer timed "when your age is N" resolved to
the whole calendar year the user turns N: one ending at 60 ran through
December of that year and one starting at 60 ran from its January. A salary
ending at 60 and a withdrawal starting at 60 therefore both ran for the whole
year, and the plan showed a year of double income that nothing explained.

**Decision.** An age-based start takes effect in the birthday month of the
year the age is reached, and an age-based end runs until the month before
it, so a flow ending at an age and one starting at the same age hand over
without a gap or an overlap. With a January birthday a flow ending at an age
has no month left in that year and stops with the previous one. The month
comes from the profile's birth date, which the user enters as a month and a
year. This covers incomes, expenses and transfers, whose amounts already
scale with the months active in a year. A start and an end at the same age
is therefore an empty range, and the form and the schema reject it, as they
do a same-year date range that ends before it starts. A planned purchase,
sale or loan timed by age is still a whole-year event in that year, as it
was. The rule is stated in `docs/product/projections.md`.

**Why.** "When your age is 60" names a birthday, and the user plans a
handover at it. Assets and loans are yearly events in the engine, so moving
them to a month is a separate change with its own cases.

## 2026-11-06 A transfer's amount is what arrives after the tax

**Context.** The 2026-11-05 decision below deducted the estimated tax from
the transfer's amount, so a 3,000 a month withdrawal taxed on its gain landed
less than 3,000 in cash, and a plan whose expenses were 3,000 a month ran out
of cash a few years into retirement with no visible cause in the plan.

**Decision.** The amount of a transfer that deducts tax is what the
destination receives. The source gives up the amount plus the tax: with gain
share _g_ and rate _r_, amount / (1 − _g_ · _r_) leaves the source, and the
tax is _g_ · _r_ of that gross. The insufficient-funds check is against the
gross. A "Max" transfer still sweeps the whole balance and lands it less the
tax, as there is nothing to gross up from. A source that holds the amount but
not the tax on top is swept the same way rather than skipped, so entering
exactly the balance still empties it. Exit and entry fees are unchanged:
they still come off on the way, so with fees the destination receives the
amount less the fees. The dialog's extra box shows the gross leaving the
source with the tax and the gain it was applied on; the Figma frames draw it
as a net figure, which is now the amount itself. (#406 follow-up)

**Why.** The user thinks in what they will have to spend, and asks the app to
work out the tax, not the other way round. Grossing up for the fees as well
would be consistent but changes a rule older than the tax switch, so it is
left as it is for now; showing what actually arrives with fees on is #413.

## 2026-11-05 A figure Quick update did not get from the user is stored as unknown

**Context.** Quick update saved its own prediction for every row the user left
alone, so a guess and a checked figure looked the same in the history. A
snapshot could not say "I don't know this figure" (#372).

**Decision.** A cash or investment row left untouched or erased in Quick update
is stored with no number. History calculates it on read, linearly by date
between the nearest known values, and the newest date reads the profile. An
unknown just before an investment is sold keeps its last known value. A number
on today's snapshot stays a number when a later Confirm that day leaves it
untouched. The dialog shows a typed figure and its change in bold and an
estimate at regular weight. Nothing else changes: no estimated or incomplete
state on the chart or in the table, no unknown control in the snapshot dialog,
and other figures stay recorded as numbers. An unknown with no earlier number
reading as 0, and the marking of calculated figures, stay open on #372.

**Why.** No marker is needed: a missing number already says the figure was not
given, and a stored prediction would go stale once a later figure arrives.
Linear works for cash, which has no APY, and always meets both known values.
A sale is a jump, so sloping towards the 0 after it would show a dip in net
worth that never happened. Confirming again the same day says nothing new about
a figure already given that day, so it must not lose it.
This replaces the rule proposed in the issue that the newest snapshot states
every figure; the profile states them instead.

## 2026-11-05 A transfer deducts an estimated tax on its gain

**Context.** With the Settings tax rules gone (#386), nothing in a projection
modelled the tax on selling an investment. The Figma transfer dialog adds a
"Deduct estimated tax" switch with a rate, "applied to a rough estimate of the
gain, based on the investment's APY" (#313).

**Decision.** A transfer may deduct an estimated tax at its own rate from
what leaves an investment. The gain is estimated from the source's APY and
the years it has been held in the plan: a balance that grew by (1 + r)^n is
gain for 1 − (1 + r)^−n of it, so a sale in the plan's first year carries no
tax. The tax comes off the gross gain share, before the exit fee, and reduces
what reaches the destination. Cash has no gain, so the switch is only shown
when the source is an investment. The dialog previews the net transfer, what
arrives after the tax and the fees, with the tax and the gain it was applied
on, and counts the holding years exactly as the engine does. (#313)

**Why.** A plan keeps no cost basis, so the gain since the plan start is the
only estimate it can make without inventing history, and the APY is what the
user already entered. A per-transfer rate puts the tax where the sale is
decided, with no global rule to maintain. The estimate is knowingly rough: it
treats the whole balance as compounding since purchase, so an investment built
by contributions has its gain overstated (1,000 a year for 30 years at 7 % reads
as about 87 % gain where the real share is about 70 %), and it uses the gross
APY while the engine grows the balance at APY less TER and fee drag. The UI
says "rough estimate" for that reason.

## 2026-11-05 Runway is a drawdown the user configures

**Context.** The Runway card divided investable net worth by annual outflows:
one number, no way to see what it assumed, and nothing a user could change
(#219). The Figma dialog offers three switches: withdraw from investments,
include income, sell tangible assets. Under the first and the last a growth
checkbox appears while the switch is on, and a tax rate on the gain while
growth is on (frame 1377 shows everything on, frame 1389 the collapsed
default, revised on 2026-11-03).

**Decision.** Runway is a month-by-month drawdown of today's balances against
today's recurring outflows: cash first, then investments, then tangible
assets, as far as the switches allow. Loans run on their own schedule for
their remaining term, and selling a financed asset settles what it still owes
on that schedule. Investments grow at their effective APY and assets at their
own value-over-time rate only when the growth checkbox is on; nothing else
moves, so the figures are nominal and flat. Tax takes its rate of the gain
accrued since today, since today's balance is the only cost basis Kalkul has,
and the two rates are the runway's own. The defaults are the frame's: investments on
without growth, income and asset sales off, both rates 0. That is close to
the old ratio, not equal to it: loans are paid by installment over time
instead of being subtracted up front, and a loan with no installment is never
paid. Money that never runs out reads "100+ years". Each setting is a flat
optional field on the profile, the shape `fi_withdrawal_rate` uses, so Apply
writes only what changed and the MCP `update_profile` sees them as plain
fields. Projections keep the ratio for their per-year runway. (#391)

**Why.** A drawdown answers the question the card asks, "how long", with the
loans paid as they fall due rather than netted off today, and it lets each
switch mean one visible thing. Tax on the gain since today is the only
estimate that needs no purchase history. Flat fields rather than a nested
object keep one storage shape for both calculation settings and keep the
fields-only save rule.

## 2026-11-05 No capital gains tax rules in Settings

**Context.** The Settings page let the user enter default capital gains tax
rules by holding period, and a projection taxed the gain share of an
investment withdrawal at the matching rate, which needed a cost basis per
investment. The cost-basis work in #344 concluded that a plan keeps no cost
basis, and the rules were left behind (#386).

**Decision.** The tax rules, their profile fields and the cost-basis tracking
are removed. A projection charges no capital gains tax on a withdrawal; only
the exit and entry fees apply. Tax on a transfer's gain is instead an estimate
the user turns on per transfer, from the investment's APY and the years held
(#313). The runway's own tax rates (#391) are unaffected, as they never read
these rules. (#386)

**Why.** Rules the user types by holding period need a cost basis to apply
to, which the plan no longer keeps, and nothing but the projection's
withdrawal path read them. A per-transfer estimate asks for one rate where it
is used. Pre-production data needs no migration.

## 2026-11-05 A projection stores a financed asset's down payment

**Context.** The plan dialog showed the down payment as the price less the
balance owed. A new asset has no balance, so the field filled in with the
price as it was typed (#263), and every attempt to hold it (#307, #381) had to
decide per keystroke whether the price or the balance wins, with a different
answer for a new, an existing, a paid-off and an underwater asset.

**Decision.** A tangible asset in a projection carries `down_payment`. The
projection's loan is the price less the down payment, recomputed when either
is edited; nothing fills the down payment in from the price. An asset copied
from financial data, which knows only the balance owed, opens at the price
less that balance, so the projection agrees with the dashboard until the user
types another figure. Financial data does not store a down payment.
Supersedes the derived field from #228's dialog.

**Why.** The two numbers answer different questions: what was paid in cash,
and what is owed now. Financial data needs only the second, which comes from a
statement and amortizes forward. A projection is a scenario rerun from its
first year, so there the first is an input the user may change, past or
future, and the second follows from it. Deriving one from the other in the
dialog was the source of every regression.

## 2026-11-05 Liabilities include the loans behind financed assets

**Context.** A plan's liabilities total counted the loans behind financed
tangible assets, but the per-item breakdown beside it listed standalone
liabilities only, so the rows did not add up and an MCP agent could not say
what the debt was (#390).

**Decision.** Liabilities include the loans from tangible assets. Every
liability is always shown, whether or not it is attached to an asset, and the
sidebar marks the ones linked to an asset under Liabilities. A paid-off loan
stays listed at 0. This replaces the earlier code rule that a financing is
tracked as part of its asset only. (#390)

## 2026-11-05 A snapshot's unrecorded cash flows stay unrecorded

**Context.** Snapshots saved before cash flows were recorded, a window of about
four days in September, were filled from the profile's current flows on load,
and the next save stored those as if recorded on that date. #287 proposed
leaving them absent in storage and falling back at read time.

**Decision.** Nothing fills them in, in storage or at read time. An omitted list
means nothing was recorded, as in every other section of a snapshot, and a
History row without recorded expenses shows a dash for Financial independence,
in the table and in the chart's tooltip, and for the runway in the tooltip. The
snapshot dialog opens such flows at zero on the row's own date, and they stay
unrecorded on Confirm unless a field in their section was typed. A snapshot
added between such a row and the next one opens its flows at zero as well
(`seedSnapshotOn` carries the row forward), and there Confirm records them. This settles #287 differently from what it
proposed. (#396)

**Why.** Browsers that saved since September already hold the filled-in flows,
and those look exactly like recorded ones, so a read-time fallback could not
correct them. That leaves only browsers that have not saved since and backups
from that window, which does not justify a fallback before Kalkul has users to
keep. The dash is there because financial independence or a runway measured
without the day's expenses would count loan payments alone as the cost of
living. Editing another figure of the row must not undo that, which saving
the dialog's zeros would. The added snapshot is a new record the user
confirms rather than a correction of an old one, and its zeros are accepted
because the case is rare and a zero looks wrong on screen.

## 2026-10-29 Financial independence uses a withdrawal rate the user sets

**Context.** The Financial independence card compared investable wealth with
25 times annual outflows, the 4% rule, with no way to see or change that
(#220). The Figma dialog shows the inputs and lets the rate be changed.

**Decision.** The FI number is annual outflows, expenses plus loan
installments, times 100 over the withdrawal rate; FI% is the portfolio over
that number. The portfolio is cash plus investments minus standalone loans. The
rate lives on the profile, defaults to 4%, must be above 0 and at most 100, and
applies everywhere FI% is shown: the dashboard card, the History table and each
year of a projection. The landing page sample keeps 4%. (#392)

**Why.** Installments count as outflows because they are paid every month
whether or not the household works; leaving them out would call someone with
a large mortgage independent too early. A mortgage is not subtracted from the
portfolio because the house that secures it is not in the portfolio either;
subtracting one without the other would count the house as a pure debt. Both
keep the card's existing behaviour, so at 4% no figure moves. The dialog copy
says so rather than "minus liabilities". The rate is a setting about how the
user reads their numbers, not financial data: it sits on the profile next to
the language, a projection reads the live rate rather than copying it the way
it copies `inflation_rate`, and History rows recompute with today's rate, so
changing it moves every FI figure at once and they stay comparable.

## 2026-10-29 Repair drops items that are not running today

**Context.** Converting stored data to the no-planned-timing rule had to do
something with a profile item dated in the future or the past. Marking every
such item as running turned a pension starting in 2040 and a house to be bought
in 2030 into today's net worth.

**Decision.** The repair decides against the repair date. Started and not yet
ended becomes running. Not started yet, or already ended, sold or paid off, is
dropped from financial data with a console warning. Plans keep their timed
copies. (#366)

## 2026-10-29 Financial data carries no planned timing

**Context.** Plan dialogs used to write start, end, exit, sale and pay-off dates
onto the profile item, so an edit in one projection showed up in the next.

**Decision.** A profile item is always already running: start now, end never,
pay-off at term, no exit or sale date, never one-time. The schema rejects
anything else. Timing is a modelled change and lives on the projection's copy
only. A new projection starts every item at the plan's start with no end.
Example personas moved their future-dated items (Jan's pension) onto their
plans. (#366, closes #318)

## 2026-10-19 A dialog saves only the fields it changed

**Context.** Saving a whole item from a dialog overwrote edits made to the same
item elsewhere, in another tab or by the MCP tools.

**Decision.** A dialog applies only the fields the user changed onto the item
as stored now. (#342, after #341 did the same for the list editors)

## 2026-10-17 A projection is a copy and does not follow financial data

**Context.** Projections read financial data live and stored only their
overrides, so a plan could never be built on a different premise and an edit
inside a plan leaked into the profile. The alternative discussed in review was
storing overrides as patches merged over current financial data.

**Decision.** A projection is a copy of financial data taken when it is
created, or empty when the user chooses not to start from their finances.
Whatever changes inside the projection lands on the copy. It does not follow
financial data afterwards; the plan page says when financial data has changed
since. Bringing a plan up to date is a planned feature with the plan's `base`
as the merge ancestor. Projections never write financial data; an ESLint rule
enforces it under the plan routes. (#364, confirmed in the #366 review)

## 2026-09-25 A loan the plan takes on pays its principal into cash

**Context.** Adding a liability to a plan raised the debt but not the cash, so
borrowing looked like losing money.

**Decision.** A liability the plan takes on pays its balance into cash in the
year it starts. Debt the plan was created with pays nothing in, because that
money is already in today's balances. (#323, closes #322)

## 2026-09-25 Cash always exists

**Context.** A plan could exclude cash, which turned every flow through it into
a special case.

**Decision.** Every plan has a cash balance and every flow runs through it,
with the insufficient-funds check always applied. A plan cannot exclude cash.
(#332)

## 2026-09-08 Pre-production: no backwards compatibility

**Context.** Kalkul has no production users whose data it is committed to
keeping; everything lives in the user's browser.

**Decision.** Schemas, stored shapes, storage keys and the MCP surface may
change in place, with the old path deleted. Transitional repair helpers exist
only to smooth a change in progress. This holds until kalkul.app is announced
publicly. (AGENTS.md, project status)
