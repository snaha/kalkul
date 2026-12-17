# Decisions

Product and strategic decisions, newest first. One entry per decision: the
context in a line or two, the decision, and what it supersedes. Append only;
a reversed decision gets a new entry that names the old one. The reasons live
here, the rules they produce live in `docs/product/`, and the code follows
both.

A PR that makes or changes a decision adds the entry in the same PR. Decisions
made in a review thread or a meeting are added the same day by whoever made
them.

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

## 2026-12-03 A dividend is paid by the month, a twelfth of the yield on the balance the month opens with

**Context.** The dividend yield was written for a projection that stepped by
whole years: each year paid the yield's share of the balance the year opened
with, and the first year, which was not compounded, paid nothing. The
projection now runs month by month ("The projection runs month by month",
below).

**Decision.** Each month pays a twelfth of the dividend yield on the balance
the month opened with, the months of a first year included, and the tax on
dividends is taken off each payment. The success fee needs no rule of its
own: it is part of the effective return, which is applied month by month like
the TER.

**Why.** A yield is quoted as a year's dividends over the current price, so a
twelfth a month on the current balance is what it says: 2% on a flat 12,000
is 20 a month. The monthly rate that compounds to the yield, the way growth
is split, pays 19.82 there, and a dividend that is paid out does not
compound. Paying once a year on the opening balance would have kept the old
figures but has no answer for a first year of a few months. Supersedes "the
balance the year opened with" in the entry on the dividend yield below.

## 2026-12-03 A dividend can be taxed at a rate set on its investment

**Context.** A dividend reached cash whole, so a plan living on dividends
overstated what it could spend; the entry below left the tax open.

**Decision.** An investment has a tax on dividends in percent. A projection
takes that share off each dividend before it reaches cash and lists it under
Fees and taxes as the investment's dividend tax; the dividend stays whole
under Income. The rule is in `docs/product/projections.md`.

**Why.** A rate per investment, because the rate depends on where a fund is
domiciled and how it is held, and the transfer tax is already a rate the user
enters on the item. Listed apart from the dividend, like every other tax of a
plan, so Income shows what was earned and Fees and taxes what it cost. This
supersedes "untaxed" in the entry below.

## 2026-12-03 An investment can pay a dividend yield into cash

**Context.** An investment had one return and everything it earned stayed in
its balance. A distributing fund could only be entered at its price return,
with the dividends appearing nowhere, so a plan that lives on dividends could
not be drawn and it could not be compared with the same fund reinvesting.

**Decision.** An investment has a dividend yield in percent. Each compounded
year of a projection pays that share of the balance the year opened with into
cash, on top of the growth at its annual return, and lists it under Income as
the investment's dividends. The rule is in `docs/product/projections.md`.

**Why.** On top of the annual return, not out of it: price return and yield
are the two figures a fund states, and reinvesting is then the same fund with
the yield added to its return. Into cash, because cash is where every flow of
a plan runs. Untaxed and projection-only for now; both are open questions.

## 2026-12-03 Cost basis follows average cost

**Context.** Paid in subtracts every withdrawal in full, so an investment
that was partly sold after it grew shows a negative figure: the Bitcoin holding
of the sample profile reads −17,418 paid in while still worth 79,471. That is the
right input for the gain and the return, but it does not say what the money
still invested cost.

**Decision.** History shows a cost basis beside Paid in. The first recorded
balance is its own cost, money paid in adds its amount, and a withdrawal takes
off the share of the basis it takes of the balance, estimated on its date from
the return of the period it falls in. Average cost was chosen over taking a
withdrawal off the basis first, which understates the basis after an early
sale, and over lots, which need purchases Kalkul does not record. It is shown
only; nothing is taxed or projected from it. The rule is in
`docs/product/past-transfers.md`.

## 2026-12-03 An actual return is measured only as far as the transfers are known, and a projection uses it from three years on

**Context.** The actual returns (entry below) were checked the same day
against the statements behind a real history. The arithmetic held, and so did
the inputs of the funds whose statements were at hand. Two kinds of figure
were still not fit to grow a projection at. One had a balance recorded months
after the date its past transfers were entered to, so everything paid in
since counted as gain. The other was a fund recorded for just over a year:
its yearly rate moved by several points from one month's balance to the next.

