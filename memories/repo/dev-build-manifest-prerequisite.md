# Development asset build manifest prerequisite

**Verified**: 2026-12-02 against `package.json`, `scripts/build-system-json.mjs`, and `cleanOutputDir` in `vite.config.ts`.
**Pattern**: Before running a direct `npx vite build --mode development` after a production build, run `npm run build:system-json:dev`. The dev manifest includes `_dev` packs; the production manifest strips them. `cleanOutputDir` uses the current `system.json` pack list to prune stale pack directories, so a dev build with a production manifest can remove development-only packs such as `dev-effects` and `macros-dev`.
**Prevention**: Use `npm run build:dev` for the full workflow; it generates the dev manifest before invoking Vite. If invoking Vite directly, explicitly generate the dev manifest first.
**Related**: `package.json` scripts `build:system-json:dev` and `build:dev`; `scripts/build-system-json.mjs`; `vite.config.ts`, `cleanOutputDir`.
