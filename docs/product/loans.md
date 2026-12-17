# Loans

A loan is either a standalone liability or the financing of a tangible asset.
Both have the same fields and are entered through the same rows of a form.

This doc holds the rules of the loan forms. How a projection pays a loan, when
it starts and how it is paid off are still in `projections.md`, and move here
as they are revised.

## Vocabulary

| UI label               | Field / code                            | Meaning                                                              |
| ---------------------- | --------------------------------------- | -------------------------------------------------------------------- |
| Outstanding balance    | `outstanding_balance`                   | What is owed: today in financial data, at its start in a projection  |
| Annual percentage rate | `annual_rate`                           | The yearly interest rate, in percent                                 |
| Installment frequency  | `installment_frequency`                 | How often an installment is paid: weekly, monthly or yearly          |
| Installment amount     | `installment_amount`                    | What is paid each period                                             |
| Remaining term, Term   | `remaining_term`, `remaining_term_unit` | How long the loan still runs, in years or months                     |
| ⇄ (between the two)    | `LoanPairState.linked`                  | Whether one of Installment amount and Term is calculated             |
| (a recorded loan)      | `LoanPairMode` `'recorded'`             | A loan that exists: in financial data, or imported into a projection |
| (a designed loan)      | `LoanPairMode` `'designed'`             | A loan a projection takes on                                         |

## Rules

### A loan is recorded or designed

- A loan in financial data is recorded: the user copies its figures from a
  statement.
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

A projection pays the installment each period and whatever is still owed in
the last period of the term. Typed figures that disagree therefore lead
somewhere the user may not expect, and a line under the two fields says where:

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

## Worked examples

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

## Open questions

- The switch and the line under the fields have no Figma frame. The frames
  for the financial data cards and the imported override draw the ⇄ as a sign.
- A financed asset stored with a term and no installment is given the
  calculated installment when its form opens. That predates this rule and
  rewrites a stored figure; whether it stays is not decided.
- Whether "more than two installments" and "one installment early" are the
  right thresholds for the line.
- Whether a loan should store the month it ends instead of a remaining term,
  which ages and has to be rewritten as time passes.

## Where this lives in the code

- `src/lib/loan-pair.ts` holds the pair: `openLoanPair`, `editLoanPair` and
  `toggleLoanPair` are the three things a form does to it, `calculatedSide`
  is the side the switch's label names, and `loanPairNote` is the line under
  the fields.
- `src/lib/components/loan-pair-link.svelte` is the ⇄ and
  `src/lib/components/loan-pair-note.svelte` the line.
- Recorded: `src/lib/components/liabilities-editor.svelte` and
  `src/lib/components/tangible-assets-editor.svelte` (financial data).
- Recorded or designed, by `isImportedPlanItem`:
  `src/routes/(app)/plan/[id]/liability-edit-dialog.svelte` and
  `src/routes/(app)/plan/[id]/asset-edit-dialog.svelte`, the latter through
  `src/lib/components/tangible-asset-fields.svelte`.
