# Discord messages: loan decisions (#532)

One message per block below. Attach the images named in each heading, in that order. `app-*` files are screenshots of Kalkul as it is today; `5-`, `6-` and `7-` are the drawn examples. Each block is under Discord's 2,000-character limit.

---

## Message 0 (intro, no image)

**Loans: 7 decisions, please 👍 or 👎 each one**

I made these while planning the loan work, and I need the team to agree before the PRs that depend on them merge. They're written up in https://github.com/snaha/kalkul/pull/532.

**Words I use below**
• **Financial data**: what you own and owe today, typed in from your bank statements.
• **Dashboard**: shows today's numbers. Between two updates of your financial data it estimates them by running your income, expenses and loan payments forward.
• **Plan**: a projection you create yourself to try a "what if". It copies your financial data once, when you create it, and then never changes it.
• **Default projection**: the projection Kalkul makes for you, straight from your financial data. You don't create it.

**How Kalkul sees a loan today**: five numbers. What you owe, the interest rate, the payment, how often you pay it (weekly, monthly or yearly), and how long is left. A loan is either on its own or attached to a house or car marked "financed".

The next two messages introduce the loans the examples use. After that, one message per decision. React ✅ if you agree, or reply in a thread if you'd pick something else.

---

## Message A · image `app-0-land-loan-financial-data.png`

**The example loans (1/2)**

🏠 **The mortgage**
• **Pays for**: a house.
• **In real life**: the bank lent 391,949 at 4.5 %. You pay 2,013.45 every month until Nov 2055. Every payment is part interest, part loan, and what you owe goes down a little each month. The rate is fixed only for the first few years (the "fixation", here until Oct 2028); after that the bank offers a new rate. Along the way you can usually pay extra, or agree a different monthly payment with the bank.
• **In Kalkul today**: works. It's a house marked "financed" with those five numbers. What's missing: a rate change in Oct 2028, an extra payment, a new monthly payment.

🌳 **The land loan**
• **Pays for**: a building plot.
• **In real life**: 182,000 at 1.75 %. You only pay the interest, 265.42 a month, so you never owe less. The whole 182,000 is due at once in Dec 2030. Most people don't have that in cash, so near the end they agree something with the bank: more time, or a new loan that pays this one off (a refinance). This loan was already extended once.
• **In Kalkul today**: can't be entered. Type the payment and Kalkul works out a term of 7,744 months; type the term and it works out 3,705.58 a month. In a plan, Dec 2030 takes the whole 182,000 out of cash.

📸 _Screenshot: the land loan in financial data today. The same five numbers as any loan, with nowhere to say "interest only" or "due in Dec 2030"._

---

## Message B (text only)

**The example loans (2/2)**

👪 **The family loan**
• **Pays for**: part of an apartment.
• **In real life**: 32,800 from your parents at 0 %, with no schedule. You pay it back in two lumps of 16,400 when you can.
• **In Kalkul today**: with no payment and no term, it's never paid back. A pay-off date pays the whole loan at once, so two lumps need two separate loans.

📅 **The yearly loan**
• **Pays for**: anything, e.g. a loan from a relative or a small business loan.
• **In real life**: 10,000 at 6 %, paid once a year: 2,373.96 a year for 5 years, on a date the contract sets.
• **In Kalkul today**: works. "Yearly" is one of the payment frequencies.

🚗 **The car loan**
• **Pays for**: a car, through a 0 % dealer offer.
• **In real life**: 120,000 at 0 %, paid 1,000 a month. If your account is empty on payment day, the payment bounces, the bank charges a fee, and you still owe it.
• **In Kalkul today**: works, as a car marked "financed" or a loan on its own.

---

## Message 1 · image `app-1-dashboard.png`

**1 · Car loan: on the dashboard, what if your cash can't pay it?**

**The loan**: 🚗 the car loan, 1,000 a month.

**The situation.** On 1 October you update your financial data: 1,500 in cash, no income, the car loan. You don't update again until 1 January. The dashboard doesn't know what happened since, so it guesses: 3 payments, 3,000. But you only had 1,500.

**In real life** two payments would have gone through, the third would bounce, and you'd still owe it.

**Options**

- **A. Pretend it was all paid.** Cash 0, and the loan goes down by the full 3,000.
- **B. Show the loan as partly unpaid.** Cash 0, the loan goes down by only 1,500, and the loan gets a warning: "needs an update".
- **C. Let cash go negative.** Cash −1,500, and the loan goes down by 3,000.

