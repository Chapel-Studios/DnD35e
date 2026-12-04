# POC Phase 5: Compendium Foundation

**Status**: ✅ Complete — remaining verification and test work is tracked in POC 11; final workflow documentation and SRD link repair are routed to Release Phase 2; transformation tooling remains in Release Phase 6.

> **Milestone**: POC  
> **Dependencies**: Phase 1, Phase 2, Phase 3  
> **Goal**: Establish the compendium build pipeline (JSON source → LevelDB packs), origin tracking for items moving between compendiums and world, type-safe UUID helpers, migration version field on documents, and content authoring tooling. Proves the pipeline with **Broken and Masterwork material effects** — the first compendium-sourced auto-managed AEs. This phase does NOT include the amalgamated browser or end-user compendium management (release.1 — Compendium Browser).

---

## 5.1 Why Compendiums Early

The grant system (Phases 11–12, Races & Classes) references items by compendium UUID. If compendiums don't exist yet, grant UUIDs have nothing to resolve. Origin tracking must be established before actors start acquiring items, so every document knows where it came from.

Additionally, this gives us a solid content authoring workflow from the start — every subsequent phase that adds a new item type (feats, races, classes, spells) can immediately author SRD entries as compendium source JSON.

---

## 5.2 Source Format Decision: JSON

**Decision: JSON is the canonical source format for compendium content.** The committed pack sources, Foundry CLI workflow, validation script, and build pipeline all use JSON. YAML extraction remains available through the CLI but is not part of the current authoring workflow; reconsider only if a concrete future requirement justifies adding it.

---

## 5.3 Source Data Structure

Compendium source data is stored as **one JSON file per document** under `packs/_source/<packName>/`. Foundry's sidebar has **two** independent grouping mechanisms: `packFolders` groups whole packs, while `_Folder.json` documents group content within a pack. Source directories do not need to mirror sidebar grouping; the pack path defaults to `packs/<packName>`.

