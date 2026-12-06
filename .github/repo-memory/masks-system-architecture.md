# Masks System Architecture

**Verified**: Phase 2, Track 10 (implementation + build verified)
**Pattern**: Runtime `_masks` dictionary built from Secret AE MASK changes, checked in `getViewAwareFieldValue`
**Applies to**: Item identification, unidentified view display, Secret Active Effects

## Data Flow

```
Secret AE (type: 'secret')
  └─ MASK changes (type: 'mask', key: 'system.hp.value', value: '???')
       │
       ▼
ItemSrd35e._buildMasks()          ← called in prepareDerivedData(), before _prepareDerivedItemData()
  │ Filters: active Secret AEs only
  │ Sorts: highest priority first
  │ First-write-wins per field path
  │
  ▼
ItemSrd35e._masks = { 'system.hp.value': '???' }   ← runtime-only, rebuilt every prep cycle
       │
       ▼
DocumentSheetStore.getViewAwareFieldValue(path)
  │ In play mode:
  │   1. Check _masks[path] → return masked value if present
  │   2. Fall through to effective value resolution
  │ In true mode:
  │   Skip _masks and return unmasked effective values
  │ In Edit mode:
  │   GM: read source without checking masks
  │   Non-GM: check masks, then read derived data
```

## Key Design Decisions

1. **_masks is runtime-only** — Not persisted. Rebuilt from Secret AEs every `prepareBaseData()` → `prepareDerivedData()` cycle. Reset in `prepareBaseData()`.

2. **MASK changes skip stacking** — `applyActiveEffects()` has an explicit `continue` for MASK type changes. They define display values, not computed values.

3. **Highest priority wins** — When multiple Secrets mask the same field, the one with highest `priority` on its first change takes precedence (sorted descending, first-write-wins).

4. **Masks checked first in play mode** — In `getViewAwareFieldValue`, `_masks` is checked before any other lookup in play mode. This allows Secret AEs to override any field's display value.
5. **Non-GM Edit mode also checks masks** — Edit mode is not universally unmasked: non-GM edits check masks before reading derived data, so player edits do not reveal GM truth. This mask check also remains enabled when a caller passes `getFromSource = true`; the mode decision is defined in [`resolveViewAwareFieldPlan`](../../src/documents/document/sheet/viewAwareFieldPlan.mts).

## Mask-Aware Writes for Indexed Fields

Mode-aware reads alone are not sufficient when a custom field callback writes to a masked field: the callback must also preserve the view-aware write route. Weapon action fields use `WeaponStore.documentActions.updateViewAwareActionField(actionId, field, value)` for this purpose. It serializes the operation with action-array mutations, resolves the stable action ID to its current numeric index when the queued operation starts, rejects an action that was deleted, and routes non-GM writes to a masked path through `getViewAwareFieldUpdater(path)`. Ordinary writes go through `updateActionNow` by stable ID (and mark the action as user-edited), rather than persisting a potentially stale numeric path.

Whole-array action authoring is source-based: each queued mutation reads the current `document._source.system.actions` through `getSourceActions()` when that mutation starts, and builds its update from that source array—not from prepared `document.system.actions`. This prevents prepared values, including Active Effect contributions, from being baked into persisted action source. Update callbacks receive `WeaponAction['_source']`; `WeaponSystemSource.actions` is source-shaped, while `WeaponSystemData.actions` contains runtime models. The masked owner-field route remains the exception: it uses the shared view-aware updater at the action's current prepared numeric path.

## Access Pattern

```typescript
// In DocumentSheetStore — cast needed since _masks is item/actor-specific and not available on AE
const masks = (document.value as unknown as { _masks?: Record<string, unknown> })._masks;
if (masks && fieldPath in masks) {
  return masks[fieldPath] as T;
}
```

## What _masks Does NOT Do

- Does not affect `_source` data (read-only display layer)
- Does not participate in Active Effect stacking/resolution
- Does not affect GM Edit mode or True mode; masks are bypassed there. Masks do apply in Play mode for any user and in non-GM Edit mode, including when `getFromSource` is requested (see [`resolveViewAwareFieldPlan`](../../src/documents/document/sheet/viewAwareFieldPlan.mts)).
- Does not persist — no database writes
- Top-level item `name` and `img` also need mask propagation for player-visible play mode. `ItemSrd35e` projects `_masks.name` / `_masks.img` through document accessors so sidebar and menu consumers see masked values without mutating persisted source data.
- Name masking is canonicalized onto `system.nameFormula` at runtime. Whether a Secret masks `name`, `system.nameFormula`, or its subfields, `ItemSrd35e` synthesizes a masked `FormulaData` view plus a masked top-level `name`, so display-name consumers stay aligned with the system's formula-based naming model.



## Related

- `src/documents/items/baseItem/ItemSrd35e.mts` — `_buildMasks()`, `_masks` property
- `src/documents/document/sheet/DocumentSheetStore.mts` — `getViewAwareFieldValue()` masks check
- `src/documents/activeEffects/secret/` — Secret AE type that carries MASK changes
- `foundry-type-augmentation.md` — How MASK type is registered in the type system
- `srd35e-naming-convention.md` — Why const is `SRD35E_CHANGE_TYPE.MASK` not `SYSTEM_CHANGE_TYPE.MASK`
