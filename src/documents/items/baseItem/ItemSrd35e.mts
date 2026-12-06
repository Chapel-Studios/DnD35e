import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import type { DeepPartial, DocumentConstructionContext } from '@common/_types.mjs';
import type { DatabaseCreateCallbackOptions, DatabaseCreateOperation, DatabaseUpdateOperation } from '@common/abstract/_types.mjs';
import type EmbeddedCollection from '@common/abstract/embedded-collection.mjs';
import type { DocumentUpdateCallbackOptions } from '@documents/document/DocumentSrd35e.mjs';
import { DocumentLifeCycle } from '@documents/document/events/DocumentLifeCycle.mjs';
import type { DocumentSheetStore } from '@documents/document/index.mjs';
import type { NameFormulaDocument } from '@documents/document/logic/index.mjs';
import { ensureNameFormulaOnCreate, getDisplayName } from '@documents/document/logic/index.mjs';
import type { PreparationWarning, PreparationWarningHost } from '@documents/document/preparationWarnings.mjs';
import { pushPreparationWarningToHosts } from '@documents/document/preparationWarnings.mjs';
import type { ActiveEffectSrd35e } from '@effects/baseActiveEffect/ActiveEffectSrd35e.mjs';
import type { EffectChangeDataSrd35e } from '@effects/baseActiveEffect/data/ActiveEffectSystemData.mjs';
import {
  EFFECT_CHANGE_TARGET,
  EFFECT_CHANGE_TYPE,
  FINAL_EFFECT_CHANGE_PHASE,
  INITIAL_EFFECT_CHANGE_PHASE,
  POST_EFFECT_CHANGE_PHASE,
  SYSTEM_CHANGE_TYPE,
} from '@effects/baseActiveEffect/data/constants.mjs';
import type { ResolvedEffectChange } from '@effects/baseActiveEffect/logic/applyStackedChanges.mjs';
import { applyStackedActiveEffectChanges } from '@effects/baseActiveEffect/logic/applyStackedChanges.mjs';
import { evaluateChangeCondition } from '@effects/baseActiveEffect/logic/evaluateChangeCondition.mjs';
import { KEY_RESOLUTION_FAILED, resolveActiveEffectChangeKey } from '@effects/baseActiveEffect/logic/resolveChangeKey.mjs';
import { getEffectContexts, resolveActiveEffectChange, resolveMaskedActiveEffectChangeValue } from '@effects/baseActiveEffect/logic/resolveChangeValue.mjs';
import type { ACTIVE_EFFECTS_SRD35E } from '@effects/effectTypes.mjs';
import { secretEffectType } from '@effects/secret/secretEffectType.mjs';
import type { FormulaDataSource } from '@helpers/formulae/FormulaData.mjs';
import { FormulaData } from '@helpers/formulae/FormulaData.mjs';
import { expandChangeTargetGroups } from '@helpers/formulae/index.mjs';
import { LogHelper } from '@helpers/LogHelper.mjs';
import type { Override } from '@helpers/stacking.mjs';
import type { ItemType } from '@items/index.mjs';
import { ITEM_TYPES_LOCALIZED } from '@items/itemTypes.mjs';
import { type ContainerCopyOptions, containmentError, prepareContainerContents } from '@items/physical/container/logic/containerContents.mjs';

import type { ItemSheetStore, ItemSystemData, ItemSystemSource } from './index.mjs';

type FormulaLikeSource = {
  formula?: unknown;
  resolvedValue?: unknown;
  expectedType?: unknown;
};

type ItemSourceSrd35e<TItemType extends ItemType = ItemType> = foundry.documents.ItemSource<TItemType, ItemSystemSource>;

// srd35e type-fix: fixed non-null 'Actor' type argument (instead of TParent/this or a
// dropped/defaulted argument) breaks circular assignability when checking subclasses
// (e.g. this class's own subtypes) against foundry.documents.Item, while still satisfying
// EmbeddedCollection's requirement that embedded elements have a non-null parent.
class ItemSrd35e<TItemType extends ItemType = ItemType, TParent extends ActorSrd35e = ActorSrd35e> extends foundry.documents.Item<foundry.documents.Actor> {
  constructor(source: PreCreate<ItemSourceSrd35e<TItemType>>, context?: DocumentConstructionContext<TParent>) {
    super(source, context);
    this._completedActiveEffectPhases = new Set();
  }
  declare readonly effects: EmbeddedCollection<ACTIVE_EFFECTS_SRD35E>;
  declare type: TItemType;
  declare system: ItemSystemData;
  declare _source: ItemSourceSrd35e<TItemType>;