**Decision.** An investment that states the date its past transfers are
complete to is measured to its last recorded balance before the first
stretch, after that date, whose snapshot recorded no recurring transfers. The
balances after it are listed without figures, and its row on History says
where the measurement stops. When nothing is known past the first balance it
is measured over all of them and reported as unrecorded, as before. A
projection grows an investment at its actual return only when that return is
measured over 1,095 days or more. A shorter one is still shown beside the
Annual return. This replaces "every investment with a yearly actual return"
and "under a year" in the entry below.

**Why.** A return that counts unknown contributions as gain is wrong, not
imprecise, and it is the one figure the user cannot check by eye. Stopping
where the record stops keeps a smaller figure that is true. It applies only
where a date is stated: that is where the user says how far the transfers are
known, and without one nothing marks the point, so the investment is measured
and reported as unrecorded as it was. Three years is a judgement, not a
derived number. Over one year the rate depends on which month it is read in,
and a projection compounds it for decades. The threshold for showing a yearly
rate stays at a year: as history the figure is true. Not decided here: a
choice per investment, a cap for volatile holdings, and money that reaches an
investment from outside the user's balances (a state or employer
contribution), which no past transfer can record.

## 2026-12-03 A projection can be drawn at the investments' actual returns, as a switch that is not stored

**Context.** History measures what each investment returned between its
recorded balances (2026-11-26), and a projection grows it at the Annual
return the user entered. The two were never side by side, and nothing showed
where the user's finances go if their investments keep doing what they did.
Asked for on 2026-12-03 with two conditions: the performance is always
measured over the whole time the investment was held, and money paid in or
taken out must not count as performance.

**Decision.** An investment's actual return is the return History already
shows: money-weighted, from its first recorded balance to its last. It is
stated under the Annual return in the investment's Financial data card and in
a projection's dialog for an imported investment. The plan page has an Actual
returns switch that grows every investment with a yearly actual return at it,
with no TER, success fee or ongoing entry fee taken off. An investment
recorded for under a year keeps its Annual return. The switch is page state:
not stored, off on every visit, and it changes nothing on the projection.

**Why.** Money-weighted, not time-weighted: it is the Annual return that,
entered on the first date with the same transfers, would have landed on the
closing balance, which is the question a projection asks. A time-weighted
return, linked over the periods between recorded balances, was tried against
real history the same day. For funds with steady contributions the two agreed
within about a point. For volatile holdings with irregular transfers the
linked figure moved by tens of points and changed sign, because a period with
little money in counts as much as one with a lot and one balance or transfer
that is slightly off carries through every later period. Net of fees: a
recorded balance is what was left after them, so taking them off again would
count them twice. Not under a year: a few months turned into a yearly rate
and compounded for decades is noise. Not stored: a projection does not follow
financial data (`projections.md`), and a stored switch would either follow
the history or need its rates copied, which nobody has decided. That the
switch takes every investment at once is the first thing real data argued
against (`past-transfers.md`, open questions).

## 2026-12-02 An investment can carry a success fee, a share of each year's gain after the TER

**Context.** Some platforms charge a success fee, a share of the gain, on top
of the TER of the funds they hold. An investment had a return, a TER and entry
and exit fees, so a plan stated with a return, a TER and a success fee could
only be entered with the return lowered by hand.

**Decision.** An investment has a success fee in percent. Each year it takes
that share of the gain left after the TER and the ongoing entry fee. A year
without a gain has none, and a fee over 100% takes the whole gain. It lowers
the effective return wherever an investment grows and is listed in the
investment's fees with the TER.

**Why.** After the TER, not before it: a fund's price already has its TER in
it, so the gain a platform sees and charges on is net of it. Charged on each
year's gain with no high-water mark: a projection's return is the same every
year, so the mark would never hold a fee back.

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
from a figure the user gave.

