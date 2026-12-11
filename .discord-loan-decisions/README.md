# Loan decisions: Discord drafts

This folder holds the material for asking the team to agree on the 7 loan decisions recorded in [#532](https://github.com/snaha/kalkul/pull/532) (`docs: record the open loan decisions`). Several loan PRs depend on them, so they should be agreed before those PRs merge.

It lives on the work branch `docs/loan-decisions-discord`, which is not meant to be merged into `main`.

The same content, as one doc with the images in place: [Loans: 7 decisions](https://claude.ai/artifact/2b5v7QNBAv6jRu8oGB8Hz8).

## Status

- Drafts and images are done and checked: nothing cut off, every message under Discord's 2,000-character limit.
- Not posted to Discord yet.
- Next: post the messages, collect a ✅ or a reply per decision, then record the outcome in `docs/decisions.md` and `docs/product/loans.md` via #532.

## The decisions

| #   | Question                                                 | Example loan                     | Picked                                                                        | Built in                                         |
| --- | -------------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------ |
| 1   | On the dashboard, what if cash can't pay a loan payment? | Car loan                         | A: count it as paid, cash stops at 0 (goes against the original proposal's B) | Today's behaviour                                |
| 2   | What do we build first?                                  | Mortgage, land loan, family loan | B: finish Part 1, then all three "changes on a date" together                 | Planning only                                    |
| 3   | Where do the dates a loan changes on live?               | Mortgage                         | C: contract dates in financial data, guesses and choices in the plan          | Not yet                                          |
| 4   | What happens at the end of an interest-only term?        | Land loan                        | Extend: same length again, once. Refinance: the user types rate and length    | Not yet, not designed                            |
| 5   | In which month is a yearly payment?                      | Yearly loan                      | A: always 1 January, everywhere                                               | [#533](https://github.com/snaha/kalkul/pull/533) |
| 6   | What does an extra repayment change?                     | Mortgage                         | A: lower payment, same end date (by default)                                  | [#534](https://github.com/snaha/kalkul/pull/534) |
| 7   | A new monthly payment that doesn't fit the end date?     | Mortgage                         | A: keep the end date and the typed payment                                    | [#534](https://github.com/snaha/kalkul/pull/534) |

Decision 6 is the one most worth discussing: option B (same payment, finish in Oct 2049) costs 60,880 less interest.

## The example loans

All numbers in the messages and images come from these five loans, as of Oct 2026.

| Loan             | Balance | Rate   | Payment                       | Term                                          |
| ---------------- | ------- | ------ | ----------------------------- | --------------------------------------------- |
| Mortgage (house) | 391,949 | 4.5 %  | 2,013.45 / month              | 350 months, to Nov 2055; fixed until Oct 2028 |
| Land loan        | 182,000 | 1.75 % | 265.42 / month, interest only | Due Dec 2030 (51 months)                      |
| Family loan      | 32,800  | 0 %    | Two lumps of 16,400           | No schedule                                   |
| Yearly loan      | 10,000  | 6 %    | 2,373.96 / year               | 5 years, borrowed May 2027                    |
| Car loan         | 120,000 | 0 %    | 1,000 / month                 | 120 months                                    |

## Files

| File                                                                       | What it is                                                                                      |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `messages.md`                                                              | The Discord messages, one block each. Each heading names the images to attach, in order.        |
| `app-*.png`                                                                | Screenshots of Kalkul as it is today (dev server, 1440 × 900 at 2×).                            |
| `5-yearly-1-january.png`, `6-extra-repayment.png`, `7-new-installment.png` | Drawn examples for decisions 5–7.                                                               |
| `tools/`                                                                   | Scripts and data that produce the images and numbers. See [`tools/README.md`](tools/README.md). |

### Which image goes where

| Message              | Images                                                           |
| -------------------- | ---------------------------------------------------------------- |
| 0, intro             | none                                                             |
| A, example loans 1/2 | `app-0-land-loan-financial-data.png`                             |
| B, example loans 2/2 | none                                                             |
| 1                    | `app-1-dashboard.png`                                            |
| 2                    | none                                                             |
| 3                    | `app-3-mortgage-financial-data.png`                              |
| 4                    | `app-4-plan-stops.png`, `app-4-land-loan-plan.png`               |
| 5                    | `5-yearly-1-january.png`, `app-5-yearly-loan-financial-data.png` |
| 6                    | `6-extra-repayment.png`, `app-6-mortgage-plan.png`               |
| 7                    | `7-new-installment.png`, `app-6-mortgage-plan.png`               |

## Posting

1. Post message 0, then A and B, then 1–7, each as its own Discord message.
2. Copy each block's text from under its heading (not the heading itself) and attach its images.
3. Ask for a ✅ per decision, or a reply in a thread with a different pick.

## Regenerating the images

From the repo root:

```sh
python3 .discord-loan-decisions/tools/gen.py      # drawn examples 5–7
pnpm dev                                          # in another terminal, for the screenshots
node .discord-loan-decisions/tools/shots.mjs      # app-*.png
python3 .discord-loan-decisions/tools/calc.py     # prints the mortgage figures used in 6 and 7
```

Rerun `shots.mjs` after a UI change so the screenshots keep showing the app as it is. Details are in [`tools/README.md`](tools/README.md).

## Terms used in the messages

- **Financial data**: what you own and owe today, typed in from bank statements.
- **Dashboard**: today's numbers, estimated forward between two updates of the financial data.
- **Plan**: a projection the user creates; it copies the financial data once, when created.
- **Default projection**: the projection Kalkul makes from the financial data; the user doesn't create it.

## Facts checked while writing

- Refinancing is not built: there is no field or option for it. The workaround is two loans, paying off the old one on a date and starting a new one the same month. Message 4 says so.
- An interest-only loan can't be entered: the payment and term fields are tied, so typing one recalculates the other (7,744 months, or 3,705.58 a month for the land loan).
- A plan made from `tools/data-b.json` stops with "Cash can't cover Land loan (interest only) in Mar 2031", as shown in `app-4-plan-stops.png`. The plan starts in Dec 2026 (today), so the 51 remaining months run to Mar 2031 rather than the Dec 2030 the messages use.