  static override async createDocuments<TDocument extends foundry.abstract.Document> (
    this: ConstructorOf<TDocument>,
    data: (TDocument | DeepPartial<TDocument['_source']>)[] = [],
    operation: Partial<DatabaseCreateOperation<TDocument['parent']>> & ContainerCopyOptions = {}
  ): Promise<TDocument[]> {
    const sources = data.map(source => source instanceof foundry.abstract.Document
      ? source.toObject()
      : source) as Record<string, unknown>[];
    const prepared = await prepareContainerContents(sources, operation);
    if (prepared === undefined) return super.createDocuments<TDocument>(data, operation);
    if (prepared === null) return [];
    const created = await super.createDocuments<TDocument>(
      prepared.sources as DeepPartial<TDocument['_source']>[],
      { ...operation, keepId: true }
    );
    if (created.length !== prepared.sources.length) {
      await super.deleteDocuments<TDocument>(created.map(document => document.id!), {
        parent: operation.parent, pack: operation.pack,
      });
      containmentError('incompleteCopy');
    }
    const rootIds = new Set(prepared.sources.slice(0, prepared.rootCount).map(source => source._id));
    return created.filter(document => rootIds.has(document.id));
  }

  static override async updateDocuments<TDocument extends foundry.abstract.Document> (
    this: ConstructorOf<TDocument>,
    updates: Record<string, unknown>[] = [],
    operation: Partial<DatabaseUpdateOperation<TDocument['parent']>> = {}
  ): Promise<TDocument[]> {
    // Foundry's directory import replacement bypasses createDocuments.
    const isImport = !!operation.pack || updates.some(source =>
      typeof foundry.utils.getProperty(source, '_stats.compendiumSource') === 'string');
    if (!isImport || operation.diff !== false || operation.recursive !== false) {
      return super.updateDocuments<TDocument>(updates, operation);
    }
    const prepared = await prepareContainerContents(updates, { ...operation, keepId: true });
    if (prepared === undefined) return super.updateDocuments<TDocument>(updates, operation);
    if (prepared === null) return [];
    const roots = prepared.sources.slice(0, prepared.rootCount);
    const originals = await Promise.all(roots.map(async source => {
      const uuid = operation.parent
        ? `${operation.parent.uuid}.Item.${source._id}`
        : operation.pack
          ? `Compendium.${operation.pack}.Item.${source._id}`
          : `Item.${source._id}`;
      const existing = await fromUuid(uuid);
      if (!existing) containmentError('missingContents', { uuid });
      return existing.toObject() as Record<string, unknown>;
    }));
    const contents = prepared.sources.slice(prepared.rootCount);
    const created = await super.createDocuments<TDocument>(
      contents as DeepPartial<TDocument['_source']>[],
      { parent: operation.parent, pack: operation.pack, keepId: true, renderSheet: false }
    );
    let attemptedReplacement = false;
    try {
      if (created.length !== contents.length) containmentError('incompleteCopy');
      attemptedReplacement = true;
      const replaced = await super.updateDocuments<TDocument>(roots, operation);
      if (replaced.length !== prepared.rootCount) containmentError('incompleteCopy');
      return replaced;
    } catch (error) {
      if (attemptedReplacement) {
        try {
          await super.updateDocuments<TDocument>(originals, { ...operation, noHook: true });
        } catch (rollbackError) {
          const message = game.i18n.localize('srd35e.CONTAINER.warnings.rollbackFailed');
          ui.notifications.error(message);
          // Keep the new contents when restoration fails; the destination may still reference them.
          throw new AggregateError([error, rollbackError], message);
        }
      }
      // Only these newly-created contents are ours to remove; never delete old references.
      await super.deleteDocuments<TDocument>(created.map(document => document.id!), {
        parent: operation.parent, pack: operation.pack,
      });
      throw error;
    }
  }