**Picked: A**, which is how it already works today. The original proposal recommended B, so this one goes against it.

**Why.** The dashboard is only guessing until you update your financial data. If you really ran out, your next update fixes it with the real numbers. B means every loan needs an "unpaid" state that only this guess could ever create. C shows money nobody can have.

This is only about the dashboard. A plan or the default projection that can't make a payment still stops and shows an error.

📸 _Screenshot: the dashboard today. "Last updated 1. 10. 2026, figures since then are projected": this guess is what the decision is about._

---

## Message 2 (text only)

**2 · What do we build first?**

**The loans**: 🏠 the mortgage first, then 🌳 the land loan and 👪 the family loan.

**The situation.** The mortgage already works in Kalkul except for things that happen on a date: the new rate when the fixation ends, an extra payment, a new monthly payment. The land loan and the family loan need more: different ways of paying back, and a choice of what happens at the end.

**Options**

- **A.** Add the mortgage's rate change to the current loan fixes (Part 1).
- **B.** Finish the current fixes. Then build all three "changes on a date" together, before anything else.

**Picked: B.** The order is:

1. The current fixes (Part 1)
2. Changes on a date: new rate, extra payment, new monthly payment. This finishes 🏠 the mortgage. The two lumps of 👪 the family loan become two extra payments, though "no payments until then" for it needs step 3.
3. New ways of paying back (interest only, nothing until the end) and what happens at the end of the term. This covers 🌳 the land loan and finishes 👪 the family loan.

**Why.** A rate change is built exactly the same way as an extra payment or a new monthly payment, so doing it on its own means doing that work twice. Doing step 2 straight after the fixes still completes mortgages, the most common loan, first.

---

## Message 3 · image `app-3-mortgage-financial-data.png`

**3 · Mortgage: where do we store the dates it changes?**

**The loan**: 🏠 the mortgage. The contract says the loan ends in **Nov 2055** and the fixed rate ends in **Oct 2028**.

**In real life** those two dates are facts, printed on your contract. The rate after Oct 2028 nobody knows until the bank offers it, so in Kalkul that's a guess.

**The problem.** Financial data holds no dates today, and a plan copies your financial data only once, when you create it.

**Options**

- **A. Everything in the plan.** You type "Oct 2028" again in every new plan.
- **B. Everything in financial data.** A guessed rate sits next to real facts, and every plan has to use the same guess.
- **C. Split it.** Dates from the contract go in financial data, typed once. Guesses and choices go in the plan, so each plan can try a different one.

**Picked: C.** For example:
• Financial data: ends **Nov 2055**, fixed rate ends **Oct 2028**
• Plan "Rates go up": from Oct 2028 the rate is 5.5 %
• Plan "Rates stay": from Oct 2028 the rate is 4.5 %
A new plan already contains a rate change in Oct 2028 at today's rate, ready to edit.

**Heads up:** this changes an existing rule, from "financial data has no dates" to "financial data has no _planned_ dates; dates from a contract are fine". These date fields don't exist yet. They come next.

📸 _Screenshot: the mortgage in financial data today. Rate, payment and term, but no end date and no fixation date._

---

## Message 4 · images `app-4-plan-stops.png`, `app-4-land-loan-plan.png`

**4 · Land loan: what happens when the 182,000 falls due?**

**The loan**: 🌳 the land loan. Interest only, 265.42 a month, all 182,000 due in Dec 2030.

**In real life** you either pay it, or agree with the bank before Dec 2030: more time on the same terms (extend), or a new loan that pays this one off (refinance). We'll let you pick one of those for the end of the term. Two of them need a decision.

**Extend: for how long?**

- **A. The same length again, once.** The 51 months repeat, so it's due in Mar 2035, and then you choose again.
- **B. Forever.** The loan never comes due.
- **C. Ask the user how long.**

**Refinance: what rate does Kalkul fill in?**

- **A.** Today's rate
- **B.** A typical market rate
- **C. Nothing. The user types the rate and the length.**

**Picked: Extend A, Refinance C.** For example: refinance at 5 % for 20 years, and from Jan 2031 you pay 1,201.11 a month until the land is paid off.

**Why.** Extending once is what actually happened to this loan. Forever would mean it never has to be paid back. Any rate Kalkul filled in would be a guess that looks like a fact.

**None of this exists in Kalkul today**, and it isn't designed yet (names and Figma screens to come). The closest you can get today is two loans: pay the old one off on a date, and start a new one the same month.

