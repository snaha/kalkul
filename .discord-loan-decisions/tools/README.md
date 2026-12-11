# Tools behind the images

- `gen.py` draws the example charts (`5-`, `6-`, `7-*.png`) as HTML + SVG and renders them with headless Chrome. `calc.py` holds the mortgage maths they use.
- `shots.mjs` takes the `app-*.png` screenshots from the dev server (`pnpm dev`, port 5173) via the Chrome DevTools Protocol:
  `node shots.mjs <outDir> data-a.json data-b.json`
- `data-a.json` (car loan only) and `data-b.json` (mortgage, land, family and yearly loans, with income) are the `kalkul-data` localStorage values the screenshots use. `kalkul-data.json` is the first version with all five loans.

Paths inside the scripts point at the scratchpad they were written in; adjust before rerunning.

The same content as a doc with images: https://claude.ai/artifact/2b5v7QNBAv6jRu8oGB8Hz8
