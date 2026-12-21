# AGENTS.md

This file provides guidance to LLM AI agents like Claude Code, Gemini and OpenAI Codex when working with code in this repository.

## Quick Reference

See `README.md` for development commands, project structure, and conventions.

## Project status

**Pre-production.** Kalkul has no production users whose data we are committed to keeping: every
profile and plan lives only in that browser's localStorage. So backwards compatibility and migration
are not required — a Zod schema, the stored-data shape, a localStorage key, or the MCP tool surface
may change in place, and the old path is deleted rather than kept beside the new one. Transitional
`repair*` helpers (e.g. in `src/lib/schemas.ts`) exist only to smooth an in-progress change and can
be removed once it lands. This holds on kalkul.app too, since the data never leaves the user's
browser. That changes once Kalkul has users to keep — concretely, when kalkul.app is announced
publicly — and this note with it.

## Product design docs

`docs/product/` holds the normative description of how Kalkul behaves, one file per concept (`projections.md`, `loans.md`, ...). The code is expected to match these docs, not the other way round, and a Figma frame is read together with the doc for its concept: the frame shows the surface, the doc says what each field means, what each edit does and what the engine does with it.

- Each doc is present tense and normative. It has a vocabulary table (UI label, field, meaning), the rules, worked examples with concrete numbers, a list of open questions the team has not decided, and pointers to where the rule lives in the code.
- Before implementing or changing a feature, read the doc for its concept, and the open questions in it. If the task needs a decision that is not in the doc, say so and ask rather than picking a default.
- A PR that changes product behaviour, or makes a decision the doc leaves open, updates the doc in the same PR. The worked examples are the first place to add the new case, and they are meant to become unit tests.
- A behaviour found in the code that no doc states is a candidate for the doc's open questions, not a rule to preserve.
- `docs/decisions.md` is the decision log: why a rule is what it is, newest first, append only. A PR that makes or changes a product decision adds an entry there as well; a rule in `docs/product/` says what, the log says why and since when.
- Product rules are moving out of this file into `docs/product/`, one concept at a time; `projections.md` is the first. A rule still stated here holds until its doc lands.

## AI-Specific Guidelines

### Understanding the Codebase

**Kalkul** is a financial portfolio management application built as a local-first static SPA using localStorage for data persistence. Key areas to understand:

1. **Financial Calculations** (`src/lib/plan-projection.ts`, `src/lib/financial-totals.ts`, `src/lib/@snaha/kalkul-maths/`)
   - The plan projection engine is `src/lib/plan-projection.ts`; profile-level totals live in `src/lib/financial-totals.ts`; shared low-level helpers (Decimal constants, date formatting) live in `src/lib/@snaha/kalkul-maths/`
   - **Cash always exists.** Every plan has a cash balance and every flow (income, borrowed principal, transfers, expenses, installments) runs through it, with the insufficient-funds check always applied. It opens at the plan's own `cash_amount`, copied from the profile when the plan is created (0 when the profile has none). A plan cannot exclude cash; never add a switch that gates a flow on it.
   - Always use Decimal.js for monetary calculations
   - Never use native JavaScript numbers for financial data
   - Test extensively when modifying calculation logic

2. **State Management** (`src/lib/stores/`)
   - Uses Svelte 5 runes (`.svelte.ts` files)
   - State is reactive and type-safe
   - Follow existing patterns when adding new stores