  override get actor(): TParent {
    return this.parent as TParent;
  }

  /** Life Cycle */
  static readonly LifeCycle = {
    // This sadly doesn't properly inherit this from the Mixin
    ...DocumentLifeCycle,
  } as const;

  protected override async _preCreate(
    updateData: DeepPartial<this['_source']>,
    options: DatabaseCreateCallbackOptions,
    user: foundry.documents.BaseUser
  ): Promise<boolean> {
    const precreateResult = await super._preCreate(updateData, options, user);
    if (precreateResult === false) return false;

    await ensureNameFormulaOnCreate(this as unknown as NameFormulaDocument);
    return true;
  } 

  protected override async _onUpdate(
    data: Record<string, unknown>,
    options: DocumentUpdateCallbackOptions,
    userId: string
  ): Promise<void> {
    super._onUpdate(data, options, userId);
    
    // ensure sheetstore updates
    if (game.srd35e?.stores?.[this.documentName]?.[this.uuid]) {
      (game.srd35e.stores[this.documentName]?.[this.uuid] as ItemSheetStore<any>)
        ?._storeUtils.refreshDocument?.(this);
    }

    // ensure parent sheetstore updates if this is an embedded item
    if (this.parent && game.srd35e?.stores?.[this.parent.documentName]?.[this.parent.uuid]) {
      (game.srd35e.stores[this.parent.documentName]?.[this.parent.uuid] as DocumentSheetStore<any>)
        ?._storeUtils.refreshDocument?.(this.parent);
    }
  }

  // Active Effect Implementation from actor.mjs on version 14.354, since items don't have their own applyActiveEffects method,
  // but they do have active effects that need to be applied to themselves when prepareEmbeddedDocuments is called
  // Example:
  // {
  //    "system.ability": {
  //      fieldPath: string;
  //      value: unknown;
  //      effectName: string;
  //      type: EffectChangeType;
  //      bonusType?: BonusType;
  //      stackResult?: StackResult;
  //      stackReason?: string;
  //    }[];
  // }
  //
  // All fields below are `declare` (no runtime initializer): core's `DataModel` constructor
  // calls `_initialize()` -> `prepareData()` -> `prepareBaseData()` (which populates these)
  // synchronously *inside* the `super()` chain. A real class-field initializer on this
  // subclass would reinitialize to its default *after* `super()` returns under
  // `useDefineForClassFields`, wiping out whatever `prepareBaseData()` just computed.
  declare effectOverrides: Record<string, Override[]>;

  declare _completedActiveEffectPhases: Set<string>;

  /** Runtime masks dictionary built from active Secret AE MASK changes. Keyed by field path. */
  declare _masks: Record<string, unknown>;

  /**
   * Non-blocking diagnostics collected during this prep cycle (broken formulas, etc.).
   * Reset every `prepareBaseData()` — see `preparationWarnings.mts`.
   */
  declare _preparationWarnings: PreparationWarning[];

  private get _maskedNameFormula (): FormulaDataSource | null {
    const directMask = this._masks['system.nameFormula'] as FormulaLikeSource | undefined;
    if (directMask && typeof directMask === 'object') {
      const formula = typeof directMask.formula === 'string' ? directMask.formula : null;
      const resolvedValue = typeof directMask.resolvedValue === 'string' || typeof directMask.resolvedValue === 'number'
        ? String(directMask.resolvedValue)
        : null;
      if (formula !== null || resolvedValue !== null) {
        const effectiveText = resolvedValue ?? formula ?? '';
        return FormulaData.toSource(formula ?? effectiveText, {
          resolvedValue: effectiveText,
          expectedType: 'string',
        });
      }
    }

    const formulaMask = typeof this._masks['system.nameFormula.formula'] === 'string'
      ? this._masks['system.nameFormula.formula']
      : null;
    const resolvedMask = typeof this._masks['system.nameFormula.resolvedValue'] === 'string'
      ? this._masks['system.nameFormula.resolvedValue']
      : null;
    const nameMask = typeof this._masks.name === 'string'
      ? this._masks.name
      : null;

    const effectiveText = resolvedMask ?? formulaMask ?? nameMask;
    if (!effectiveText) return null;

    return FormulaData.toSource(formulaMask ?? effectiveText, {
      resolvedValue: resolvedMask ?? effectiveText,
      expectedType: 'string',
    });
  }

