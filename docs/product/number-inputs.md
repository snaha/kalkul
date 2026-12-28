# Number inputs

Normative, present tense. How a field that takes a number reads what is typed
into it: every amount, rate, count and percentage in Kalkul.

## Vocabulary

| UI label           | Field / code                                          | Meaning                                                    |
| ------------------ | ----------------------------------------------------- | ---------------------------------------------------------- |
| (any number field) | `SuffixedInput`, `src/lib/components/`                | The one component every number field is built from         |
| Draft              | `draft` in `SuffixedInput`                            | The text in the field while it has focus                   |
| Sum                | `evaluateNumberInput` in `src/lib/parse-number-input` | A draft of numbers joined by `+ - * /`                     |
| Operand            | `parseNumberInput` in `src/lib/parse-number-input`    | One number of a sum, read with the profile's number format |

## Rules

- A number field takes a number or a sum. A sum is numbers joined by `+`, `-`,
  `*` and `/`; `*` and `/` bind tighter than `+` and `-`. There are no
  parentheses and no `%`.
- Each operand is read with the profile's number format, exactly as a number
  typed alone: the decimal separator of the format is a decimal, the other
  separator is grouping when three digits follow it, and spaces are grouping.
- A `-` at the start of the draft, or right after an operator, is a sign.
  `-500` is minus five hundred, not "subtract 500 from the current value".
- The field's value is the result of the sum, and follows the draft on every
  keystroke. Trailing operators are ignored, so a half-typed `100+` is 100.
- A malformed sum (`5++3`, `*5`) and a division by zero have no value: the
  field is empty to the form, the same as text that is not a number.
- On leaving the field the draft is replaced by the formatted result. The sum
  itself is not stored; focusing the field again shows the result.
- Focusing a field shows its current value as the draft, so appending `+500`
  adds to it. That is how an amount is adjusted in Quick update.
- Until something is typed, a focused field follows its value, and leaving it
  changes nothing. A balance carried forward to today by a save shows in the
  field at once.
- The arithmetic is decimal, not binary floating point. The result is not
  rounded: `100/3` is 33.333…, as a long decimal typed by hand would be.
- Characters other than digits, `.`, `,`, the four operators and spaces cannot
  be typed.

## Worked examples

In the English format (`.` decimal, `,` grouping) unless noted.

1. `100+50` is 150; `100-30` is 70; `12*3` is 36; `100/8` is 12.5.
2. Cash in three places, `1000 + 250 + 75`: 1,325.
3. `2+3*4` is 14; `10-6/2` is 7.
4. `5*-3` is -15; `-5+2` is -3; `5--3` is 8.
5. `0.1+0.2` is 0.3.
6. `1,234+5` is 1,239. In the Czech format `1,5+2` is 3.5 and `1 234,5+0,5` is
   1,235.
7. `100+` is 100 while the second number is still to be typed.
8. `5++3`, `*5` and `1/0` have no value.
9. A field holding 12,000 is focused and shows `12000`; typing `+500` after it
   makes it 12,500.

## Open questions

- The on-screen keyboard of a phone (`inputmode="decimal"`) has no `+`, `*` or
  `/`, so a sum can only be typed with a hardware keyboard. A text keyboard
  would allow it at the cost of a worse keyboard for a plain number.
- Tabbing into a field selects the whole draft, so typing `+500` replaces the
  value instead of adding to it. A leading operator could apply to the current
  value, but `-500` would then be ambiguous with a negative number.
- Whether a result is rounded, and to what, given that fields hold money,
  percentages and counts alike.

## In the code

- `src/lib/parse-number-input.ts`: `evaluateNumberInput`, `parseNumberInput`.
- `src/lib/components/suffixed-input.svelte`: the draft, the allowed
  characters, when the value is emitted.
- `src/lib/parse-number-input.test.ts`: the worked examples.