3. **Internationalization (i18n)**
   - Uses `svelte-i18n` library for translations
   - Translation files in `src/lib/locales/` (currently `cs.json` and `en.json`)
   - Nested structure for organized translations (e.g., `page.account.settings`)
   - Import with `import { _ } from 'svelte-i18n'` and use as `$_('key.path')`
   - Initialize in `src/lib/locales/index.ts` with English (`en`) as the default and fallback locale; Czech (`cs`) is also supported. `DEFAULT_FORMATTING_LOCALE` in `src/lib/utils.ts` mirrors this default.
   - Browser language is auto-detected (via `navigator.languages` in `resolveLocale()` in `src/lib/locales/index.ts`), falling back to English when no supported language matches
   - Do not use trailing commas in the translation JSON files. Running `pnpm format` fixes the formatting of all files, including the JSON translation files.
   - Running `pnpm check-locales` returns a list of missing localizations and a list of non-used labels from the JSON translation files.
   - **IMPORTANT**: When updating localization text, ALWAYS update ALL language files (currently `cs.json` and `en.json`)
   - Never update only one language file - this creates inconsistencies between languages
   - Always maintain the same structure and parameter names across all languages

   Example usage:

   ```svelte
   <script>
     import { _, locale } from 'svelte-i18n'
   </script>

   <h1>{$_('page.account.settings')}</h1>
   <p>{$_('page.account.firstPaymentOn', { values: { date: '2024-01-01' } })}</p>
   ```

   **Accessing current locale**: Use `$locale` directly instead of `get(locale)`
   - Example: `new Date().toLocaleDateString($locale ?? undefined)` instead of `new Date().toLocaleDateString(get(locale) || 'cs')`
   - This avoids unnecessary imports of `get` from `svelte/store` and is more reactive

4. **Number & Currency Formatting**
   - All number and currency formatting goes through `appStore` methods: `formatNumber`, `formatCurrency`, `formatCompactCurrency`
   - These methods resolve the formatting locale from the user's profile `location` (country code), falling back to the browser locale
   - Country-to-locale mapping is in `COUNTRY_LOCALE_MAP` in `src/lib/utils.ts` (e.g. `CZ` → `cs-CZ`, `SK` → `sk-SK`)
   - The browser locale is synced to `appStore.browserLocale` via an `$effect` in the root layout (`+layout.svelte`)
   - **Never pass locale strings through component props** — instead pass formatter functions from `appStore`
   - For components that format numbers (e.g. `SuffixedInput`), pass `formatNumber={appStore.formatNumber}`
   - For components that display formatted currency (e.g. `CashFlowItemCard`), pass `formatCurrency={appStore.formatCurrency}`
   - Month names and other UI labels still use `$locale` from `svelte-i18n` (these are translations, not number formatting)
   - The low-level `formatCurrency` and `formatCompactCurrency` functions in `src/lib/utils.ts` accept an explicit locale parameter — these are used internally by the store and should not be called directly from components

### Important Patterns

1. **Type Safety**
   - TypeScript strict mode is enabled
   - Always run `pnpm check` before committing
   - **CRITICAL: Never use `null` in your code** - always use `undefined` instead for optional/missing values
   - **Exceptions where `null` is allowed:**
     - When `null` comes from external libraries or APIs (e.g., DOM methods that return `null`)
   - When checking for missing values, use `!value` or `value === undefined`, not `value === null`
   - **ENFORCEMENT**: Before any file edit, scan your changes for the literal `null` and replace with `undefined`
   - Return types should be `T | undefined`, never `T | null`
   - Function parameters should default to `undefined`, never `null`
   - **Never use `any` type** - always use proper TypeScript types for type safety
   - Use generic types, union types, or `unknown` instead of `any` when needed
   - If you must accept any type, use `unknown` and type guards for safety

2. **Data Validation (Zod)**
   - Zod schemas in `src/lib/schemas.ts` are the **single source of truth** for valid data shapes
   - `updateProfile()` validates all data with `profileSchema.parse()` before persisting — every caller gets validation for free
   - Import/restore and localStorage reads also validate via `storedDataSchema.parse()`
   - **When adding new fields:** update the Zod schema first, then the form — the schema defines what's valid
   - **Conditional requirements:** use `.superRefine()` for fields that are required only under certain conditions (e.g. `start_year` required when `start === 'at_specific_date'`, financing fields required when `status === 'financed'`)
   - **Forms handle UX validation** (e.g. `canContinue` checks) to guide the user, but **runtime correctness is enforced by Zod** at the store boundary
   - Never bypass `updateProfile()` to write profile data — it's the validation gate
   - TypeScript types are derived from schemas (`z.infer<typeof schema>`) — never define types separately from schemas

