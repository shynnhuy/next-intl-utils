# Edge/production split-message loader — Design

Date: 2026-07-09
Status: Approved for implementation planning

## Problem

`next-intl-utils` supports split dictionaries under
`src/i18n/dictionaries/<locale>/<namespace>/index.json` (and flat
`<namespace>.json`), and generates merged `en.json` / `vi.json` files for
dev ergonomics and type generation.

`loadI18nTranslations()` reads split dictionaries via Node `fs`, which is
unavailable (or unreliable) on edge/serverless runtimes. In practice, apps
deployed to Cloudflare Workers via OpenNext work around this by importing
the merged locale JSON directly in `request.ts`
(`await import(\`./dictionaries/${locale}.json\`)`). Because that import
uses a runtime-templated path, bundlers turn it into a context module that
pulls in every locale file, and because `next-intl-utils` itself still
reaches for `fs` with dynamic paths, Next's build-time file tracing
conservatively bundles the entire dictionaries tree (both the merged JSON
and the split source JSON) into the Worker. This wastes compressed Worker
size and can trip the Cloudflare Free plan's 3 MiB limit.

## Goal

Add a production-safe, bundler-friendly split-message loader that:

- Uses no Node `fs` at runtime.
- Uses literal, statically analyzable `import()` calls per namespace file
  (not runtime-templated paths), so bundlers include exactly the files
  referenced and code-split them individually.
- Preserves existing nested-namespace behavior and multi-locale support.
- Works in Next.js App Router `getRequestConfig`.
- Never requires importing the generated merged `en.json` / `vi.json` in
  production.
- Is fully additive — no changes to existing public API signatures or
  behavior.

## Non-goals

- A true bundler "virtual module" that lets `next-intl-utils/edge` itself
  resolve to project-specific generated content. Rejected as unnecessarily
  complex and fragile across webpack/turbopack/esbuild — see "Codegen
  target" decision below.
- A full example Next.js + OpenNext + Cloudflare app in this repo. A
  lightweight fixture + bundler assertion test gives equivalent confidence
  at far lower maintenance cost — see Testing.

## Architecture

### 1. New entrypoint: `next-intl-utils/edge`

New source file `src/edge/index.ts`, built by rollup into
`edge/index.{mjs,cjs,d.ts}` and exposed as `"./edge"` in `package.json`
`exports`, matching the existing `load`/`write`/`merge`/`plugin` pattern.

Single export:

```ts
type NamespaceLoader = () => Promise<{ default: unknown } | unknown>;
type LocaleLoaders = Record<string, NamespaceLoader>; // namespace path -> loader
type SplitLoadersMap = Record<string, LocaleLoaders>; // locale -> namespace loaders

export function createSplitMessagesLoader(
  loaders: SplitLoadersMap
): (locale: string) => Promise<AbstractIntlMessages>;
```

`namespacePath` keys are `/`-joined, e.g. `"business/job/detail"`. The
returned `loadSplitMessages(locale)`:

1. Looks up `loaders[locale]`. If absent, throws
   `Error` with a message naming the requested locale and the locales that
   *are* available (predictable failure, no silent fallback).
2. Resolves all namespace loaders for that locale in parallel via
   `Promise.all`.
3. Assigns each resolved namespace's data into a nested object using the
   same key-splitting logic as the existing merge/load path (`business/job/detail`
   → `messages.business.job.detail`), via the shared helper below.

This file — and everything it locally imports — must never reference `fs`,
`path`, or any other Node builtin. This is enforced by a test (see
Testing).

### 2. Shared refactor (single source of truth)

Two extractions out of existing code, both pure and Node-builtin-free
(except where noted), so the edge entrypoint can reuse them without
pulling in `fs`:

- **`src/shared/nested-object.ts`** — `createNestedObject`, extracted from
  `src/load/index.ts` unchanged. Reused by `loadMessages` and by
  `createSplitMessagesLoader`.
- **`src/shared/scan-dictionaries.ts`** — extracts the directory-walk +
  namespace-key computation currently inlined in `loadMessages`
  (`isAJSONFilePath`, locale/namespace path-segment logic supporting both
  `ns/index.json` and flat `ns.json`) into:

  ```ts
  function scanDictionaries(
    dictionariesPath: string
  ): { locale: string; namespace: string; absolutePath: string }[];
  ```

  This function uses `fs`/`path` (it has to, to walk the real directory
  tree) and is only ever called from Node-side code: `loadMessages` (which
  reads file contents) and `generateSplitLoader` (which only needs paths,
  at plugin/codegen time, not at edge runtime). It is never imported by
  `src/edge/index.ts`.

`loadI18nTranslations`, `loadMessages`, and `mergeMessages` keep their
existing signatures and output — this refactor only changes where the
logic lives, not what it does.

### 3. Codegen: `generateSplitLoader`

New internal module `src/generate/index.ts`:

```ts
function generateSplitLoader(dictionariesPath: string, outputPath: string): void;
```

Uses `scanDictionaries` to enumerate `{locale, namespace, absolutePath}`
entries, then emits a deterministic TypeScript source file:

```ts
// AUTO-GENERATED by next-intl-utils — do not edit manually.
import { createSplitMessagesLoader } from "next-intl-utils/edge";

export const loadSplitMessages = createSplitMessagesLoader({
  en: {
    "common": () => import("../dictionaries/en/common/index.json"),
    "business/job/detail": () => import("../dictionaries/en/business/job/detail/index.json"),
  },
  vi: {
    "common": () => import("../dictionaries/vi/common/index.json"),
  },
});
```

Rules:

- Locales sorted alphabetically; namespaces sorted alphabetically within
  each locale — deterministic output for stable diffs.