**Decision.** In the tooltip a category is bold when every figure in it was
given on the date and at regular weight when any was calculated. Net worth
is bold only when every category is. Runway and FI are bold when cash and
investments are. The projected point after the newest snapshot is at regular
weight throughout.

**Why.** Quick update already shows a typed figure bold and an estimate at
regular weight, so the mark means the same in both places. A total is only
as known as its parts, so one unknown item makes its category and net worth
calculated. Runway and FI are measured on cash and investments, so an
unknown property value does not touch them. The chart's line and dots and
the History table are left as they were; whether they mark a calculated
figure stays an open question.

## 2026-12-02 The History chart stacks the categories behind net worth

**Context.** The History chart drew net worth alone. A house bought on a
mortgage, a market gain and saved cash all moved the one line, so the chart
showed that net worth changed and not what changed it. The tooltip opened
only on a dot of that line.

**Decision.** The History chart draws cash, investments and tangible assets
as bands stacked up from zero and liabilities as a band running down from
it, with the net worth line over them. The tooltip lists the categories for
the date nearest the pointer anywhere over the chart. On the History page a
legend hides and shows each category. The dashboard's History card draws the
same chart without the legend.

**Why.** Stacked, the top edge reads total assets and each band's thickness
reads that category's amount, so the picture adds up to the net worth line
the way the projection chart's bars do; the stacking order is that chart's.
A free-standing line per category was tried first and set aside: the lines
crossed and could not be added up by eye. A financed asset is split into its
value and its loan, as net worth already counts them, so buying a house shows
as a band appearing on each side of zero and not as no change. The dashboard
card leaves the legend out because it has no height to spare and the Net
worth card above it names the same colours.

## 2026-11-27 A property or car value can be unknown, and reads its next known value before the first

**Context.** A snapshot could hold cash or an investment as unknown
(2026-11-05), but an asset entry had to state a value. Backfilled history
knows a flat's purchase price and what it is worth today, and nothing in
between, so every date between had to carry a guess entered as a figure.

**Decision.** A tangible asset entry with no `value` is unknown and is
calculated on read by the same straight line between its nearest known
values. With no earlier number it takes its next known value, where cash and
an investment read 0. Debts stay numbers, on a financed asset and on a
liability.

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

## 2026-11-26 A figure a snapshot holds as unknown is not a recorded balance

**Context.** A snapshot can hold cash or an investment as unknown, and
History calculates the figure between the known ones on either side
(2026-11-05). Investment performance read every snapshot of an investment as
a balance, so an unknown one counted as zero: a crash and a recovery that
never happened.

**Decision.** Investment performance takes only figures that were given. A
snapshot that holds the investment as unknown is not one of its recorded
balances: the measurement does not start, end or split there. It still
closes the period of the recurring transfers it records.

**Why.** The calculated figure is a straight line between two others, so
measuring to it would report the interpolation as a result, the same reason
the measurement stops at the newest snapshot and not at today's estimate.
The recurring transfers are a different record on the same snapshot: they
were running on its date whether or not the balance was checked.

## 2026-11-26 A known balance of one investment is its own record, not a partial snapshot