3. **Financial data is never written from a projection**
   - The full rule, its vocabulary and worked examples are in `docs/product/projections.md`. Read it before touching anything under `src/routes/(app)/plan/`, `src/lib/plan-*.ts`, `src/lib/plan-projection.ts` or the MCP tools. In one line: a projection (`Portfolio`) is a copy of financial data taken at creation; it never writes the profile, never follows it afterwards, and its `base` is never written after creation (an ESLint rule rejects profile writes under the plan routes).

### Naming Conventions

- **File naming**: Use kebab-case for all file names (e.g., `user-profile.ts`, `email-template.svelte`)
- **Directory naming**: Use kebab-case for directory names (e.g., `email-templates/`, `user-settings/`)
- **Component naming**: Svelte components should use PascalCase for the component name but kebab-case for the file name (e.g., `UserProfile.svelte` → `user-profile.svelte`)

### Import Conventions

- **Never use dynamic imports**: Always use static imports at the top of the file
  - ✅ `import { something } from '$lib/utils'` at the top of the file
  - ❌ `const module = await import('$lib/utils')` inside a function
  - **Sanctioned exception**: `src/lib/locales/index.ts` registers locales with lazy `import()` loaders in svelte-i18n `register()` calls (e.g. `register('en', () => import('$lib/locales/en.json'))`). svelte-i18n requires async loaders so translation dictionaries can be code-split and loaded on demand — this is the only place dynamic `import()` is allowed.
- **Omit file extensions**: Omit `.js` extensions in import statements
  - ✅ `import { Server } from '@modelcontextprotocol/sdk/server/index'`
  - ❌ `import { Server } from '@modelcontextprotocol/sdk/server/index.js'`

### Plugins

Optional features are plugins: one self-contained folder per plugin under `src/lib/plugins/<id>/`
(code, components, `*.test.ts`, and `locales/{en,cs}.json` with keys under `plugins.<id>`). See the
contract in `src/lib/plugins/types.ts` and the README's Plugins section.

- Keep everything the plugin needs in its folder. It talks to the app only through the `PluginHost`
  it is given; ESLint forbids other `$lib` imports except the UI kit, `$lib/utils` and `$lib/routes`.
- The app side is only `src/lib/plugins/{types,registry,host,plugins.svelte}.ts` plus the fixed
  render points (root layout, navbar, settings, landing, drop zone). Don't add plugin-specific code
  to the app; extend the contract instead.

### External Links

All external (outbound) URLs live in `src/lib/external-links.ts`. Never hard-code external URLs in components — import and use the constants instead. This keeps links in one place so they can be updated consistently and mocked in tests.

- ✅ `import externalLinks from '$lib/external-links'` then `<Button href={externalLinks.GITHUB} target="_blank" rel="noopener noreferrer">`
- ❌ `<a href="https://github.com/snaha/kalkul">` inline in a component

When linking from a bare `<a>` tag (not the `Button` component), the `svelte/no-navigation-without-resolve` ESLint rule will flag the `href` attribute — suppress it on the href line with an inline `eslint-disable-line svelte/no-navigation-without-resolve` comment. The `Button` component is not flagged.

2. **Testing Financial Logic**
   - Financial calculations must have unit tests
   - Use test files alongside source (`*.test.ts`)
   - Test edge cases with various decimal precisions

3. **Component Architecture**
   - Components in `src/lib/components/` are reusable
   - Route-specific components stay in route folders
   - Use composition over inheritance

