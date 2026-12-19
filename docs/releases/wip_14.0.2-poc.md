# POC 14.0.2 — Ammunition Tracking and Combat Improvements

This proof-of-concept update continues basic combat support. The system
remains an early, incomplete build for testing and feedback.

## What's changed

- Ammunition is now tracked per party and can be recovered after a fight,
  with configurable recovery chances, recovery cards with Undo from the
  combat tracker, and a world setting to disable ammunition tracking
  entirely.
- Quick-drawing a quiver's ammunition is now a free action, matching other
  quick-draw item retrieval, and containers can enforce a quantity-aware
  item limit, shown on the container sheet.
- Melee attacks now auto-detect flanking: the +2 bonus is pre-checked when an
  ally is already positioned on the opposite side or corner of the target,
  and stays manually overridable.
- Threatened and flanking squares are now shown as small corner icon badges
  (configurable to any corner or the center) instead of a solid color
  overlay, and a square can show both at once.
- Fixed a bug where a plain `npm run build` could wipe its entire output folder,
  including locally installed packs and macros, before rebuilding. It still
  writes directly into your configured Foundry installation as intended; use
  `npm run build:dist` for a fully isolated build.

## Installation

Requires Foundry VTT **v14**: minimum **14.354**, verified **14.365** in the
system manifest.

In Foundry's system installer, use:

```text
https://github.com/Chapel-Studios/DnD35e/releases/download/v14.0.2/system.json
```

Alternatively, download `srd35e-dist-v14.0.2.zip` from the GitHub release and
extract it into `systems/srd35e/` within your Foundry user data directory
(typically `Data/systems/srd35e/`). The `system.json` file must be directly
inside that folder.

This versioned manifest is not an automatic update channel. The system is not
listed in the Foundry package directory.

## Important limitations

- Mechanics, content, and sheet features are incomplete.
- Secret and masked information has known unfinished behavior; do not rely on
  it to protect sensitive information from players in this build.
- Use a separate test world and keep backups of existing worlds. This is not a
  migration-ready replacement for the current D35E system.

For the initial feature overview and licensing information, see the
[14.0.0 release notes](14.0.0-poc.md). Report bugs and share feedback using
the [GitHub issue forms](https://github.com/Chapel-Studios/DnD35e/issues/new/choose).
Do not post license keys, passwords, or private world data.