📸 _Screenshots: a plan made from this data stops with "Cash can't cover Land loan (interest only) in Mar 2031". In the plan, the land loan's only end-of-term choice is "Pay-off: Auto — at term", which pays everything from cash._

---

## Message 5 · images `5-yearly-1-january.png`, `app-5-yearly-loan-financial-data.png`

**5 · Yearly loan: in which month is the payment?**

**The loan**: 📅 the yearly loan. 10,000 at 6 %, 2,373.96 once a year for 5 years, borrowed in May 2027.

**In real life** the contract sets a payment date, often the anniversary of the loan.

**The problem.** The dashboard pays yearly loans every 1 January, because your financial data doesn't know when a loan started. A plan pays every 12 months, counting from the month the plan (or the loan) starts. So the dashboard and the default projection can put the same payment up to 11 months apart, and their numbers disagree.

**Options**

- **A. Always 1 January**: in the dashboard, in plans and in the default projection.
- **B. The anniversary**: May, for this loan.

**Picked: A.** The green dots in the picture:
• 2027: nothing to pay yet
• Jan 2028: first payment, including interest for May–Dec only (400). 8,026.04 left
• Jan 2029 → 6,133.64, Jan 2030 → 4,127.70, Jan 2031 → 2,001.40
• Jan 2032: last payment, nothing left

**Why.** One calendar everywhere, so the dashboard and the default projection always agree. B matches a real contract better, but it brings the disagreement back. At most this moves a payment a few months off its real date. The amounts stay right.

Built in https://github.com/snaha/kalkul/pull/533

📸 _Screenshot: the yearly loan in financial data. "Yearly" with no start date, which is why the dashboard can only assume 1 January._

---

## Message 6 · images `6-extra-repayment.png`, `app-6-mortgage-plan.png`

**6 · Mortgage: you pay 50,000 extra. What changes?**

**The loan**: 🏠 the mortgage. In Oct 2028, when the fixation ends, you pay 50,000 extra on top of the normal payment.

**In real life** the bank recalculates the loan, and usually asks which of the two you want: a lower monthly payment, or finishing earlier.

**Options**

- **A. Pay less each month, finish on the same date.** The payment drops from 2,013.45 to **1,746.81**, and you still finish in **Nov 2055**.
- **B. Pay the same each month, finish earlier.** You keep paying 2,013.45 and finish in **Oct 2049**, 6 years sooner.
- **C. Ask the user each time.**

**Picked: A**, as the default.

**Why.** When the rate changes we already keep the end date and recalculate the payment, so every change works the same way. The end date also comes from the contract (decision 3). For B, add a "new monthly payment" of 2,013.45 from the same month: the loan then finishes early (decision 7).

**The catch:** B costs less interest overall (180,258 instead of 241,138 after Oct 2028). If most people pay extra in order to finish sooner, C may be worth it. Opinions welcome.

Built in https://github.com/snaha/kalkul/pull/534

📸 _Screenshot: the mortgage inside a plan today. One rate, one payment, one term, and no way to add a change on a date. #534 adds that._

---

## Message 7 · images `7-new-installment.png`, `app-6-mortgage-plan.png`

**7 · Mortgage: you change the monthly payment. What about the end date?**

**The loan**: 🏠 the mortgage. From Oct 2028 you want to pay a different amount each month.

**In real life** you agree it with the bank, and the bank changes the end date (or the payment) so the two fit. Nothing is left over at the end.

**In a plan** you might just type a new payment to see what happens. The question is what Kalkul does when that payment doesn't fit the end date.

**Options**

- **A. Keep the end date and keep what you typed.**
  - Pay more (2,500): the loan is paid off in **May 2047**, before Nov 2055.
  - Pay less (1,800): **137,328** is still owed in Nov 2055, and you pay it all in that last month. If your cash can't cover that, the plan stops and shows an error.
- **B. Move the end date to fit.** 1,800 a month moves the end to **Apr 2063**, the way a bank would.
- **C. Change the payment to fit.** Kalkul replaces the number you typed.

**Picked: A.**

**Why.** Loans typed in from a bank statement already work this way since https://github.com/snaha/kalkul/pull/527: Kalkul keeps your numbers and doesn't quietly recalculate them. With A, a payment that doesn't fit shows up as a huge last payment or an error, and you can see it and fix it. B is closest to what a bank does, but it moves a contract date without telling you.

Built in https://github.com/snaha/kalkul/pull/534

📸 _Screenshot: the same plan dialog. Today a new payment can only replace the one for the whole loan._