4. **UI Components (shadcn-svelte)**
   - Uses **shadcn-svelte** for UI components (built on bits-ui + Tailwind CSS v4)
   - UI components are located in `src/lib/components/ui/`
   - Add new components via CLI: `pnpm dlx shadcn-svelte@next add <component>`
   - Configuration in `components.json` at project root
   - Always prefer shadcn-svelte components over custom HTML elements for consistency
   - Use Tailwind CSS utility classes for styling and layout
   - Use `cn()` utility from `$lib/utils` for conditional class merging
   - **Dropdowns / selects**: for the common single-choice, items-array case use the shared `SelectField` wrapper (`src/lib/components/select-field.svelte`). It is a thin wrapper over the stock shadcn `Select` (`$lib/components/ui/select`): the full list is always shown and typing jumps to the matching item like a native `<select>` (not type-to-filter). Never use a native `<select>`, a raw `bits-ui` `Select`/`Combobox`, or roll a custom menu. For richer layouts (groups, custom item markup) compose the stock `Select.*` parts directly.
     - Pass options as `items: SelectFieldItem[]` (`{ value, label, disabled? }`) and `bind:value`. Use `disabled` on individual items for mutually-exclusive pickers (e.g. transfer From/To). Use `onValueChange` for side effects (e.g. country → currency).
     - Never pass locale strings in; formatting/labels are the caller's responsibility (build `items` with already-formatted labels).

