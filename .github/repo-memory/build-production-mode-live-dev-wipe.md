# A bare `npm run build` could wipe the live Foundry dev install

**Verified**: Fixed and verified via an isolated A/B snapshot (fake `local.config.json` target) in session; confirmed the pre-fix `vite.config.ts` deleted marker files in `packs/`/`macros/`, the post-fix version did not.
**Pattern**: `vite.config.ts`'s `cleanOutputDir` plugin used to hard-wipe (`fs.emptyDir(buildOutDir)`) the entire output directory for `mode === 'production' || mode === 'dist'`. But `buildOutDir` only redirects to the isolated repo-local `dist/` when `mode === 'dist'` — `production` mode (same as `development`) still targets the **live Foundry install** whenever `local.config.json` is configured. A bare `npm run build` therefore nuked the whole live `srd35e` system directory (packs, macros, everything), then rebuilt from the production manifest — which excludes `_dev` packs (`macros-dev`, `dev-effects`), so they never came back.
**Applies to**: `vite.config.ts`'s `cleanOutputDir`; any one-off `npm run build` invocation on a machine with `local.config.json` set.
**Why it matters**: Running plain `npm run build` (not `build:dev`, not `build:dist`) against a configured local dev Foundry install could silently and irrecoverably delete dev-only compendium data.
**Fix**: The destructive full-wipe path is now gated on `mode === 'dist'` only. One-shot `production` builds take the same protective path as `development` (preserve `packs/`/`macros/`, best-effort prune only packs absent from the *current* `system.json` manifest). Pruning dev-only packs under a production manifest is still expected (that's the manifest working as intended) — only the destructive full-directory wipe was wrong.
**Verification rule for agents**: Never run `npm run build` (bare) or `npm run build:dev` directly against a repo with a real `local.config.json` to "verify a build is clean" — use an isolated `git archive` snapshot (no `local.config.json`, or a fake one pointing at a throwaway directory) and `npm run build:dist`/`npm run build` there instead. This mirrors the prior `build-ebusy-pack-lock.md` guidance but for a destructive-rather-than-benign failure mode.

## Related
- [build-ebusy-pack-lock.md](../../memories/repo/build-ebusy-pack-lock.md) — a different, benign build-vs-live-Foundry interaction (locked LevelDB files)
- [dev-build-manifest-prerequisite.md](../../memories/repo/dev-build-manifest-prerequisite.md) — the manifest/prune interaction this fix relies on staying correct
- `tests/unit/build/cleanOutputDir.test.mts` — covers watch/one-shot × development/production/dist combinations