  private _normalizeSpecialMasks (): void {
    const maskedNameFormula = this._maskedNameFormula;
    if (!maskedNameFormula) return;

    this._masks['system.nameFormula'] = maskedNameFormula;
    this._masks['system.nameFormula.formula'] = maskedNameFormula.formula;
    this._masks['system.nameFormula.resolvedValue'] = maskedNameFormula.resolvedValue;
    this._masks.name = maskedNameFormula.resolvedValue ?? maskedNameFormula.formula;
  }

  private _getMaskedTopLevelField<T extends string> (fieldPath: 'name' | 'img', rawValue: T, fallbackValue: T): T {
    const identifiableState = this as unknown as { isIdentified?: boolean };
    const baseValue = rawValue ?? fallbackValue;
    if (identifiableState.isIdentified !== false) {
      return baseValue;
    }

    const maskedValue = this._masks?.[fieldPath];
    if (maskedValue === undefined || maskedValue === null) {
      return baseValue;
    }

    return typeof maskedValue === 'string' ? maskedValue as T : baseValue;
  }

  override prepareBaseData (): void {
    super.prepareBaseData();
    this._completedActiveEffectPhases = new Set();
    this.effectOverrides = {};
    this._masks = {};
    this._preparationWarnings = [];

    // `name` AE overrides are redirected onto `system.nameFormula.formula`
    // (see `remapNameKeyForItem()`) since `name` itself is a read-only getter with no
    // writable backing field. Unlike computed derived fields, `nameFormula.formula` is
    // a persisted, user-authored value that nothing else recomputes each cycle - reset
    // it to the true source value here so a self-referential override formula (e.g. one
    // that reads `#self.name`/`#weapon.name`) always resolves against a stable baseline
    // instead of compounding onto its own already-mutated output every time this item's
    // derived data is re-prepared within a session (see the "Lucky Lucky Lucky..."
    // name-accumulation bug).
    const sourceFormula = this._source.system?.nameFormula?.formula;
    if (this.system?.nameFormula && sourceFormula !== undefined) {
      this.system.nameFormula.formula = sourceFormula;
    }
  }

  /**
   * @sealed Do not override - manages initial active effect application.
   */
  override prepareEmbeddedDocuments (): void {
    super.prepareEmbeddedDocuments();
    this.applyActiveEffects(INITIAL_EFFECT_CHANGE_PHASE);
  }

  /**
   * @sealed Do not override - manages final active effect application.
   * Override {@link _prepareDerivedItemData} instead.
   */
  override prepareDerivedData (): void {
    super.prepareDerivedData();
    this._buildMasks();
    this._prepareDerivedItemData();
    this.applyActiveEffects(FINAL_EFFECT_CHANGE_PHASE);
    this.applyActiveEffects(POST_EFFECT_CHANGE_PHASE);
    // Resolve any FormulaFields whose AE changes only settle after the phases above (e.g.
    // weapon attack actions' Group Change Target `attackFormula`/`damageFormula` changes,
    // which apply in the 'final' phase) — see `DocumentSystemModel.resolveDeferredFormulaFields()`.
    (this.system as unknown as { resolveDeferredFormulaFields(): void }).resolveDeferredFormulaFields();
  }

  /**
   * Build the _masks dictionary from active Secret AE MASK changes.
   * Per-change priority resolution: highest priority wins per field path.
   */
  private _buildMasks (): void {
    this._masks = {};
    const maskCandidates: Array<{ key: string; value: unknown; priority: number }> = [];
    for (const effect of this.effects) {
      if (effect.type !== secretEffectType || !effect.active) continue;
      for (const change of effect.system.changes) {
        if (change.type !== SYSTEM_CHANGE_TYPE.MASK) continue;
        if (!change.key) continue;
        maskCandidates.push({
          key: change.key,
          value: resolveMaskedActiveEffectChangeValue(effect, change),
          priority: change.priority ?? 0,
        });
      }
    }
    // Sort descending by priority — highest priority first
    maskCandidates.sort((a, b) => b.priority - a.priority);
    for (const { key, value } of maskCandidates) {
      if (key in this._masks) continue;
      this._masks[key] = value;
    }
    this._normalizeSpecialMasks();
  }