5. **Design Fidelity**
   - When there is a Figma specification, the code has to look exactly like that — same field order, same row groupings, same labels, and same conditional visibility rules.
   - Don't reorder rows, merge/split rows, or add/remove fields unless the spec says so.
   - If implementation requires a deviation (e.g. a needed control isn't drawn in the spec), surface the deviation before shipping rather than papering over it.
   - **A PR whose UI differs from its Figma frame documents every difference:**
     - The PR description has a "Differences from Figma" section. Each difference gets a screenshot of the implementation, a link to the Figma frame it departs from, and a short explanation of what differs and why.
     - The same screenshots and explanation go in a comment on the issue that defines the feature or bug, linking back to the PR, so the deviation is visible where the feature was specified.
     - The PR gets the `design` label (`gh pr edit <n> --add-label design`).
     - Screenshots live on the orphan `screenshots` branch, which is never merged or deployed, under a folder named after the PR number. Embed them by their raw URL, `https://raw.githubusercontent.com/snaha/kalkul/screenshots/<pr>/<name>.png`. GitHub's API cannot attach images to a PR or issue directly. To add some:

       ```sh
       git fetch origin screenshots   # skip on the very first use, when the branch does not exist yet
       git worktree add <dir> screenshots   # first use: git worktree add --orphan -b screenshots <dir>
       mkdir -p <dir>/<pr> && cp *.png <dir>/<pr>/
       git -C <dir> add <pr> && git -C <dir> commit -m "chore: screenshots for #<pr>"
       git -C <dir> push origin screenshots && git worktree remove <dir>
       ```

6. **Assets (images, SVGs)**
   - Component-used assets live in `src/lib/assets/` and are imported as Vite modules
   - This gives content-hashed filenames, build-time missing-file errors, and knip can detect unused assets
   - ✅ `import logo from '$lib/assets/logo.svg'` then `<img src={logo} />`
   - ❌ Placing component-used images in `static/` and referencing via `{base}/path`
   - The `static/` folder is reserved for files that need fixed URLs: favicons, PWA icons, `manifest.json`, fonts

### Commits & Pull Requests

- Use [conventional commits](https://www.conventionalcommits.org/) (e.g. `fix:`, `feat:`, `chore:`).
- Keep PR titles and descriptions concise.
- Omit automated-testing details from PR descriptions — TDD process, test counts, or "checks pass" statements. CI runs the full suite on every PR, so these add nothing. Manual or visual checks CI cannot do (e.g. "verified in the browser against the Figma frames") are worth a sentence.
- Omit the issue number from branch names and titles
- When a PR resolves an issue, reference it with a closing keyword (e.g. `Closes #53`) so GitHub closes the issue automatically on merge.
- The repo deletes the head branch automatically when a PR is merged, so don't pass `--delete-branch` or delete branches by hand. Deleting a branch that another open PR is stacked on auto-closes that PR, so let the merge do it.

**Review workflow.** A PR is reviewed when its author asks for a review, not before:

- A draft PR is not reviewed, unless its author asks for a review of the draft.
- Marking a PR ready for review does not ask for one either. Leaving draft can rerun checks that then fail, and the branch may still have conflicts, which the author may want to fix first.
- The author asks by requesting a review from the reviewer on GitHub (`gh pr edit <n> --add-reviewer <login>`). From then on the PR is up for review.
- The reviewer answers with one of two verdicts: **approve** or **request changes**. A review that only comments leaves the author without a verdict.
- An approval may carry comments. Each is a suggestion the author is free to skip, unless the reviewer marks it as a condition of the approval; a condition has to be fixed before merging, and the author confirms the fix in a comment on the PR. The reviewer does not look again: the approval already stands. Only simple changes can be conditions. Anything larger is a request for changes.
- After fixing requested changes, the author re-requests the review, which tells the reviewer the PR is ready for the next round. Pushing the fixes alone does not.
- The author merges the PR, once it is approved and they have fixed and confirmed every condition, without waiting for the reviewer. In an emergency an admin of the GitHub organization may override this and merge.

### Common Tasks

1. **Adding a New Feature**
   - Check existing patterns in similar features
   - Add tests for business logic
   - **Stub unimplemented actions**: When building UI that includes buttons or links whose functionality doesn't exist yet, wire them to `notImplemented()` from `$lib/utils`. This shows an alert so users know the feature isn't ready, rather than having silent dead buttons.
     - ✅ `<Button onclick={notImplemented}>Add plan</Button>`
     - ❌ `<Button>Add plan</Button>` (silent, no feedback)
   - Use conventional commits

2. **Modifying Financial Calculations**
   - Review existing tests in `plan-projection.test.ts` and `financial-totals.test.ts`
   - Always use Decimal.js
   - Consider precision and rounding implications
   - Add comprehensive test coverage

3. **Working with State**
   - Use existing stores when possible
   - Follow Svelte 5 runes patterns
   - Keep stores focused and single-purpose

### Deployment Context

- The app is deployed as a static SPA everywhere (production and PR previews)
- Production is hosted on GitHub Pages at `kalkul.app` (served from the `gh-pages` branch)
- Data is stored locally in the browser via localStorage
- Environment variables control routing and base URL
- See README.md for deployment details

### Testing Strategy

**The only test tier that exists today is unit tests** (`pnpm test`, or `pnpm test:unit` for
watch mode — Vitest):

- Financial calculations and business logic
- Utilities and helper functions
- Store/state management and Zod schemas
- Files: `*.test.ts` alongside the source

Do NOT write Playwright component tests (`*.ct.spec.ts`) or browser e2e specs — those tiers were
removed with the pre-shadcn UI and nothing can run them. Restoring workflow-level coverage is
tracked in issue #100. Logic that would need a browser to test should be extracted into plain
modules and unit-tested there.

**Testing Best Practices:**

- Use hardcoded expected values: `expect(format(1234.56)).toBe('1,234.56')`
- Avoid regex patterns in assertions: ❌ `toMatch(/^10[0-9,]+$/)`

**TDD for non-UI logic:**

Non-UI logic is anything a Vitest unit test can exercise without rendering a component — financial calculations (`plan-projection.ts`, `financial-totals.ts`, `src/lib/@snaha/kalkul-maths/`), stores (`src/lib/stores/`), Zod schemas (`schemas.ts`), and utilities.

- **Bug fixes**: always work TDD-style — write a failing unit test that reproduces the bug first, run it (`pnpm test:unit run <file>`) and confirm it fails for the expected reason (wrong value or behavior, not a setup error), then fix, then confirm the new test passes and the rest of the unit suite stays green
- **New behavior**: write unit tests for the expected behavior first where practical, then implement until they pass; either way, never land non-UI logic changes without unit tests in the same PR
- **Exempt**: pure refactors (no behavior change), docs, formatting, and type-only changes — existing tests must still pass
- If a bug in non-UI logic can't be reproduced in a unit test, restructure the code so the logic becomes unit-testable (e.g. extract it from the component). There is no component or e2e tier to fall back on — see issue #100

### Key Reminders

- Financial precision is critical - always use Decimal.js
- Follow conventional commits strictly
- Test financial calculations thoroughly (unit tests)
- Fix bugs in non-UI logic TDD-style — failing unit test first, then the fix (see Testing Strategy)
- Check TypeScript types before committing
- Reference README.md for commands and setup
- Run `pnpm test:unit run` (non-watch mode) to validate changes without blocking the terminal

### Testing Commands

**Unit Tests**: Use `pnpm test:unit run [test-file]` to run unit tests once (without watch mode)

- Example: `pnpm test:unit run plan-projection.test.ts`
- `pnpm test:unit` without "run" starts watch mode and runs indefinitely

### Package Management

**Installing Packages**: Always use `pnpm add -D [package]` for development dependencies

- Example: `pnpm add -D html-to-text`
- Use `pnpm add [package]` only for runtime dependencies that users need
- Most packages for development, testing, and build tools should be dev dependencies

**Dependency versions are exact**: `package.json` names a version (`4.3.6`), never a range (`^4.3.6`, `~4.3.6`). `pnpm-workspace.yaml` sets `savePrefix: ''`, so `pnpm add` already writes it that way. A range lets a fresh resolve pick up a release nobody here chose, which is how a compromised release reaches a project; an exact version moves only in a PR that names it. `pnpm check-versions` enforces it, for `package.json` and for `overrides`.

**Dependency audit**: a pull request fails `audit-diff` (`.github/workflows/audit-pr.yaml`) on an advisory it introduces, or on an entry of `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` it leaves with nothing reporting it, never on one its base has too. `node scripts/audit/check-audit-diff.ts origin/main` runs it locally. Update the package or add an exact `overrides` entry; list an advisory as ignored only when no fix exists in the major in use, with the reason it does not reach what ships. What upstream publishes against `main` lands in one tracking issue, "Dependency audit: advisories to review", which `audit-drift.yaml` opens, updates and closes daily. It does not stop the production deploy; the full audit (`audit.yaml`) runs only on the release PR. The scripts in `scripts/audit/` run on plain Node with no install, so they import each other with the `.ts` extension.

### Pre-commit Requirements

**IMPORTANT**: Before committing any changes, you MUST run and pass:

1. `pnpm format` - Formats code with Prettier
2. `pnpm lint` - Checks code style and quality with ESLint and Prettier
3. `pnpm check` - Runs Svelte Kit sync and TypeScript type checking
4. `pnpm knip` - Finds unused files, dependencies, and exports. Runs in two passes: default mode, then `--production` mode, which only follows production entries (routes) so code kept alive solely by its own tests is still reported
5. `pnpm check-locales` - Checks for missing, unused or duplicate translations
6. `pnpm check-versions` - Fails on a dependency or override that names a range instead of an exact version

**Quick check**: Use `pnpm check:all` to run all the above checks at once locally. CI (`.github/workflows/check.yaml`) does not call `check:all`; it runs the equivalent checks as individual steps (`pnpm check`, `pnpm lint`, `pnpm check-locales`, `pnpm knip`, `pnpm check-versions`) and additionally runs `pnpm test:unit`.

All commands must pass successfully before committing. This ensures code quality and prevents CI/CD failures.

**Testing check-locales patterns**: Use `pnpm check-locales --test` to validate the hardcoded text detection patterns against test cases in `scripts/test-locales-examples.svelte`. This helps ensure the regex patterns correctly identify user-facing text that should be localized while properly excluding code snippets and technical content.

**IMPORTANT**: When running `pnpm check-locales`, you MUST fix ALL issues it finds:

- Add missing localization keys for any hardcoded user-facing text
- Remove unused localization keys from JSON files
- Update components to use the localization keys instead of hardcoded strings
- Do not leave any hardcoded text or unused keys remaining