- Import path strings are computed as `path.relative(dirname(outputPath), absolutePath)`,
  normalized to POSIX separators with a `./` prefix when needed.
- File is only written if content differs from what's on disk (same
  skip-if-unchanged behavior as `writeMessages`), to avoid redundant
  rebuilds/watch churn.

### 4. Plugin wiring

`createNextIntlSplitPlugin` calls `generateSplitLoader` alongside the
existing `mergeMessages` call — on initial invocation and on every
debounced watcher tick in dev (same watcher/debounce machinery already in
`src/plugin/index.ts`).

New optional plugin field:

```ts
createNextIntlSplitPlugin({
  dictionariesPath: "./src/i18n/dictionaries",
  i18nPathOrConfig: "./src/i18n/request.ts",
  splitLoaderPath: "./src/i18n/generated/split-loader.ts", // optional
});
```

Default when omitted: sibling `generated/` directory next to
`dictionariesPath` — `./src/i18n/dictionaries` → `./src/i18n/generated/split-loader.ts`.

### 5. Manual entrypoint: `next-intl-utils/generate-split-loader`

New source file `src/generate/index.ts` is also built as its own rollup
entry (`generate-split-loader/index.{mjs,cjs,d.ts}`), exported as
`"./generate-split-loader"` in `package.json`, mirroring how `mergeMessages`
is both plugin-driven and separately available via `next-intl-utils/merge`.
Lets CI scripts (or non-Next.js build pipelines) regenerate the loader
file without pulling in the whole plugin:

```ts
import { generateSplitLoader } from "next-intl-utils/generate-split-loader";

generateSplitLoader("./src/i18n/dictionaries", "./src/i18n/generated/split-loader.ts");
```

## Build/package changes

- `rollup.config.js`: add `edge: "src/edge/index.ts"` and
  `"generate-split-loader": "src/generate/index.ts"` to the `input` map.
- `package.json`:
  - `exports`: add `"./edge"` and `"./generate-split-loader"` entries
    (same `import`/`require`/`types` triple as existing entries).
  - `files`: add `"edge/**/*"` and `"generate-split-loader/**/*"`.
  - devDependencies: add `vitest`, `esbuild` (test-only, see Testing).

## Documentation

README gets a new section documenting `next-intl-utils/edge` and
`next-intl-utils/generate-split-loader`, including:

- The `splitLoaderPath` plugin option and its default.
- A `getRequestConfig` example importing from the **generated project
  file**, not from the package directly:

  ```ts
  import { getRequestConfig } from "next-intl/server";
  import { loadSplitMessages } from "@/i18n/generated/split-loader";

  export default getRequestConfig(async ({ requestLocale }) => {
    const locale = await requestLocale; // existing resolution logic
    return {
      locale,
      messages: await loadSplitMessages(locale),
    };
  });
  ```

- A short "why" explaining the fs/bundling problem this solves, and a note
  that the generated file should generally not be hand-edited (matches
  existing guidance on merged `en.json`/`vi.json`).

## Testing (Vitest)

New `vitest` devDependency and config. Tests live under `src/**/*.test.ts`
(or `test/`), using an expanded `test-dicts/` fixture that includes a
nested case matching the design's running example
(`business/job/detail/index.json`) alongside the existing flat
`common.json`/`home/index.json` cases, across at least two locales.

1. **Shape parity** — `loadSplitMessages(locale)` deep-equals
   `loadI18nTranslations(dictionariesPath, locale)` for the same fixture.
2. **Nested namespaces preserved** — `business/job/detail/index.json` →
   `messages.business.job.detail`; `common/index.json` → `messages.common`.
3. **No `fs` in the edge entrypoint** — static check (source scan or AST)
   confirming `src/edge/index.ts` and its local imports never reference
   `fs` or other Node builtins.
4. **Generated output completeness** — `generateSplitLoader`'s emitted
   source contains one import entry per namespace file, per locale, for
   the fixture tree.
5. **Missing/invalid locale** — `loadSplitMessages("fr")` against a
   loaders map generated only for `en`/`vi` throws a specific, assertable
   `Error`.
6. **Bundler-level proof** — a test that runs the generated loader file
   (against the fixture) through `esbuild` (devDependency, test-only) and
   asserts the resulting bundle/metafile contains no `fs` module and no
   reference to merged `en.json`/`vi.json`. This is the practical stand-in
   for "prove it builds in Next.js without importing merged JSON" —
   verifying real bundler resolution of the literal `import()` calls
   without standing up a full Next.js/OpenNext/Cloudflare toolchain.

## Backward compatibility

Purely additive: `loadI18nTranslations`, `loadMessages`, `mergeMessages`,
`writeMessages`, and the existing plugin options are unchanged. Existing
consumers see no behavior change unless they opt into `next-intl-utils/edge`.

## Risks / open considerations

- **TS `resolveJsonModule`**: the generated file's `import("...json")`
  calls are type-checked by TS and require `resolveJsonModule: true` in
  the consumer's `tsconfig.json`. Most Next.js starter tsconfigs already
  enable this; the README will call it out explicitly as a prerequisite.
- **Raw Node ESM execution**: the generated file assumes a bundler
  (webpack/turbopack/Vite/esbuild) resolves the JSON `import()` calls at
  build time. Running it directly under plain Node ESM (e.g. via `tsx`
  without bundling) would require JSON import attributes on newer Node
  versions. This is out of scope — the feature targets bundler-mediated
  environments (Next.js build, and Vitest/esbuild in this repo's own
  tests), consistent with how the merged-JSON workaround it replaces was
  already being used.