  /** Override this in subclasses for derived data calculations that should run before final active effects. */
  protected _prepareDerivedItemData (): void {
    // Base implementation - empty, subclasses override
  }

  /**
   * Get all ActiveEffects that have item-targeted changes.
   * Effects can have both item and actor targeted changes - we yield any effect
   * that has at least one item-targeted change.
   */
  *allApplicableEffects() {
    for (const effect of this.effects) {
      if (effect.hasItemChanges) yield effect as ActiveEffectSrd35e;
    }
  }

  /**
   * Live, actor-targeted changes this item contributes with no backing ActiveEffect
   * document at all - e.g. carried-weight (`PhysicalItem`) or equipped-status
   * (`EquippableItem`) contributions. Recomputed fresh from this item's own current
   * system data on every call (called from `ActorSrd35e.applyActiveEffects()` each
   * preparation cycle) - never persisted, so there is no document to create, toggle, or
   * delete, and therefore no create/delete churn, no ID, and no race to guard against.
   * Base implementation returns none; overridden by subclasses that need this.
   */
  getContributedActorChanges(_phase: string): EffectChangeDataSrd35e[] {
    return [];
  }

  /**
   * Apply active effects to this item for the given phase.
   * 
   * Implementation from actor.mjs on version 14.354, since items don't have their own
   * applyActiveEffects method, but they do have active effects that need to be applied
   * to themselves when prepareEmbeddedDocuments is called.
   * 
   * @sealed Do not override - core active effect application logic.
   * @param phase - The effect application phase ('initial', 'final', or 'post')
   */
  applyActiveEffects(phase: string) {
    const ActiveEffect = foundry.documents.ActiveEffect;
    if ( !(phase in ActiveEffect.CHANGE_PHASES) ) {
      // TODO: incorporate Hooks.onError pattern into LogHelper for consistency with Foundry error surfacing
      // Currently using LogHelper.error() directly to avoid hook dependency in type definitions
      // Also, does that throw the error?
      // const error = new Error(`"${phase}" is not a registered ActiveEffect application phase.`);
      // Hooks.onError("Actor#applyActiveEffects", error, {log: "error"});
      LogHelper.error(`ActiveEffect application phase "${phase}" is not a registered phase.`);
      return;
    }
    if ( this._completedActiveEffectPhases.has(phase) ) {
      // const error = new Error(`ActiveEffect application phase "${phase}" has already completed and cannot be run again in this Actor's data-preparation cycle.`);
      // Hooks.onError("Actor#applyActiveEffects", error, {log: "error"});
      LogHelper.error(`ActiveEffect application phase "${phase}" has already completed and cannot be run again in this Actor's data-preparation cycle.`);
      return;
    }
    this._completedActiveEffectPhases.add(phase);

    type AppliedItemEffectChange = ResolvedEffectChange;
    const changes: AppliedItemEffectChange[] = [];
    for ( const effect of this.allApplicableEffects() ) {
      if ( !effect.active ) continue;
      for ( const change of effect.system.changes ) {
        // default to actor for compatibility with vanilla ActiveEffect change data structure
        const changeTarget = change.target ?? EFFECT_CHANGE_TARGET.ACTOR;
        if (
          // Only apply item-targeted changes
          (
            !change.key 
            || (change.phase !== phase) 
            || (changeTarget !== EFFECT_CHANGE_TARGET.ITEM)
          )
          // MASK changes are not applied via stacking — they define masked values read at prep time
          || (change.type === SYSTEM_CHANGE_TYPE.MASK)
        ) continue;
        if ( change.condition ) {
          const { contextMap } = getEffectContexts(effect, change);
          if ( !evaluateChangeCondition(change, contextMap, this, effect) ) continue;
        }
        // A malformed change (bad key/formula) must never abort the rest of data prep —
        // that would leave this item unable to construct at all, so no sheet could ever
        // open to let the user fix it. Any unexpected throw here (beyond the designed
        // KEY_RESOLUTION_FAILED/null-return failure paths, which already record their own
        // warning) is caught and recorded as a warning too, then this one change is skipped.
        try {
          const resolvedKey = resolveActiveEffectChangeKey(effect, change, this);
          if (resolvedKey === KEY_RESOLUTION_FAILED) continue;
          const changeWithResolvedKey = resolvedKey === change.key ? change : { ...change, key: resolvedKey };
          const resolvedChange = resolveActiveEffectChange(effect, changeWithResolvedKey, this);
          if (!resolvedChange) continue; // value formula failed to resolve — skip, warning already recorded
          const copy = foundry.utils.deepClone(resolvedChange) as unknown as AppliedItemEffectChange;
          copy.effect = effect;
          copy.type ??= EFFECT_CHANGE_TYPE.ADD;
          copy.priority ??= 0;
          copy.label ??= effect.system.label ?? effect.name;
          changes.push(copy);
        } catch (err) {
          console.error(`ItemSrd35e#applyActiveEffects: unexpected error applying change "${change.key}"`, err);
          pushPreparationWarningToHosts(
            [this as unknown as PreparationWarningHost, effect as unknown as PreparationWarningHost],
            change.key,
            `Unexpected error applying this change: ${err instanceof Error ? err.message : String(err)}`,
            'error'
          );
        }
      }
      // Not sure how statuses should interact with item active effects, since they don't have tokens,
      // but we'll keep this here for now in case we want to add some sort of status effect functionality to items in the future.
      // if ( phase === 'initial' ) {
      //   for ( const statusId of effect.statuses ) this.statuses.add(statusId);
      // }
    }
    changes.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));

    // Expand any Group Change Target keys (poc §7.7, e.g. "#item.meleeWeaponAttacks.attackDamage")
    // into their concrete per-action field paths before stacking — mirrors
    // `ActorSrd35e.applyActiveEffects()`'s wiring. Non-group keys pass through unchanged. Named
    // by `EFFECT_CHANGE_TARGET.ITEM` so a group declares which context it needs rather than
    // relying on an implicit "the host".
    const expandedChanges = expandChangeTargetGroups(changes, { [EFFECT_CHANGE_TARGET.ITEM]: this });

    // Resolve bonus-type stacking and apply the winners, recording Override
    // history for every field touched (shared with ActorSrd35e.applyActiveEffects).
    applyStackedActiveEffectChanges(this, expandedChanges);
  }
  
  get localizedType (): string {
    return ITEM_TYPES_LOCALIZED[this.type] ??
      'srd35e.COMMON.Item';
  }

  override get name (): string {
    const fallbackName = this._source?.name ?? '';
    return getDisplayName(fallbackName, this.system, this);
  }

  override get img (): foundry.documents.Item['img'] {
    const fallbackImg = super.img;
    return this._getMaskedTopLevelField('img', super.img, fallbackImg);
  }

  get _displayName (): string {
    const fallbackName = this._source?.name ?? '';
    return getDisplayName(fallbackName, this.system, this);
  }

  get displayName (): string {
    return this._displayName;
  }
}

const ItemProxySrd35e = new Proxy(ItemSrd35e, {
  construct (
    _target,
    args: [source: PreCreate<ItemSourceSrd35e>, context?: DocumentConstructionContext<ActorSrd35e>]
  ) {
    const [source] = args;
    const type = source?.type;
    const ItemClass = CONFIG.srd35e.item.documentClasses[type] as unknown as typeof ItemSrd35e;
    // const ItemClass: typeof ItemSrd35e = CONFIG.Srd35e.item.documentClasses[type];
    if (!ItemClass) {
      LogHelper.error(`Item type ${type} does not exist or is not properly supported for ItemProxySrd35e`);
    }
    return new ItemClass(...args);
  },
});

export { ItemProxySrd35e,ItemSrd35e };

export type { ItemSourceSrd35e };
