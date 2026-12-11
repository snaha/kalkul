# Tools behind the images

Run from anywhere in the repo; by default both scripts write into `.discord-loan-decisions/`. Pass another folder as the first argument to write elsewhere. Both need Google Chrome; set `CHROME` if it isn't at the macOS default path.

- `python3 .discord-loan-decisions/tools/gen.py [outDir]` draws the example charts `5-`, `6-` and `7-*.png`.
- `node .discord-loan-decisions/tools/shots.mjs [outDir] [dataA.json] [dataB.json]` takes the `app-*.png` screenshots. Start the dev server first (`pnpm dev`, port 5173).

`calc.py` holds the mortgage maths behind the numbers in the messages. `data-a.json` (car loan only) and `data-b.json` (mortgage, land, family and yearly loans, with income) are the `kalkul-data` localStorage values the screenshots use. `kalkul-data.json` is the first version with all five loans.

The same content as a doc with images: https://claude.ai/artifact/2b5v7QNBAv6jRu8oGB8Hz8
