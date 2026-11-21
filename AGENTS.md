# AGENTS.md

Muffle Tabs: a Firefox (153+) Manifest V3 add-on. TypeScript in `src/`, bundled by esbuild into `dist/`
together with `static/` (manifest, HTML, CSS, `_locales/`, icons). Setup and scripts: docs/DEVELOPING.md.

## Commands

- `npm test`: unit tests (node:test, runs `.ts` directly) with a coverage report; `npm run test:no-coverage` skips it
- `npm run lint`: Biome, type-check (src and test), build, `web-ext lint`. Same as CI.
- `npm run format`: Biome format and safe fixes

Done means `npm run format`, `npm test` and `npm run lint` all pass.

## Layout

- `src/background/` background entry and wiring, `src/options/` and `src/popup/` pages,
  `src/lib/` logic, `src/ui/` DOM and i18n helpers. `test/` mirrors `src/`.
- Fakes: `test/fakes.ts`; the options page in happy-dom: `test/options-page.ts`.

## Code rules

- Logic takes a `FooDeps` interface with just the browser API slice it needs. Only entry points and
  `deps.ts` call `browser.*` at runtime (its types are fine anywhere). Tests pass fakes, never a real `browser`.
- No `enum` or `namespace` (`erasableSyntaxOnly`). Named values are `const X = {…} as const` plus
  `type X = ValueOf<typeof X>`. No bare string literals for ids, message names, storage keys or commands.
- Imports use `.ts` extensions.
- Standalone `type` and `interface` declarations go at the top of the file, right after the imports and
  before any runtime code. A `const` and its same-named companion type stay together.
- Handle async errors with `.catch(logError(LogContext.Something))`; add a `LogContext` entry if needed.
- User-visible text lives in `static/_locales/en/messages.json`: code uses `MessageId`, HTML uses
  `data-i18n*`. Element ids and classes go in `elements.ts`. `test/static-ids.test.ts` checks they exist.
- No `innerHTML`; the CSP allows only `'self'`. Keep working without the optional `tabs` permission.
- The version lives only in `package.json`; never add it to `static/manifest.json`.
- Short JSDoc on exports saying what and why, in plain English.

## When behaviour or UI changes

- Add or adjust tests in the mirrored `test/` file.
- User-visible feature: update README Features and the Description in `docs/amo-listing.md`
  (shown on the add-on's AMO Details tab).
- Options page or popup look: `npm run screenshots`.

## Dependencies

Ask before adding an npm dependency or changing `allowScripts` (`.npmrc` has `strict-allow-scripts`).
GitHub Actions stay pinned to commit SHAs.

## Commits

Only commit when asked. Subject: `type: Capitalised imperative subject` (feat, fix, refactor, docs, chore)
saying what was done, not why. The body can explain why, with `-` bullets for details. Keep the body
compact, with no lengthy explanation unless asked. A simple change needs only the subject.
No `Co-Authored-By` or other agent attribution lines in commits or pull requests.