1. **Pack folders** — sidebar folders that group whole compendium packs (declared via `packFolders` in `system.json`). See [§5.4.5 Pack Folders](#545-pack-folders-grouping-packs-in-the-sidebar).
2. **In-pack folders** — folders *inside* a pack that group documents (declared as `_Folder.json` documents inside the pack). See [§5.5.4 In-Pack Folders](#554-in-pack-folders).

### Illustrative nested layout

The following tree illustrates how a future pack could organize source files and folders. It is not the current source layout or a required hierarchy.

```
packs/
  _source/
    items/                                   # cosmetic: Foundry already groups packs by document type
      Gear/                                  # sidebar pack-folder (declared in system.json packFolders)
        Weapons/                             # the actual pack (system.json packs[] entry)
          Simple/                            # in-pack folder (contains _Folder.json + documents)
            _Folder.json
            dagger.json
            club.json
          Martial/
            _Folder.json
            longsword.json
            greatsword.json
          Exotic/
            _Folder.json
            spiked-chain.json
        Armor/                               # another pack inside the same Gear sidebar folder
          _Folder.json                       # (optional) root-level in-pack folder
          chainmail.json
      Magic/                                 # another sidebar pack-folder
        Spells/
          spell-fireball.json
    activeEffects/
      Materials/                             # pack: materials
        broken-weapon.json                   # flat: no in-pack folders
        masterwork-weapon.json
```

### What each level means to Foundry vs. the build pipeline

| Path level | Example | Foundry sees it via | Pipeline behaviour |
|---|---|---|---|
| `_source/<docType>/` | `items/`, `activeEffects/` | Nothing — Foundry already auto-groups packs by `type` in the sidebar | Cosmetic on-disk grouping; pure organizational convenience |
| `_source/<docType>/<sidebarFolder>/` | `items/Gear/` | `system.json` → `packFolders[]` entries | Build script reads `packFolders[]` from template; the directory name should match the folder's `name` for clarity but Foundry uses the metadata, not the path |
| `_source/<docType>/<sidebarFolder>/<packName>/` | `items/Gear/Weapons/` | `system.json` → `packs[]` entry with matching `path` | The pack's source dir; build script invokes `compilePack(src, dest, { recursive: true })` |
| `_source/.../<packName>/<inPackFolder>/` | `items/Gear/Weapons/Simple/` | `_Folder.json` document inside the pack | Documents in this directory carry `folder: "<folderId>"`; layout is preserved by the CLI's `extractPack({ folders: true })` |
| `_source/.../<doc>.json` | `dagger.json` | The document itself | Standard Foundry document JSON with `_id`, `_key`, `name`, `type`, `system` |

Every JSON file is a complete Foundry document (with `_id`, `_key`, `name`, `type`, `system`). `_Folder.json` files are Foundry **Folder** documents (see §5.5.4). The build pipeline compiles the per-pack subtrees into LevelDB packs and emits `packs[]` + `packFolders[]` into the final `system.json`.

## 5.4 Pack Registration in system.json

Each compendium pack is declared in generated `system.json` following Foundry's `PackageCompendiumData` structure (from `app/common/packages/_types.mjs`). The tracked `system.json.template` declares the packs; `scripts/build-system-json.mjs` expands them and conditionally includes development packs.

> **Implementation status**: The template, build script, version substitution, per-developer Foundry copy-out, and CI-mode fallback are **already in place**. What this phase adds is documented in [§5.4.3](#543-what-this-phase-adds).

### 5.4.1 What's Already Implemented

#### `system.json.template`
Lives at the repo root and is the tracked source for the generated, git-ignored `system.json`. It declares document types, production and development packs, sidebar pack folders, and the `{{VERSION}}` placeholder. The pack list currently includes `materials`, `documentation`, `weapons`, `POC-Actors`, and the development-only `macros-dev` and `dev-effects`:

```jsonc
{
  "packs": [
    { "name": "materials", "type": "ActiveEffect" },
    { "name": "documentation", "type": "JournalEntry" },
    { "name": "weapons", "type": "Item" },
    { "name": "POC-Actors", "type": "Actor" },
    { "name": "macros-dev", "type": "Macro", "_dev": true },
    { "name": "dev-effects", "type": "ActiveEffect", "_dev": true }
  ],
  "packFolders": [
    { "name": "Content", "packs": ["materials", "weapons", "documentation", "POC-Actors"] }
  ]
}
```

#### `scripts/build-system-json.mjs`
- Reads `local.config.json` (git-ignored, **not** `.env.local`/dotenv) for the per-developer `foundrySystemDir` path
- Normalizes `foundrySystemDir`: strips trailing `/srd35e` if developer included it
- Reads version from `version.yaml` (the canonical version source — see `scripts/update-version-yaml.mjs`), **not** `package.json`
- Substitutes `{{VERSION}}`, expands pack entries, filters `_dev: true` entries unless passed `--dev`, and validates pack-folder references
- Validates the result parses as JSON before writing
- Writes to repo-root `system.json`
- Copies to `<foundrySystemDir>/srd35e/system.json` when configured (creates the directory if missing)
- **CI mode**: when `local.config.json` is absent, warns and generates in-repo only (no copy)

#### `local.config.json.example`
Committed reference template. Single field:

```jsonc
{
  "_comment": "Copy this file to local.config.json and customize for your environment. local.config.json is git-ignored.",
  "foundrySystemDir": "C:/path/to/Foundry/Data/systems"
}
```

Note the path points at the **`systems` parent directory**, not the `srd35e` subfolder.

#### `.gitignore`
Both `local.config.json` and generated `system.json` are git-ignored. The template is tracked; build scripts generate `system.json` for local Foundry and distribution builds.

#### `package.json` scripts (current)
Relevant scripts: `build:system-json`, `build:system-json:dev`, `build`, `build:dist`, `build:dev`, and `dev:watch`. Production commands generate the manifest without `--dev`; development commands pass `--dev`. `build:dist` and `build:dev` run lint, typecheck, test-world generation, and pack validation before Vite.

The dev manifest is generated with the explicit `--dev` flag. `build:dist` and `build:dev` run pack validation before Vite compiles packs; `dev:watch` generates a dev manifest but does not run pack validation.

#### `vite.config.ts` integration
- Registers `compilePacksPlugin()` to compile the packs declared by the generated manifest.
- Build output uses the configured Foundry system directory or the distribution output path.
- Vite mode does not select packs; `build-system-json.mjs --dev` controls development-only pack inclusion.

### 5.4.2 Pack Field Schema

When `packs` are added in Phase 5, each entry stores only the unique fields:
- `name` — canonical identifier (also pack ID and UUID prefix)
- `label` — i18n key for the user-facing title in the Compendium sidebar
- `type` — document class (`Item`, `ActiveEffect`, `Macro`, `JournalEntry`, etc.)
- `path` (optional in template) — if the pack lives somewhere other than the default `packs/{name}`, declare it explicitly.
- `flags.srd35e.indexFields` (optional) — extra index fields beyond Foundry's defaults; see [§5.6](#56-build--validation-setup)

The build script will fill in defaults during expansion:
- `path` → `packs/{name}` if absent
- `system` → `srd35e`

### 5.4.3 What This Phase Adds

> **Current implementation**: The template registers `materials`, `documentation`, `weapons`, and `POC-Actors` as production packs; `macros-dev` and `dev-effects` are development-only. A single `documentation` pack is used rather than the separate workflow and SRD packs proposed in earlier drafts. The `"Content"` `packFolders[]` entry groups the production packs.

- [x] **Add a `packs` array to `system.json.template`** for the production packs and development-only packs
- [x] **Per-pack `_dev: true` flag**: `macros-dev` and `dev-effects` carry `"_dev": true`; the build script strips them unless `--dev` is passed, and drops the `_dev` key from kept entries
- [x] **Extend `build-system-json.mjs` to expand pack entries**: fills in `path: packs/{name}` (when absent) and `system: 'srd35e'`
- [x] **Validate `packFolders[].packs` references**: dev-stripped names are silently filtered; references to packs that don't exist fail the build (implemented; behavior currently exercised only when a `packFolders[]` is declared)
- [x] **Add dev-mode awareness to `build-system-json.mjs`**: `--dev` CLI flag honors per-pack `_dev: true` stripping
- [x] **Update `package.json` scripts**: `build:system-json:dev` runs the script with `--dev`; `dev:watch` and new `build:dev` use it
- [ ] **Verify generated `system.json` against Foundry's `PackageCompendiumData` schema** — routed to [POC 11 Task 11.31](phase-11-poc-cleanup.md).

### 5.4.4 Resolved Implementation Decisions

The earlier open questions are resolved by the current implementation:

1. **Generated manifest**: `system.json` is ignored; `system.json.template` is tracked.
2. **Development pack selection**: the build scripts pass an explicit `--dev` flag; `_dev: true` packs are excluded by default.
3. **Documentation pack**: `documentation` is production-shipped; the planned separate workflow/SRD packs were not created.

### 5.4.5 Pack Folders (Grouping Packs in the Sidebar)

Foundry's compendium sidebar groups packs in two ways: automatically by `type`, and (optionally) by user-defined **pack folders** declared at the top level of `system.json` via `packFolders`. This is what creates the "Gear" expand-collapse group in the sidebar that contains the `weapons` and `armor` packs.

#### Schema (verified in our type defs)

From [types/foundry/common/packages/base-package.d.mts](types/foundry/common/packages/base-package.d.mts#L60-L65):

```typescript
type PackageCompendiumFolderSchema = {
  name: StringField<string, string, true, false, false>;       // sidebar label
  sorting: StringField<'a' | 'm'>;                             // 'a' = alphabetical, 'm' = manual
  color: ColorField;                                            // hex sidebar tag colour
  packs: SetField<StringField<string, string, true, false, false>>;  // pack names belonging to this folder
};
```

Foundry v11+ runtime also supports a `folders: SetField<PackageCompendiumFolder>` field for nested pack folders, even though our local type defs don't yet reflect it. If the team wants nested sidebar folders later, the build script can emit them; for Phase 5 we keep it flat.

#### Illustrative `system.json` excerpt

The current template uses a single `"Content"` pack folder; this example shows other possible groupings.

```jsonc
{
  // ... id, version, packs[] etc.
  "packFolders": [
    {
      "name": "Gear",
      "sorting": "a",
      "color": "#7a4f1d",
      "packs": ["weapons", "armor"]
    },
    {
      "name": "Magic",
      "sorting": "a",
      "color": "#553388",
      "packs": ["spells", "magic-items"]
    },
    {
      "name": "Documentation",
      "sorting": "a",
      "color": "#3a3a3a",
      "packs": ["d35e-docs-workflows", "d35e-srd-reference"]
    }
  ]
}
```

#### `system.json.template` authoring rule

`packFolders` lives in the template at the same level as `packs`. The build script's only responsibility is to:
1. Validate every `packFolders[].packs[*]` matches a `packs[].name`.
2. In dev builds, allow folder entries that contain dev-only packs to remain (or strip dev-only pack names from prod folders so the array doesn't reference unknown packs).
3. Pass `packFolders` through unchanged to the final `system.json`.

#### Mapping to on-disk layout

The current source layout uses one directory per pack under `packs/_source/`; it does not mirror sidebar pack folders. The build script does **not** auto-generate `packFolders[]` from the directory tree. Authors declare `packFolders` explicitly in the template.

The pack's `path` field in `system.json` defaults to `packs/{name}`; source files live at the corresponding `packs/_source/{name}` directory. Set an explicit path only when a pack requires a different destination.

---

## 5.5 Pack/Unpack Pipeline


### Tooling & Dependencies

Add to `package.json`:

```bash
npm install --save-dev @foundryvtt/foundryvtt-cli
```

The official Foundry CLI provides `compilePack()` and `extractPack()` functions for managing compendium packs externally. Reference:
- GitHub: https://github.com/foundryvtt/foundryvtt-cli
- NPM: https://www.npmjs.com/package/@foundryvtt/foundryvtt-cli

### Packing (Source → LevelDB)

Create a custom Vite plugin that compiles packs during the build step. The plugin reads the generated `system.json` (produced by `build-system-json.mjs`) so the list of packs and their source paths are not duplicated in two places.

```typescript
// vite-plugin-compile-packs.ts
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import path from "path";
import fs from "fs";

export function compilePacksPlugin() {
  return {
    name: "vite-plugin-compile-packs",
    apply: "build",
    async writeBundle() {
      console.log("🔨 Compiling compendium packs...");
      const systemJson = JSON.parse(fs.readFileSync("system.json", "utf8"));

      for (const pack of systemJson.packs ?? []) {
        // pack.path defaults to "packs/weapons"; source mirrors it under packs/_source/.
        // The destination is the pack path itself.
        const src = path.resolve(pack.path.replace(/^packs\//, "packs/_source/"));
        const dest = path.resolve(pack.path);

        if (!fs.existsSync(src)) {
          console.log(`  ⏭️  Skipping ${pack.name} (no source dir at ${src})`);
          continue;
        }

        try {
          // recursive: true is REQUIRED so the CLI walks subdirectories
          // (in-pack folder hierarchy lives in subdirs; see §5.5.4)
          await compilePack(src, dest, { log: false, recursive: true });
          console.log(`  ✅ Compiled ${pack.name}`);
        } catch (err) {
          console.error(`  ❌ Failed to compile ${pack.name}:`, err.message);
          throw err; // Fail the build
        }
      }
      console.log("✨ Pack compilation complete!");
    }
  };
}
```

**Integration into vite.config.ts:**

```typescript
// vite.config.ts
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { compilePacksPlugin } from "./vite-plugin-compile-packs.ts";

export default defineConfig({
  plugins: [
    vue(),
    compilePacksPlugin(),  // Runs during `vite build` after bundle is written
  ],
  // ... rest of config
});
```

**How it works:**
- Runs as the `writeBundle` hook during `vite build` (after all other build steps complete)
- Iterates through pack source directories (`packs/_source/{packName}`)
- Calls `compilePack()` from `@foundryvtt/foundryvtt-cli` for each pack with `recursive: true` so subdirectories are walked
- Writes LevelDB files to `packs/{packName}/`
- Fails the build if any pack compilation fails
- Logs progress to console during build

No separate npm script needed — just run `npm run build` as normal.

### Unpacking (LevelDB → Source)

Use the `extractPack()` function. Extracts always run with `folders: true` so the on-disk layout mirrors the in-Foundry folder hierarchy (see [§5.5.4](#554-folder-support)):

```typescript
// CLI extraction
fvtt package unpack "materials" --outputDirectory "packs/_source/materials" --folders
fvtt package unpack "weapons"   --outputDirectory "packs/_source/weapons"   --folders
```

**Programmatic usage**:
```typescript
import { extractPack } from "@foundryvtt/foundryvtt-cli";

await extractPack("packs/materials", "packs/_source/materials", {
  log: true,
  folders: true,        // mirror compendium folder hierarchy as nested directories
  omitVolatile: true,   // strip _stats.modifiedTime etc. for clean diffs
});
```

**Options** (from `@foundryvtt/foundryvtt-cli` API):
- `nedb` (boolean) — For NeDB format (older Foundry); LevelDB assumed by default
- `yaml` (boolean) — Export as YAML instead of JSON
- `log` (boolean) — Log progress to console
- `folders` (boolean) — **Recommended `true`**: nests documents under directories named `<safeName>_<folderId>/` and writes a `_Folder.json` per folder. See §5.5.4.
- `omitVolatile` (boolean) — Skip volatile fields like `_stats.modifiedTime` for cleaner diffs
- `transformEntry()` — Custom function to filter/modify entries during extraction
- `transformName()` — Custom filename generation per entry
- `transformFolderName()` — Custom directory-name generation for folders (default: `<safeName>_<id>`)

Useful for:
- Importing existing D35E packs → source JSON
- Round-tripping after in-game edits in Foundry UI (re-organize folders in Foundry, then unpack to commit the new layout)
- Ensuring source JSON stays canonical via version control
- Creating clean diffs for reviews

---

### 5.5.4 In-Pack Folders

> **Scope:** This section covers folders **inside a pack** (grouping documents within the same compendium). For folders that group **whole packs in the sidebar**, see [§5.4.5 Pack Folders](#545-pack-folders-grouping-packs-in-the-sidebar) — they're a separate Foundry mechanism declared via `packFolders` in `system.json`.

Foundry's compendium sidebar lets users group documents inside a pack into nested folders (e.g. weapons-by-category). The pack pipeline treats these as first-class so authors can organize SRD content and Foundry will display that organization out of the box.

#### Foundry's folder model

A folder is just another document inside the pack with `documentName: "Folder"`. Each folder has:
- `_id` — 16-char alphanumeric, like any document
- `name` — user-visible label
- `type` — the document type the folder contains (`"Item"`, `"ActiveEffect"`, `"JournalEntry"`, etc.) — must match the pack's content type
- `folder` — parent folder `_id`, or `null` for root-level folders
- `sorting` — `"a"` (alphabetical) or `"m"` (manual)
- `color` — optional hex color for the sidebar tag
- `description`, `flags`, `_stats` — standard document fields

Documents inside a folder reference it via their own `folder: "<folderId>"` field (`null` if not in a folder).

#### CLI source convention (`folders: true`)

When `extractPack()` runs with `folders: true`, the CLI's `buildFolderMap()` (verified in `@foundryvtt/foundryvtt-cli@3.0.3 lib/package.mjs`) produces this on-disk layout:

- Each folder becomes a directory named `<safeName>_<folderId>/` (e.g. `martial-weapons_aB3kPq9XzQrM5tN8/`).
- Inside each folder directory: a `_Folder.json` file containing the Folder document.
- Documents that belong to the folder are placed in the same directory.
- Nested folders produce nested directories.
- The top-level `_source/<pack>/` directory holds documents and folders not assigned to any parent folder.

Example (weapons pack, after `extractPack` with `folders: true`):

```
packs/_source/weapons/
  simple-weapons_aB3kPq9XzQrM5tN8/
    _Folder.json                    # { _id: "aB3kPq9XzQrM5tN8", name: "Simple Weapons", type: "Item", folder: null, ... }
    dagger.json                     # { _id: "...", folder: "aB3kPq9XzQrM5tN8", ... }
    club.json
  martial-weapons_cD4mLs7YwTbN6vR2/
    _Folder.json                    # folder: null
    longsword.json                  # folder: "cD4mLs7YwTbN6vR2"
    one-handed_eF5nMt8ZxUcO7wS3/
      _Folder.json                  # folder: "cD4mLs7YwTbN6vR2" (nested under Martial)
      rapier.json                   # folder: "eF5nMt8ZxUcO7wS3"
```

#### How `compilePack` consumes it

`compileClassicLevel()` (LevelDB) and `compileNedb()` walk the source tree (with `recursive: true`) and read each JSON file. The CLI does **not** infer folder relationships from directory structure during compilation — it relies entirely on the `_key` and `folder` fields baked into each JSON file:

- Folder docs carry `_key: "!folders!<id>"`.
- Item docs carry `_key: "!items!<id>"` (or the appropriate collection prefix).
- The `folder` field on each doc is what Foundry uses to render the tree.

This means: **the directory layout on disk is cosmetic for compilation, but semantic for extraction and human authoring**. Round-tripping (extract → edit → compile → extract) is lossless because the CLI's extract step is the source of truth for the layout.

#### What the srd35e pipeline does

1. **Authoring loop**: GM creates folders + documents in the dev world via Foundry UI → `npm run unpack -- --pack <pack>` runs `extractPack({ folders: true, omitVolatile: true })` → source tree gets rewritten, preserving any in-pack folder hierarchy → commit the diff.
2. **Compile loop**: `npm run build` invokes the Vite plugin → plugin calls `compilePack(src, dest, { recursive: true })` → every `*.json` (including `_Folder.json`) gets packed by `_key` → Foundry sees the folder hierarchy at world load.
3. **Validation** ([§5.6](#56-build--validation-setup)) treats `_Folder.json` like any other document: requires `_id`, `_key: "!folders!<id>"`, `name`, `type` matching the pack's content type, and a `folder` parent reference that resolves to another folder in the same pack (or `null`).

#### Authoring constraints

- **Do not hand-craft folder IDs.** Use the dev world + unpack flow so Foundry generates them. This guarantees `_id` and `_key` are valid 16-char alphanumeric values.
- **Do not rename `_Folder.json` files** — the CLI looks for that exact basename when packing.
- **Folder type must match pack content type.** A `weapons` pack (`type: "Item"`) cannot contain `_Folder.json` whose `type` is `"ActiveEffect"`.
- **Moving an item between folders** is a one-field edit: change `folder` to the new parent's `_id` (or `null`). The directory placement on disk matters only for human readability and for round-trips through unpack.

#### Current folder scope

There is no required default folder hierarchy for every pack. Existing in-pack folders are authored content; POC 11 Task 11.31 verifies that the folder structures currently present survive round-trip.

---

## 5.6 Build & Validation Setup

**Build via Vite Plugin:**

The Vite plugin compiles all source JSON to LevelDB during build. Vite automatically determines the build environment:

```typescript
// vite.config.ts
import { defineConfig } from "vite";
import { compilePacksPlugin } from "./vite-plugin-compile-packs.ts";

export default defineConfig((env) => ({
  plugins: [vue(), compilePacksPlugin()],
  // Vite config is a function that receives env object
  // env.mode = "dev" or "prod" (or custom modes)
  // env.command = "serve" (vite dev) or "build" (vite build)
  // ...
}));
```

The supported build commands are `npm run build:dev` and `npm run dev:watch` for development packs, and `npm run build` / `npm run build:dist` for production packs.

**Build Configuration:**

Dev-vs-prod selection happens in `build-system-json.mjs` (which conditionally writes dev packs into `system.json`), so the Vite plugin doesn't need to know about modes at all — it simply compiles whatever packs the generated `system.json` declares. The plugin still reads Vite's `config.mode` only for logging purposes:

```typescript
// vite-plugin-compile-packs.ts (mode-aware logging only)
export function compilePacksPlugin() {
  let mode = "production";

  return {
    name: "vite-plugin-compile-packs",
    apply: "build",
    configResolved(config) {
      mode = config.mode;  // "production" | "development" | custom
    },
    async writeBundle() {
      console.log(`🔨 Compiling packs (mode=${mode})...`);
      // … iterate system.json packs[] as shown in §5.5
    }
  };
}
```

**How dev vs prod packs are filtered:**
- `npm run build` / `npm run build:dist` → the generated manifest excludes `_dev: true` packs (`macros-dev`, `dev-effects`).
- `npm run build:dev` / `npm run dev:watch` → `build-system-json.mjs --dev` includes development packs → the Vite plugin compiles them too.
- Single source of truth: the generated `system.json`. The plugin never hard-codes pack names.

**Source-pack validation:** `npm run validate:packs` uses AJV to validate source documents, required fields, identifiers, duplicate IDs, and `_Folder.json` references. It does not validate the generated `system.json` against Foundry's `PackageCompendiumData` schema or run Foundry DataModel validation; the manifest check is tracked in [POC 11 Task 11.31](phase-11-poc-cleanup.md).

### Compendium Index Configuration

Minimal index configuration for Phase 5. Rich search indexes are deferred to release.1 (amalgamated Compendium Browser).

**Foundry Defaults:**

By default, Foundry indexes these fields on every compendium document:
- `name` (searchable)
- `_id` (document UUID)
- `type` (item type, actor type, etc.)
- `sort` (folder order)

These enable basic sidebar search and sorting.

**Phase 5 Custom Indexes:**

We add one custom index field for materials pack. In the template, add flags to a pack entry:

```jsonc
// system.json.template excerpt
{
  "name": "materials",
  "label": "SRD35E.CompendiumMaterials",
  "type": "ActiveEffect",
  "flags": {
    "srd35e": {
      "indexFields": ["system.materialSubtype"]
    }
  }
}
```

During build expansion, the `path` and `system` fields are automatically added. The final compiled `system.json` will be:

```jsonc
{
  "name": "materials",
  "label": "SRD35E.CompendiumMaterials",
  "path": "packs/materials",
  "type": "ActiveEffect",
  "system": "srd35e",
  "flags": {
    "srd35e": {
      "indexFields": ["system.materialSubtype"]
    }
  }
}
```

This enables fast lookups when loading default Broken/Masterwork AEs during item creation. Full-text search and rich faceted browsing is deferred to release.1 (Compendium Browser).

---

## 5.7 Content Authoring Tooling

**Current workflow**: CSV sample → dev macro → unpack → edit source JSON → validate/build. The CSV macro is available in the development pack, while compendium source JSON remains the canonical content. Verify this workflow and write its guide in [POC 11 Task 11.32](phase-11-poc-cleanup.md).

**Transformation scripts are not part of this workflow.** D35E data transformation is explicitly deferred to [Release Phase 6](../release/phase-06-content-migration.md).

### Historical Draft: CSV + Macro + Transformation Script

The following earlier workflow proposal is retained for historical context only; its transformation-script steps are not implemented in Phase 5.

**Overview:**  
```
CSV (baseline) → Dev Macro (creates in-game, generates IDs) 
  → Unpack (extract JSON) → Transform Script (add remaining data) 
  → Commit (version control) → Build (compile packs)
```

**Step 1: Prepare CSV baseline** with item names and slugs:

```csv
name,slug
Longsword,longsword
Shortsword,shortsword
Greatsword,greatsword
Adamantite Longsword,adamantite-longsword
Mithral Shortsword,mithral-shortsword
```

**Step 2: Use Dev Macro to create items in-game:**

The dev macro (stored in `packs/_source/macros-dev/import-csv-items.json`) reads CSV and creates items with Foundry-generated IDs:

```javascript
// Macro: Import Items from CSV (DEV ONLY)
async function importItemsFromCSV(csvText) {
  let [headers, ...rows] = csvText.replaceAll('\r\n', '\n').split('\n').map(row => row.split(','))
  for (const row of rows) {
    const rowObj = Object.fromEntries(headers.map((name, i) => [name, row[i]]))
    await Item.create({
      name: rowObj.name,
      type: 'Item',
      system: {
        slug: rowObj.slug,
        // Other fields added by transformation script later
      }
    })
  }
  ui.notifications.info(`Created ${rows.length} items from CSV`)
}
await importItemsFromCSV(csvText)
```

Run in dev world:
- Dev build: `npm run build:dev` (includes macros-dev pack)
- Open macro → run it → paste CSV → items created with valid Foundry `_id` + `slug` field

**Step 3: Export to JSON** to get valid IDs:

```bash
fvtt package unpack -n "weapons" --outputDirectory "packs/_source/weapons"
```

Result: JSON files with Foundry-generated `_id` values that are stable across builds.

**Step 4: Transform via terminal script** to add remaining data:

```bash
npm run transform:weapons -- \
  --old-export "path/to/old-d35e-weapons.json" \
  --new-source "packs/_source/weapons" \
  --output "packs/_source/weapons"
```

Script (`scripts/transform-weapons.mjs`) maps old UUID → new slug and transforms fields:
```javascript
export async function transformWeapons(oldExportPath, newSourceDir, outputDir) {
  const oldData = JSON.parse(fs.readFileSync(oldExportPath, 'utf8'))
  const newItems = new Map()
  
  for (const file of fs.readdirSync(newSourceDir)) {
    if (!file.endsWith('.json')) continue
    const item = JSON.parse(fs.readFileSync(path.join(newSourceDir, file), 'utf8'))
    newItems.set(item.system.slug, item)
  }
  
  for (const oldItem of oldData) {
    const newItem = newItems.get(oldItem.system.slug)
    if (!newItem) continue
    
    // Transform old fields → new schema
    newItem.system.damage = transformDamage(oldItem.system.damage)
    newItem.system.cost = oldItem.system.cost
    newItem.system.weaponType = oldItem.system.weaponType
    
    fs.writeFileSync(
      path.join(outputDir, `${newItem.system.slug}.json`),
      JSON.stringify(newItem, null, 2)
    )
  }
  console.log(`✅ Transformed ${newItems.size} weapons`)
}
```

**Step 5: Commit and build:**

```bash
git add packs/_source/weapons/*
git commit -m "Phase 5: Initial weapon items"
npm run build  # Compiles packs (excludes dev macros)
```

**Why this workflow:**
- ✅ CSV is human-readable baseline
- ✅ Dev macro in-world, team-accessible (dev builds only)
- ✅ Foundry generates IDs (guaranteed valid)
- ✅ Transformation script is version-controlled, reproducible
- ✅ JSON is canonical source
- ✅ Same pattern for release.6 (Content Migration) when swapping CSV for old exports

**About `_id` fields:**
- **Required**: Yes, every document must have `_id`
- **Format**: 16-character alphanumeric (e.g., `hPLXDSGyHzlupBS2`)
- **How**: Always let Foundry generate IDs (create in-game via macro or UI, then export)
- **Stability**: IDs remain stable across builds
- **When to use this workflow**: Whenever you need to batch-create content or migrate from old system

### Alternative: Manual UI Item Creation

For single items or quick tweaks:

1. **Create in-game UI**: Open dev world, create item via normal UI
2. **Configure**: Set all fields using item sheet
3. **Export to JSON**:
   ```bash
   fvtt package unpack -n "weapons" --outputDirectory "packs/_source/weapons"
   ```
4. **Commit**: Add JSON file to repo (contains valid Foundry `_id`)
5. **Build**: `npm run build` auto-compiles

Use when adding one or two items, or for quick prototyping.

---

## 5.8 Foundation Infrastructure

### Implemented Origin Scope

Phase 5 implements `system.origin.migrationVersion` on documents. Foundry's native `_stats.compendiumSource` identifies compendium sources where needed. Source-hash tracking, modified-state detection, update warnings, and diff/re-import tooling are deferred beyond the POC; they are not implemented by this phase.

### Type-Safe UUID Helpers

UUID resolution helpers are implemented in `src/helpers/uuid.mts`, including `isValidUuid`, `fromCompendiumUuid`, and `resolveUuids`. Focused unit coverage is tracked in [POC 11 Task 11.34](phase-11-poc-cleanup.md).

```typescript
export async function fromCompendiumUuid<T extends foundry.abstract.Document>(
  uuid: string
): Promise<T | null> {
  const doc = await fromUuid(uuid);
  return doc as T | null;
}

// Convenience for common types
export async function getCompendiumWeapon(uuid: string) {
  return fromCompendiumUuid<Srd35eItem>(uuid);
}

// Batch resolution (for grant systems)
export async function resolveUuids<T extends foundry.abstract.Document>(
  uuids: string[]
): Promise<Map<string, T>> {
  const results = new Map<string, T>();
  await Promise.all(uuids.map(async (uuid) => {
    const doc = await fromCompendiumUuid<T>(uuid);
    if (doc) results.set(uuid, doc);
  }));
  return results;
}
```

Used by the grant system (Phases 11–12) when races/classes reference compendium items by UUID.

### Migration Version Field

The `system.origin.migrationVersion` field is present on every document. The actual migration **runner** (iterate all docs, execute transforms) is deferred to [Release Phase 6](../release/phase-06-content-migration.md).

**Key facts:**
- Every document tracks `system.origin.migrationVersion`.
- New documents receive the current system version.
- Migration transforms and the runner are outside POC scope.

---

## 5.9 Broken & Masterwork Material Effects (Compendium Proof Case)

The first real content authored into compendium packs. Broken and Masterwork are `materialSubtype` values on the Material AE (schema field established in Phase 2, §2.6). Phase 5 creates the default compendium entries and implements the sync logic that pulls them onto items.

### Default Compendium Entries

```
packs/_source/materials/
  broken-weapon.json      # materialSubtype: 'broken', -2 attack, -2 damage
  broken-armor.json       # materialSubtype: 'broken', halved AC bonus, double ACP
  masterwork-weapon.json  # materialSubtype: 'masterwork', +1 enhancement to attack
  masterwork-armor.json   # materialSubtype: 'masterwork', -1 ACP
```

These are standard Material AE documents with `materialSubtype` set. They use the same `MaterialSystemModel` and `buildChanges()` as standard materials — no new effect type registration needed.

### Broken AE — Sync Logic

Broken AEs are **not** auto-attached when an item is created. GMs can add them manually; the system also creates or synchronizes a system-managed Broken AE through the HP-driven sync behavior below.

**`isBroken` is a derived property — the Broken AE is the source of truth:**
- `isBroken` is NOT stored in the schema. It is computed in `PhysicalItemSystemModel.prepareDerivedData()` by checking whether any active (`!disabled`) Material AE with `materialSubtype === 'broken'` exists on the item.
- HP drops to ≤ 0 (and `hp.max > 0`) → `_onUpdate` detects the HP change → enables the system-managed Broken AE
- HP restored above 0 → `_onUpdate` disables the system-managed Broken AE
- Manually enabling any broken-material AE → `prepareDerivedData` recomputes `isBroken = true` automatically on next data prep cycle — no write-back needed
- Manually disabling → same, `isBroken` recomputes to `false`

> **Phase 6 refactor (deferred):** The `_onUpdate` HP watcher is a PoC placeholder. In Phase 6 (§5.9), the `DocumentEventEmitter` infrastructure lands on all documents. The correct long-term trigger is: `_onUpdate` emits `item 'destroyed'` when HP crosses 0; the broken AE sync subscribes to that event. See [Phase 6 §5.9](phase-06-actor-foundation.md#59-document-event-system) for the full design.

The Broken AE is **not** subject to single-material enforcement — it's always allowed alongside any standard material. Its changes use `bonusType: 'broken'` (penalty type, always stacks).

### Broken AE Subtype Slot Clarity

**Important:** Broken is **not** subject to the single-material rule. Each material subtype gets its own bonus type slot:
- `bonusType: 'material'` → Standard material enhancements (adamantite, mithral, etc.)
- `bonusType: 'broken'` → Weapon/armor breakage penalty
- `bonusType: 'masterwork'` → Masterwork enhancement bonus

These **do not** compete. A broken longsword can have:
- Standard material AE (e.g., mithral +1 enhancement)
- Broken AE (-2 attack, -2 damage)
- Effects stack independently because they use different bonus types

The "one material per subtype" rule (Phase 9) applies only to `bonusType: 'material'` entries.

### Masterwork AE — Sync Logic

Masterwork AE does **not** exist on the item by default. It's created on demand:

**Simple path** (checkbox):
1. User checks `isMasterwork` on the item sheet
2. System calls `fromCompendiumUuid()` → fetch matching masterwork-{category}.json
3. Creates the AE on the item (enabled)
4. Stamps origin tracking
5. If a custom Masterwork AE already exists on the item, do **not** add the default (custom takes precedence)

**Custom path** (manual add):
1. User drags a custom Masterwork material from a compendium (or creates one manually)
2. System detects a Material AE with `materialSubtype: 'masterwork'` was added
3. Auto-sets `isMasterwork = true` on the parent item
4. System does **not** auto-add the default — the custom one takes precedence

**Removal sync (non-destructive semantics):**
- Unchecking `isMasterwork = false` checkbox → removes **only system-added** Masterwork AE (the default one)
- **Custom Masterwork AEs are never auto-removed** — user must manually delete if desired
- If user had checked the box (system added default) and then added a custom one, unchecking removes only the default, preserving the custom
- If last Masterwork AE is manually deleted → auto-sets `isMasterwork = false`

Masterwork changes use `bonusType: 'masterwork'` — resolved independently from standard material stacking.

### Implementation Notes

- Sync logic lives on `PhysicalItem._onUpdate()` watching `system.hp` changes (not per-subclass)
- `isMasterwork` is derived from Material AE state on the Equippable item layer; it is not a stored Weapon schema field
- `isBroken` is a **derived boolean** on `PhysicalItemSystemData` — computed in `PhysicalItemSystemModel.prepareDerivedData()` from AE state; it is NOT a stored schema field
- The compendium UUIDs for default broken/masterwork are stored as system constants (not hardcoded strings scattered through code)

### Phase 2 Deferrals (Landing Here)

The following items were deferred from Phase 2 to this phase because they require compendium content:

- [x] **`materialSubtype` selector UI**: Visible and functional in Material AE sheet — user can pick `standard` / `broken` / `masterwork`
- [ ] **Material AE application, subtype-update, stacking, and history integration tests** — routed to [POC 11 Task 11.33](phase-11-poc-cleanup.md).

### Codebase TODO Notes (Landing Here)

The following existing follow-ups are tracked elsewhere:

- **Resale getters**: Already listed in [WISHLIST.md](../post-release/WISHLIST.md); no POC 11 task is added.
- **Material Details tab localization**: Existing code TODO and POC 11 Task 11.29 cover the current-UI localization pass.

> **Moved out:** The "Random-Price Art Objects" GM use case (`priceFormula` → `_preCreate` formula resolution → `system.price`) was formerly section 4.11 of this phase. It has been relocated to [post-release/phase-09-random-treasure.md](../post-release/phase-09-random-treasure.md), which is its natural thematic home. The `_preCreate` formula resolution mechanism it relies on is already established in Phase 1 (`Srd35eDocumentMixin`) — Phase 5 does not need to demonstrate it.

---

## 5.10 Implementation Inventory

The following implementation areas are present; this is a reference inventory, not an outstanding task list. Phase closure and remaining work are summarized in §5.13.

| Action | Path |
|--------|------|
| Pack source and validation | `packs/_source/`, `scripts/validate-packs.mjs` |
| Manifest generation and pack build | `system.json.template`, `scripts/build-system-json.mjs`, `vite-plugin-compile-packs.ts` |
| Pack extraction and compilation | `scripts/unpack-packs.mjs`, `scripts/compile-packs.mjs` |
| UUID helpers and material references | `src/helpers/uuid.mts`, `src/constants/compendiumUuids.mts` |

---

## 5.11 Documentation Pack and Release Deferral

The current implementation registers a single production `documentation` pack and includes the SRD journal there. The separate `d35e-docs-workflows` and `d35e-srd-reference` packs, along with five workflow stub journals, were not created; the earlier multi-pack proposal below is superseded.

The imported SRD journal still contains legacy D35E compendium links. Final link repair and the deferred material, compendium, bonus-stacking, and authoring workflow documentation are assigned to [Release Phase 2](../release/phase-02-documentation-srd.md). The POC authoring guide and macro verification remain in [POC 11 Task 11.32](phase-11-poc-cleanup.md).

<details>
<summary>Superseded original proposal</summary>

The original proposal called for separate workflow and SRD packs and five in-game workflow stubs. It is retained below for historical context only.

### Journal Compendium Structure

Create a new compendium pack: `d35e-docs-workflows` (production) and `d35e-docs-workflows-dev` (dev-only).

```
packs/_source/
  journals/
    01-material-pattern.json
    02-compendium-system.json
    03-bonus-stacking.json
    04-how-to-create-material.json
    05-how-to-create-weapon.json
```

Each journal entry follows Foundry's journal structure with:
- `name`: Clear workflow title
- `type`: "JournalEntry"
- `system.content`: HTML (generated from markdown templates)
- `system.pages[]`: Organized as individual pages within entries
- `flags.origin`: Metadata tracking which phase introduced/updated this entry

### Phase 5 Documentation Stubs

**5.11.1: Material Pattern** (`01-material-pattern.json`)
- Overview of items, active effects, and material subtypes
- Explanation of `materialSubtype` field (established Phase 2)
- How `prepareDerivedData()` generates dynamic AE changes
- Broken vs Masterwork distinction
- Internal reference: Phase 2 §2.6, Phase 5 §5.8

**5.11.2: Compendium System** (`02-compendium-system.json`)
- What are compendiums and where SRD content lives
- How the system stores materials, weapons, and other items
- Overview of how items are sourced from compendiums
- Internal reference: Phase 5 §5.3, §5.4

**5.11.3: Bonus Type Stacking** (`03-bonus-stacking.json`)
- Which bonus types can stack (racial, {size}, enhancement, {untyped})
- Which cannot (ability score, nat armor, {insight}, etc.)
- Highest-wins resolution for conflicting bonuses
- Examples with weapons and materials
- Internal reference: Phase 2 §2.5

**5.11.4: How to Create a Material** (`04-how-to-create-material.json`)
- Step-by-step guide for DMs to add custom materials
- Overview of material subtypes: Standard, Broken, Masterwork
- How materials modify weapon properties
- Basic examples (Mithral, Adamantite, etc.)
- **Important note**: "These workflows will change frequently as the system evolves. For complex or batch creation, consider using an AI assistant to generate items — it will save significant time during this early phase. All content will be refined and hardened in release.2 (Documentation & SRD)."
- Internal reference: Phase 5 §5.8

**5.11.5: How to Create a Weapon** (`05-how-to-create-weapon.json`)
- Step-by-step guide for DMs to add custom weapons
- Creating a simple weapon from scratch
- Applying materials and enchantments to weapons
- Testing weapon properties and bonuses
- **Important note**: Same as above — AI-assisted creation encouraged for saving time during early development phases.
- Internal reference: Phase 2 §2.6

### Implementation Details

**Source Format**: Journal entries stored as JSON in `packs/_source/journals/` matching Foundry's `JournalEntry` schema. Markdown content converted to HTML in the transformation step.

**Build Integration**: The Vite pack compilation plugin treats journal packs like any other compendium — compiles from `_source/` into LevelDB packs.

**Versioning & Evolution**:
- Each journal entry includes a `flags.phase` field tracking first implementation
- Updates from later phases append version markers (e.g., "Updated Phase 7: Feats System")
- Never delete entries; instead mark as deprecated with migration notes
- Enables reliable end-user reference material throughout development

**Dev World Integration**: 
- The `dev/` world (Data/worlds/dev/) automatically loads both production and `*-dev` packs
- Documentation available immediately upon opening the dev world
- Content emphasizes rough early-stage nature with clear warnings about future changes

### SRD Reference Journal (from D35E)

A user-translated SRD journal export exists at `fvtt-JournalEntry-3.5-srd-working-c3lf0RUqQVJ8Pm20.json` (exported from D35E 2.4.3). This multi-page journal covers: Table of Contents, The Core Mechanic, Races, Character Descriptions, Base Classes, Multiclass Characters, Prestige Classes, NPC Classes, Skills, Feats, and Magic Items. During Phase 5, import this into a `d35e-srd-reference` journal compendium as the system's built-in SRD reference. Pages will need schema updates (D35E → srd35e field names) and any D35E-specific markup cleaned up.

### Deferred to release.2 (Documentation & SRD)

- Full markdown → HTML generation with metadata extraction
- Rich journal search integration with index configuration
- Comments / discussion features on documentation entries
- Version history and changelog rollup
- Localization (Phase 3 infrastructure ready; content translation deferred)
- Content hardening and stabilization

</details>

---

## 5.12 Deferred to release.1 (Compendium Browser)

Everything listed here is deferred to release.1 (Compendium Browser & Management):
- Amalgamated cross-compendium browser (search across all packs)
- End-user compendium management (create/rename/delete user packs)
- Rich index configuration (full-text search, filter facets)
- Schema migration runner infrastructure (iterate + transform all docs)
- Compendium diff viewer (compare world doc vs compendium original)
- Compendium export/import tools for users

---

## 5.13 Completion Checklist

This is the current acceptance-gate and follow-up routing for Phase 5. The phase is closed at POC scope; remaining manual verification and test gaps are explicitly assigned below.

> Status: ✅ Complete for POC scope. Follow-up verification and tests are tracked in POC 11; final user-facing documentation is assigned to Release Phase 2; D35E transformation tooling is assigned to Release Phase 6.

### Gate 1 — Pipeline and Authoring Workflow

The build pipeline is implemented. The final package/folder smoke verification and dev-macro authoring workflow remain assigned to POC 11.

- [x] `npm run build` / `npm run build:dist` (prod) and `npm run build:dev` / `npm run dev:watch` (dev) generate manifests and compile declared LevelDB packs through `vite-plugin-compile-packs`.
- [x] `system.json` is generated from `system.json.template` via `scripts/build-system-json.mjs`; development-only packs (`macros-dev`, `dev-effects`) are included only with `--dev`.
- [x] `system.json` `packFolders[]` declares sidebar pack grouping; build fails when a `packFolders[].packs[]` entry references an unknown pack. The `"Content"` folder groups `materials`, `weapons`, `documentation`, and `POC-Actors`.
- [x] Compiled LevelDB packs are git-ignored; sources in `packs/_source/` are committed; `local.config.json` remains git-ignored; `system.json` is git-ignored (generated artifact)
- [x] `npm run validate:packs` validates source-document structure, IDs, required fields, duplicate IDs, and `_Folder.json` references. It does not validate the generated manifest against Foundry's package schema.
- [ ] **Verify manifest schema, production/development pack exposure, and existing folder round-trip** — routed to [POC 11 Task 11.31](phase-11-poc-cleanup.md).
- [ ] **Run the dev CSV macro and document the current authoring workflow** — routed to [POC 11 Task 11.32](phase-11-poc-cleanup.md).
- Transformation scripts are not part of this phase; D35E transformation tooling is deferred to [Release Phase 6](../release/phase-06-content-migration.md).
- [x] CSV skeleton template (`docs/ItemCreation.SAMPLE.csv`) exists with `name,type,slug,pack` columns; intentionally minimal — CSV is for ID generation only, not data migration
- [ ] `AUTHORING.md` documents CSV → Macro → Unpack → Edit JSON → Validate/Build, including the `_Folder.json` convention — routed to [POC 11 Task 11.32](phase-11-poc-cleanup.md).

### Gate 2 — UUID Helpers and Migration Version

UUID helpers resolve references type-safely, and documents stamp their migration version. Hash-based update detection is deferred.

> **Scope change (feat/poc-05.2-tracking)**: `origin.sourceId`/`sourceHash`/`isModified` hash tracking was deferred to post-release. Foundry's native `_stats.compendiumSource` is sufficient to identify system-managed AEs for Story 3 — it's set automatically on drag-drop import and can be set programmatically (mirrors Foundry's own region behavior pattern at foundry.mjs L76331). The `system.origin` schema was reduced to `migrationVersion` only.

- ~~`[ ]` Importing a doc from a compendium populates `origin.sourceId` + `sourceHash`~~ — **deferred to post-release** (use `_stats.compendiumSource` natively instead)
- ~~`[ ]` Modifying an imported doc flips `isModified` (current hash diverges from source hash)~~ — **deferred to post-release**
- [x] `fromCompendiumUuid<T>()`, `resolveUuids<T>()`, and `isValidUuid()` are implemented.
- [ ] Direct unit coverage for the UUID helpers is tracked in [POC 11 Task 11.34](phase-11-poc-cleanup.md).
- [x] `system.origin.migrationVersion` is auto-populated to `game.system.version` on document creation
- [x] All document DataModels carry `system.origin.migrationVersion` (via `DocumentSystemModel` base — propagates to items, AEs, actors)

### Gate 3 — Broken & Masterwork Work End-to-End

The headline POC proof case: GMs and players can apply Broken or Masterwork to a weapon and see the effect on stats.

- [x] Four Material AEs exist in `packs/_source/materials/` (broken-weapon, broken-armor, masterwork-weapon, masterwork-armor) and compile into the materials pack
- [x] `src/constants/compendiumUuids.mts` exports the four UUIDs as named constants
- ~~[ ] Creating a new weapon auto-attaches a disabled Broken AE pulled from the compendium with origin tracking stamped~~ **Deferred — decided not to auto-attach; players/GMs add Broken AE manually or via HP sync**
- [x] Reducing weapon HP to 0 → system-managed Broken AE auto-enables; restoring HP above 0 → AE auto-disables
- [x] `isBroken` reflects the live AE state: `true` when any active broken-material AE is present, `false` otherwise (no stored flag — derived each prepare cycle)
- [x] Toggling `isMasterwork` on creates the Masterwork AE from compendium; toggling off removes only the system-added one (custom Masterwork AEs are preserved)
- [x] Manually enabling/disabling either AE syncs `isBroken`/`isMasterwork` derived values on next render
- [x] Effects visibly modify weapon stats per their `bonusType` (broken / masterwork stack independently from `material`) — **verified in-game**

### Gate 4 — Documentation Pack

The production `documentation` pack is registered and contains the imported SRD journal. Separate workflow packs and stub journals were not created.

- [x] The production `documentation` pack is registered in `system.json.template` and contains the imported SRD journal.
- [ ] Final workflow documentation and repair of legacy D35E SRD links are assigned to [Release Phase 2](../release/phase-02-documentation-srd.md).

### Gate 5 — Final Smoke Test

- [ ] Verify generated manifests, pack visibility, folder round-trip, and Foundry loading in [POC 11 Task 11.31](phase-11-poc-cleanup.md).
- [x] Existing Phase 1/2 weapon-and-material behavior is covered by the current sync and E2E test suites; the material integration gaps remain tracked in POC 11 Task 11.33.

---


## 5.14 Execution Plan

This section preserves the original story decomposition. Its remaining work is superseded by the dispositions in [§5.13 Completion Checklist](#513-completion-checklist); use that checklist as the current status source.

> **Resolved decision:** JSON is the canonical source format; see §5.2.

<details>
<summary>Original implementation plan (historical)</summary>

### Story 1 — Devs ship content through the pipeline

> **User**: Developer / content author
> **Delivers**: Drop a JSON file into `packs/_source/<pack>/`, validate it, run `npm run build:dev`, and see the entry appear in Foundry's compendium sidebar. The remaining macro smoke test and authoring guide are routed in §5.13.

This is foundational — every other story rides on it. Authoring tooling (dev macro, transformation scripts, CSV templates, AUTHORING.md, TRANSFORMATION.md) lives here because devs use those tools to do *this phase's own* content authoring in Story 3 and Story 4.

```yaml
task_1a:
  name: "Directory structure + .gitignore (packs/, packs/_source/<subdirs>, root .gitignore updates)"
  routing: Flexible
  blocking: [1b, 1c, 1f, 4a]
  verify: "Directories exist for materials, weapons, feats, races, classes, macros-dev, journals; compiled LevelDB packs are git-ignored; local.config.json remains git-ignored. (system.json gitignore status — confirm per §5.4.4 decision.)"

task_1b:
  name: "Implement vite-plugin-compile-packs.ts (writeBundle hook, configResolved for dev/prod mode)"
  routing: Lead dev
  depends_on: [1a]
  blocking: [1d]
  verify: "Plugin compiles packs/_source/<pack>/ → packs/<pack>/ on vite build; honors dev vs prod mode for conditional packs (macros-dev)"

task_1c:
  name: "Extend system.json.template + scripts/build-system-json.mjs for packs (the script and template already exist — see §5.4.1; this task adds packs[] and packFolders[] to the template, expands path/system in the script, validates packFolders references, and adds a --dev flag for conditional dev packs)"
  routing: Lead dev
  depends_on: [1a]
  blocking: [1d]
  verify: "system.json.template carries the prod packs[] entries with explicit path values matching the canonical layout (§5.3); packFolders[] declares sidebar grouping (e.g. Gear, Magic, Documentation — §5.4.5); build:system-json --dev appends macros-dev + d35e-docs-workflows-dev; without --dev they are excluded; per-pack expansion fills path: packs/{name} (when absent) and system: 'srd35e'; build fails when packFolders references an unknown pack; existing local.config.json copy-out and CI mode still work; version still sourced from version.yaml"

task_1d:
  name: "Wire package.json scripts to pass dev mode (extend dev:watch, add a build:dev if needed) + vite.config.ts plugin registration"
  routing: Lead dev
  depends_on: [1b, 1c]
  blocking: [1f, 1g, 4b, 3a]
  verify: "npm run build (prod) excludes dev packs; dev:watch (or build:dev) passes --dev to build:system-json AND --mode development to vite; pack-compile plugin runs as part of vite build; output lands in <foundrySystemDir>/srd35e/ when local.config.json is set, dist/ otherwise"

task_1e: # ✅ Complete
  name: "AJV validation script (npm run validate:packs)"
  routing: Jr dev
  depends_on: [1a]
  blocking: [3b]
  verify: "validate:packs catches missing/malformed _id (not 16-char alphanumeric), missing required fields, duplicate _ids; passes on valid source JSON; recognizes _Folder.json files (requires _key starting with !folders!, type matching pack content type, valid parent folder reference or null)"

task_1f:
  name: "Dev macro: import-csv-items.json (reads CSV, creates items with Foundry-generated _ids)"
  routing: Jr dev
  depends_on: [1d]
  blocking: [3a]
  verify: "Run macro in dev world with sample CSV → items created with valid Foundry _ids and slug field; unpacking with --folders produces canonical nested JSON layout (see §5.5.4)"

task_1g: # ⛔ DEFERRED — Content Migration phase (end of release / post-release)
  name: "Transformation scripts (scripts/transform-weapons.mjs, scripts/transform-materials.mjs)"
  routing: Jr dev or Pair
  depends_on: [1d]
  note: >-
    Deferred to Content Migration phase. Content in Phase 5 is authored fresh in Foundry UI
    (Material AEs) or imported via the CSV macro skeleton-only workflow — no old D35E data
    needs transforming here. Transform scripts belong with the bulk migration effort, not
    in the POC toolchain.
  verify: "(deferred)"

task_1h: # ✅ Complete — docs/ItemCreation.SAMPLE.csv serves as the skeleton template
  name: "CSV baseline templates (skeleton only — name/slug/pack columns, no data migration)"
  routing: Flexible
  note: >-
    Intentionally minimal: CSV is a skeleton for getting Foundry-generated _ids only.
    Data is never migrated via CSV; it is populated via direct JSON editing post-unpack
    or via scripts in the Content Migration phase. docs/ItemCreation.SAMPLE.csv is the
    canonical example. No per-type files or README needed at this stage.
  verify: "docs/ItemCreation.SAMPLE.csv exists with name,type,slug,pack columns"

task_1i: # ROUTED to POC 11 Task 11.32
  name: "Verify and document AUTHORING.md workflow"
  routing: Flexible
  depends_on: [1f, 1j] # removed 1g (deferred); added 1j so the unpack workflow is proven first
  note: >-
    The manual workflow verification and current authoring guide are tracked in POC 11.
    D35E transformation documentation belongs with Release Phase 6.
  verify: "POC 11 Task 11.32 verifies the macro, unpacks sample documents, and documents CSV→Macro→Unpack→Edit JSON→Validate/Build, including the _Folder.json convention."

task_1j:
  name: "Verify manifest and folder round-trip (both packFolders and in-pack folders)"
  routing: Pair (Lead + Jr)
  depends_on: [1b, 1d, 1f]
  verify: "POC 11 Task 11.31 verifies production/development manifest exposure, Foundry pack loading, and round-tripping the in-pack folder structures currently present in source."
```

**Story 1 acceptance**: A developer can author a single sample item in `packs/_source/`, run `npm run build:dev`, and see it in the Foundry compendium sidebar. CSV-driven workflow is documented and the macro generates valid IDs.

---

### Story 2 — Documents remember where they came from

> **User**: Developer (POC scope) — the visible payoff comes in alpha races/classes when grant systems resolve UUIDs and content updates can be detected. POC value: it's the foundation Story 3 stamps onto its Broken AEs, and it unblocks alpha.1.
> **Delivers**: Documents carry `system.origin.migrationVersion`; Foundry's native `_stats.compendiumSource` identifies compendium sources where needed; UUID helpers resolve references type-safely. Hash-based update detection is deferred.

Independent of Story 1's pipeline (pure schema + helpers + lifecycle hooks), so it can run fully in parallel.

```yaml
task_2a:  # DONE (combined with 2c)
  name: "[REDUCED SCOPE] system.origin.migrationVersion on DocumentSystemModel base"
  status: complete
  note: |
    Hash tracking (sourceId/sourceHash/currentHash/isModified) deferred to post-release.
    _stats.compendiumSource is Foundry-native and sufficient for Story 3 AE identification.
    Removed old item-level origin schema (originId/originVersion/originPack) from ItemSystemModel.
    DocumentSystemModel now has: origin SchemaField { migrationVersion: StringField(nullable, stamps game.system.version at creation) }
  verify: "New document created → system.origin.migrationVersion === game.system.version."

task_2b:  # IMPLEMENTED — tests routed to POC 11 Task 11.34
  name: "src/helpers/uuid.mts (fromCompendiumUuid<T>, resolveUuids<T>, isValidUuid, error-safe variants)"
  routing: Jr dev or Pair
  blocking: [3c, 3d]
  verify: "fromCompendiumUuid resolves a real compendium doc with the typed return; batch resolveUuids handles a Map; invalid UUID returns null without throwing"

task_2c:  # DONE (combined with 2a)
  name: "Add system.origin.migrationVersion to all DataModel defineSchema() (DocumentSystemModel level)"
  status: complete
  verify: "New documents auto-populate system.origin.migrationVersion = game.system.version on creation; existing POC.1–3 docs receive the field without breaking schema validation"
```

**Story 2 acceptance (revised)**: UUID helpers resolve and reject invalid input gracefully; new docs ship with `system.origin.migrationVersion`; Story 3 uses `_stats.compendiumSource` (native Foundry) to identify system-managed AEs.

---

### Story 3 — GMs apply Broken or Masterwork to a weapon

> **User**: GM and Player
> **Delivers**: The headline POC proof. GMs can add a Broken AE manually or through HP-driven sync; Masterwork is created on demand. Effects synchronize with derived state and visibly change stats.

Depends on Story 1 (pipeline must compile materials) and Story 2 (origin stamps the auto-attached Broken AE; UUID helpers fetch the compendium source).

```yaml
task_3a:
  name: "Author 4 Material AEs in dev world (broken-weapon, broken-armor, masterwork-weapon, masterwork-armor)"
  routing: Jr dev
  depends_on: [1d, 1f]
  blocking: [3b]
  verify: "4 Material AEs exist in dev world with correct materialSubtype + bonusType ('broken' or 'masterwork') + change list; verified by exercising each in-game"

task_3b:
  name: "Unpack materials to packs/_source/materials/ + validate"
  routing: Jr dev
  depends_on: [3a, 1e]
  blocking: [3c]
  verify: "4 JSON files committed under packs/_source/materials/ with stable Foundry-generated _ids; npm run validate:packs passes"

task_3c:
  name: "src/constants/compendiumUuids.mts with named UUID constants for the 4 default materials"
  routing: Jr dev
  depends_on: [3b, 2a, 2b]
  blocking: [3d, 3e]
  verify: "Constants exported (BROKEN_WEAPON_UUID, BROKEN_ARMOR_UUID, MASTERWORK_WEAPON_UUID, MASTERWORK_ARMOR_UUID); UUIDs match the source JSON _ids exactly"

task_3d:
  name: "isBroken as derived property + Broken AE HP-driven AE sync (no auto-attach on create)"
  routing: Lead dev
  depends_on: [3c]
  blocking: [3f]
  verify: "isBroken is NOT in the schema (derived only). HP drops to 0 → system-managed Broken AE enables. HP restored → AE disables. Manually enabling/disabling Broken AE → isBroken reflects new AE state on next data-prep cycle. Note: _onUpdate HP watcher is a Phase 5 PoC placeholder; Phase 6 refactors to DocumentEventEmitter 'destroyed' event. Auto-attach on create intentionally omitted."
  # ✅ IMPLEMENTED — build clean, circular barrel-import TDZ crash fixed, verified in-game

task_3e:
  name: "Masterwork AE on-demand creation + sync (preserves custom Masterwork AEs)"
  routing: Lead dev
  depends_on: [3c]
  blocking: [3f]
  verify: "Toggle isMasterwork=true → default Masterwork AE created from compendium with origin. Toggle off → only system-added AE removed; custom Masterwork AEs survive. Custom Masterwork AE drag-in → isMasterwork auto-syncs true and default is NOT added."
  # ✅ IMPLEMENTED — masterworkAe.mts at @effects/material/logic/; isMasterwork derived at equippable layer

task_3f:
  name: "isBroken / isMasterwork toggles on item sheet UI"
  routing: Jr dev
  depends_on: [3d, 3e]
  blocking: [3g]
  verify: "Weapon sheet shows both toggles; toggling fires sync; AE list reflects state changes; effects visible in derived weapon stats"
  # ✅ IMPLEMENTED — ItemSheetIsBrokenCheckbox at physicalItem layer; ItemSheetIsMasterworkCheckbox at equippableItem layer

task_3g:
  name: "Integration tests: full Broken/Masterwork sync cycle"
  routing: Jr dev or Pair
  depends_on: [3f]
  verify: "Existing unit/E2E tests cover sync, manual AE state changes, and custom Masterwork preservation. POC 11 Task 11.33 adds the remaining integrated numeric stacking and history assertions."
  # ✅ IMPLEMENTED — tests/unit/effects/material-sync.test.mts (39 tests); weapon.model.test.mts updated (isMasterwork removed from schema assertions)
```

**Story 3 acceptance**: All four material AEs ship in the compiled materials pack. Broken can be added manually or through HP-driven sync; Masterwork is created on demand. Sync behavior and custom-AE preservation are covered by existing tests; integrated Material stacking/history coverage is tracked in POC 11 Task 11.33.

---

### Story 4 — Documentation pack

> **Disposition**: The production `documentation` pack includes the SRD journal. Five workflow stubs and separate workflow/SRD packs were not created; final workflow help and legacy link repair are routed to Release Phase 2.

Depends on Story 1 (pipeline) only. Doubles as a real second consumer of the pipeline beyond materials, which strengthens Story 1's verification.

```yaml
task_4a:
  name: "Author 5 journal stubs in packs/_source/journals/ (Material Pattern, Compendium System, Bonus Type Stacking, How to Create a Material, How to Create a Weapon)"
  routing: Flexible
  depends_on: [1a]
  verify: "5 JSON files exist with name + JournalEntry type + page content stubs; each has flags.phase=5 metadata; uses i18n keys (Phase 3 is complete) — no hardcoded English content keys"

task_4b:
  name: "Register d35e-docs-workflows (prod) and d35e-docs-workflows-dev (dev-only) in system.json.template"
  routing: Flexible
  depends_on: [1c, 4a]
  verify: "Generated system.json declares both packs in dev builds; only the prod one in prod builds; Foundry loads them on startup"

task_4c:
  name: "Import SRD reference journal (fvtt-JournalEntry-3.5-srd-working...) into d35e-srd-reference compendium with schema cleanup"
  routing: Flexible
  depends_on: [1d]
  verify: "Journal imports cleanly; D35E-specific markup removed; pages render in dev world; pack registered in system.json.template"
```

**Story 4 acceptance**: Open the dev world, see three new journal compendiums (workflows + workflows-dev + srd-reference). Stubs use i18n keys and carry `flags.phase` for future incremental updates.

---

### Final Gate — Smoke test

```yaml
task_smoke: # ROUTED to POC 11 Task 11.31
  name: "Full system load smoke test"
  routing: Lead dev
  depends_on: [3g, 4b]
  verify: "System loads in Foundry with no console warnings about missing packs or UUIDs; sidebar lists all registered packs (prod + dev variants); Phase 1/2 weapon-and-material flows still pass; both build:dev and prod build succeed and produce loadable system.json"
```

---

### Parallelization Diagram

```
STORY 1: Pipeline + Authoring         STORY 2: Origin & UUIDs
─────────────────────────────         ───────────────────────
1a: Dirs + .gitignore                  2a: Origin tracking (Lead)
1b: Vite plugin (Lead)                 2b: UUID helpers (Jr/Pair)
1c: system.json template (Lead)        2c: migration.version field (Jr)
1d: package.json wiring (Lead)
1e: AJV validation (Jr)
1f: Dev macro (Jr)               (Story 2 fully independent of Story 1 — parallel)
1g: Transform scripts (Jr/Pair)
1h: CSV templates (Flexible)
1i: AUTHORING + TRANSFORM docs (Flexible)
                │
                ├──────────────────────────────────────────┐
                ▼                                          ▼
   STORY 4: Workflow Journals          STORY 3: Broken & Masterwork
   ────────────────────────────         ───────────────────────────────
   4a: Stub journals (Flexible)         (needs Story 1 pipeline + Story 2 origin/UUID)
   4b: Register journal packs           3a: Author materials in dev world (Jr)
   4c: SRD reference import             3b: Unpack + validate (Jr)
                │                       3c: compendiumUuids constants (Jr)
                │                       3d: isBroken sync (Lead)
                │                       3e: Masterwork sync (Lead)
                │                       3f: Sheet UI toggles (Jr)
                │                       3g: Integration tests (Jr/Pair)
                │                                  │
                └──────────────────┬───────────────┘
                                   ▼
                            FINAL GATE
                            ──────────
                            Full system smoke test (Lead)
```

### What can run in parallel

- **Stories 1 and 2 are fully independent** — start both at kickoff. Lead dev splits time between 1b/1c/1d (pipeline) and 2a (origin); Jr devs take 1e/1f/1g/1h (authoring tooling) and 2b/2c (UUID + migration version)
- **Story 4 starts as soon as Story 1's `1d` lands** (need `system.json.template` and the build script), runs in parallel with Story 3
- **Story 3 unblocks once Story 1's pipeline + Story 2's origin/UUID infrastructure are in place** — its content-creation tasks (3a, 3b) are gated on the dev macro (1f) and validation (1e), and its sync logic (3d, 3e) is gated on origin (2a) + UUID helpers (2b)
- **Final gate** waits on all of Story 3 and Story 4 to land

### Routing summary

- **Lead dev**: 1b, 1c, 1d, 2a, 3d, 3e, smoke
- **Jr dev**: 1e, 1f, 2c, 3a, 3b, 3c, 3f
- **Jr dev or Pair**: 1g, 2b, 3g
- **Pair (Lead + Jr)**: 1j
- **Flexible**: 1a, 1h, 1i, 4a, 4b, 4c

### Optional prep slot folded in

There is no standalone "research" or "infrastructure setup" track. Build pipeline work *is* Story 1's deliverable; origin/UUID work *is* Story 2's deliverable. Authoring tooling lives in Story 1 because that's where it's first used to build content.

---

## 5.15 Risks & Blockers

### Hard Blockers

```yaml
risk_1:
  name: "Phase 2 Material AE behavior"
  impact: "Phase 5 material sync and stacking depend on the Material model and generated changes."
  mitigation: "Phase 2 is complete; current unit and E2E tests cover sync and related material behavior. Remaining integrated stacking/history assertions are tracked in POC 11 Task 11.33."
  status: "Resolved as a phase dependency; no Phase 2 blocker remains."

risk_2:
  name: "POC workflow journal localization"
  impact: "The original workflow-journal proposal required localized strings."
  mitigation: "Those POC stubs were not created; finalized user-facing workflow documentation is routed to Release Phase 2."
  status: "Resolved by deferral; no POC journal localization work remains."
```

### Technical Risks

```yaml
risk_3:
  name: "Foundry CLI V14 compatibility"
  impact: "Pack compile/extract behavior must match the Foundry version used by the system."
  mitigation: "The CLI is integrated into the current build and unpack scripts. Verify the generated packs load and existing folders round-trip in POC 11 Task 11.31."

risk_4:
  name: "Vite plugin hook ordering"
  impact: "writeBundle runs after Vue compilation — if source JSON is also generated during build, pack compilation may see stale files"
  mitigation: "Source JSON is committed; generated system.json is prepared before the Vite build. The current build pipeline compiles declared packs."

risk_5:
  name: "JSON vs YAML source format"
  impact: "Source format determines validation and authoring behavior."
  mitigation: "Resolved as JSON; see §5.2. YAML is not part of the current workflow."
  status: "Resolved."
```

---

**This Phase Enables**:
- Phase 11 (Races) uses grant system with compendium UUIDs
- Phase 12 (Classes) uses grant system with compendium UUIDs
- release.1 (Compendium Browser) extends with end-user features

</details>