**Context.** Statements and price histories give what one investment was
worth on dates long before the first snapshot: a broker's year-end value, a
wallet's holdings times the day's price. A snapshot could not hold them. It
records everything the user has on its date and reads what is missing as not
held (#372), so a snapshot carrying one investment would put a net worth on
the History chart that is only that investment. The opening balance could
not either: it is one date per investment.

**Decision.** The profile holds `past_balances`: what one investment was
worth at the end of a past date, any number per investment. They join the
snapshots that record the investment, its opening and its closing as its
recorded balances, between which it is measured period by period. A past
balance is in no net worth figure, no snapshot and no projection. A snapshot
that records the investment on the same date wins. The opening balance stays
as it is.

**Why.** It lets the history of one investment go as far back as its
statements do without claiming anything about the rest of the user's money
on those dates, and it gives the return of each period where one opening and
one closing gave a single figure. Partial snapshots would need an unknown
value and a rule for drawing an incomplete net worth, which #372 still
leaves open; this does not block it, since a snapshot that can say "unknown"
could later take these balances in. The opening is kept apart because it is
the balance at the start of a day, zero for an investment opened that day,
which a balance at the end of a day cannot say.

## 2026-11-26 Past transfers stated complete are not topped up with recurring ones

**Context.** A snapshot records the recurring transfers running on its date,
and they are assumed to have run over the period it closes. A bank export
loaded as past transfers holds the same standing order payment by payment, so
every period after the first snapshot counted it twice. Two fixes were
weighed: linking each entered payment to the recurring transfer it belongs
to, or stating how far the entered transfers are complete.

**Decision.** An investment may state the date its past transfers are complete
to. Up to that date only past transfers count; the recurring assumption
covers only what lies after it. Nothing is stated by default.

**Why.** Completeness is what the user actually knows: an export or a
statement ends on a day. One date per investment is one statement to make and
to keep true, where a link on every payment is hundreds, and a period with
only some payments linked would still be wrong. It is per investment because
sources differ: a bank export, a broker statement and a wallet export end on
different days. After the date the recurring transfers take over again, which
is the estimate wanted until the next export.

## 2026-11-26 A past investment is history, not financial data

**Context.** The past transfers prototype measured only investments held in
financial data. A position closed before the first snapshot, often the
largest part of someone's history, had nowhere to be: financial data is what
the user has today, and an investment kept there at zero would show up in
snapshots, Quick update and every projection's copy.

**Decision.** The profile holds `past_investments`: a name, the date it
closed and the balance left. A past investment is measured from its opening
to its closing with the past transfers that name it, and is listed after the
investments held. It is in no balance, snapshot or projection. It is entered
by hand on the History page; turning a held investment into a past one when
it is sold is left open.

**Why.** It keeps financial data to what the user has, and puts everything
about the past beside the snapshots, where past transfers and opening
balances already are. A stated closing, like a stated opening, is the user's
word on a date the snapshots do not cover. Converting a held investment
touches the financial-data pages and the baseline snapshot, so it waits for a
decision of its own.

## 2026-11-26 An investment can state an opening balance before its first snapshot

**Context.** The past transfers prototype measured an investment from its
first snapshot only. Bank statements give years of dated transfers and no
valuations, so someone starting Kalkul today has the flow history of an
investment and one balance, and none of that history counted. Reading the
first transfer on record as the start would misread a partial record as an
investment that began empty.

**Decision.** An investment may state one opening balance: what it held at
the start of a date before its first snapshot, zero for one opened that day.
It is measured from there, with every past transfer from that date on. Only
past transfers count before the first snapshot. Openings are kept in
`investment_openings` beside the snapshots, not on the investment.

**Why.** Only the user knows whether the record is complete, so they say so
instead of the app guessing. Off the investment, because a projection copies
and compares investments, and stating an opening would mark every projection
as outdated. One date and balance covers the two cases met so far, an
investment opened on a known day and a balance known from a statement;
several known balances wait for #372.

## 2026-11-26 Past transfers are a dated ledger beside the snapshots

**Context.** Kalkul records what each balance was (snapshots) but not what
moved between balances, so a contribution and a gain look the same and the
only return an investment has is the one the user typed. Cost basis was built
(#254) and removed (#386) for the same missing fact, and #484 asks for it
again. Two shapes were weighed: one "paid in" number per investment per
snapshot, or a list of dated transfers.

**Decision.** A prototype of the dated list. The profile holds
`past_transfers`, each an amount that moved between cash and an investment, or
between two investments, on a past date. A past transfer explains the change
between two snapshots and never changes a balance. Each snapshot also records
the recurring transfers running on its date, which are taken to have run over
the period it closes. From the two, the History page shows per investment
what was paid in, the gain and a money-weighted return, measured between
recorded balances only. The rules and what is still open are in
`docs/product/past-transfers.md`.

**Why.** A list also gives an overview of what happened and can later take
purchases, sales and loans, which one number per snapshot cannot. Recording
the recurring transfers in the snapshot means a regular saver enters nothing.
Keeping balances in snapshots alone avoids counting a move twice, once in
Quick update and once as a transfer. It is history, so the rule that financial
data carries no planned timing stands.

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
