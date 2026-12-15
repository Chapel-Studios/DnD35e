import type { DocumentConstructionContext } from '@common/_types.mjs';
import { requestBonusItemReservation } from '@documents/combat/bonusRoundItems.mjs';
import { getActiveBonusRound } from '@documents/combat/bonusRoundStore.mjs';
import type { DocumentUpdateCallbackOptions, DocumentUpdateOptions } from '@documents/document/DocumentSrd35e.mjs';
import { DocumentMixin } from '@documents/document/DocumentSrd35e.mjs';
import type { IdentifiableDocumentSourceProps } from '@documents/identifiable/IdentifiableDocument.mjs';
import { IdentifiableDocumentMixin } from '@documents/identifiable/IdentifiableDocument.mjs';
import type { EffectChangeDataSrd35e } from '@effects/baseActiveEffect/data/ActiveEffectSystemData.mjs';
import { INITIAL_EFFECT_CHANGE_PHASE } from '@effects/baseActiveEffect/data/constants.mjs';
import { containmentProjectionFlag } from '@effects/containment/containmentEffectType.mjs';
import { hasContainmentContributionChanges, syncContainmentAe } from '@effects/containment/logic/containmentAe.mjs';
import { multiplyCurrency } from '@fields/currency/logic/mathOperations.mjs';
import type { ItemSourceSrd35e,ItemSrd35e } from '@items/baseItem/index.mjs';
import { ItemSrd35e as ItemSrd35eClass } from '@items/baseItem/ItemSrd35e.mjs';
import type { ItemType } from '@items/index.mjs';
import { containerItemType } from '@items/itemTypes.mjs';

import type { Container } from '../container/Container.mjs';
import { validateContainerInsertion } from '../container/logic/containerContents.mjs';
import type { EquippedItemEvent } from '../equippableItem/events/equipped.mjs';
import type { PhysicalItemSystemData, PhysicalItemSystemSource } from './data/PhysicalItemSystemData.mjs';
import { registerPhysicalItemEventChecks } from './events/index.mjs';
import { getItemActionBudget } from './events/itemActionBudget.mjs';
import { PhysicalItemLifeCycle } from './events/PhysicalItemLifeCycle.mjs';
import { registerPhysicalItemEvents } from './events/registerPhysicalItemEvents.mjs';
import type { StowedItemEvent } from './events/stowed.mjs';

type PhysicalItemSourceProps = {
  system: PhysicalItemSystemSource;
};

type PhysicalItemSource<TItemType extends ItemType = ItemType> =
  Omit<ItemSourceSrd35e<TItemType>, 'system'>
    & IdentifiableDocumentSourceProps
    & PhysicalItemSourceProps;

// ─── Pre-composed mixin base ────────────────────────────────────────────────
/** ItemSrd35e → DocumentMixin → IdentifiableDocumentMixin */
const IdentifiableItemBase = IdentifiableDocumentMixin(DocumentMixin(ItemSrd35eClass));

// ─── Abstract class layer ───────────────────────────────────────────────────

/**
 * Abstract base for all physical (tangible) items.
 * Sits on top of the identifiable mixin chain and provides default
 * formula context builders that concrete subclasses can override.
 */
abstract class PhysicalItem extends IdentifiableItemBase {
  constructor(source: PreCreate<PhysicalItemSource>, context?: DocumentConstructionContext<null>) {
    super(source as any, context as any);

    registerPhysicalItemEventChecks(this);

    // syncContainmentAe() is otherwise only refreshed from _onUpdate() (contribution or
    // container assignment changes). Newly created items would never get their containment
    // contribution AE built until an unrelated later edit - so build it once here too.
    // (Carried-weight contribution no longer needs any such bootstrap at all - it's
    // computed live every preparation cycle by `getContributedActorChanges()`, not
    // persisted anywhere.)
    this.events.once(PhysicalItem.LifeCycle.created, () => {
      void this._onPhysicalItemCreated();
    });
  }

  private async _onPhysicalItemCreated(): Promise<void> {
    if (this.system.containerUuid) {
      const targetContainer = await foundry.utils.fromUuid(this.system.containerUuid) as Container;
      await syncContainmentAe(this, targetContainer);
    }
  }

  declare system: PhysicalItemSystemData;

  // ─── Lifecycle ─────────────────────────────────────────────
  static override readonly LifeCycle = {
    ...IdentifiableItemBase.LifeCycle,
    ...PhysicalItemLifeCycle,
  } as const;

  protected override async _preUpdate(
    updateData: Record<string, unknown>, options: DocumentUpdateOptions, user: foundry.documents.BaseUser
  ): Promise<boolean | void> {
    const result = await super._preUpdate(updateData, options, user);
    if (result === false) return false;
    const updatedQuantity = foundry.utils.getProperty(updateData, 'system.quantity');
    const hasContainerUpdate = foundry.utils.hasProperty(updateData, 'system.containerUuid');
    const containerUuid = hasContainerUpdate
      ? foundry.utils.getProperty(updateData, 'system.containerUuid')
      : this.system.containerUuid;
    if ((typeof updatedQuantity === 'number' || hasContainerUpdate) && containerUuid) {
      if (typeof containerUuid !== 'string') throw new Error('Cannot validate item count: invalid container UUID.');
      const container = await foundry.utils.fromUuid<Container>(containerUuid);
      if (!container || container.documentName !== 'Item' || container.type !== containerItemType) {
        throw new Error(`Cannot validate item count: container ${containerUuid} is unavailable.`);
      }
      if (hasContainerUpdate && containerUuid !== this.system.containerUuid && !options.updateMetadata?.containmentSync) {
        const projectedUpdate = foundry.utils.deepClone(updateData);
        // Containment effects on a temporary clone must not subscribe to live items.
        foundry.utils.setProperty(projectedUpdate, `flags.srd35e.${containmentProjectionFlag}`, true);
        const candidate = this.clone(projectedUpdate, { keepId: true });
        await validateContainerInsertion(candidate, containerUuid);
        if (!container.canAddItemToContents(candidate)) return false;
      } else {
        const quantity = typeof updatedQuantity === 'number' ? updatedQuantity : this.system.quantity;
        if (!container.canAcceptItemCount(this, Math.max(quantity, 0))) return false;
      }
    }

    const combat = game.combat;
    const actor = this.actor;
    if (!combat?.started || !actor || !getActiveBonusRound(combat)
      || !combat.getCombatantsByActor(actor.id).some(combatant => combatant.actor?.uuid === actor.uuid)) return;
    const events = (options.updateMetadata?.pendingEvents ?? []).filter(event =>
      ['itemEquipped', 'itemUnequipped', 'itemStowed', 'itemRetrieved'].includes(event.event)
      && !event.payload?.isUndo);
    if (!events.length) return;
    const scope = getItemActionBudget(actor);
    if (!scope?.bonusRoundId) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.NotCurrentParticipant'));
      return false;
    }
    const actionEvents = events.filter(event => !event.payload?.isQuickDraw);
    try {
      for (const event of actionEvents) {
        if (event.event === 'itemEquipped' || event.event === 'itemUnequipped') {
          const payload = (event as EquippedItemEvent).payload;
          payload.bonusItemAction = await requestBonusItemReservation(scope.combatant.id, this.uuid, {
            kind: 'equip', priorSlotIds: payload.priorSlotIds, slotIds: payload.slotIds,
          });
        } else {
          const payload = (event as StowedItemEvent).payload;
          payload.bonusItemAction = await requestBonusItemReservation(scope.combatant.id, this.uuid, {
            kind: 'stow', priorContainerUuid: payload.priorContainerUuid, containerUuid: payload.containerUuid,
          });
        }
      }
    } catch (error) {
      console.error('srd35e | Could not authorize bonus item action', error);
      ui.notifications.error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ItemAuthorizationFailed'));
      return false;
    }
  }

  /**
   * Weight/value contributed by carried items must apply in the 'initial' phase (not
   * 'final') - the Creature's encumbrance tier is computed during `prepareDerivedData()`,
   * which runs between the 'initial' and 'final' phases. Applying these changes any
   * later would leave `carriedWeight` (and therefore `tier`) one cycle stale, and would
   * make it impossible for tier-based Active Effects (e.g. encumbrance penalties) to
   * react to the current pass's tier during 'final'.
   */
  protected _buildPhysicalChanges(): EffectChangeDataSrd35e[] {
    const results: EffectChangeDataSrd35e[] = [];
    const pushChange = (key: string, value: number): void => {
      results.push({
        key,
        target: 'actor',
        isSystem: true,
        type: 'add',
        phase: INITIAL_EFFECT_CHANGE_PHASE,
        value,
        priority: 20,
      });
    };

    const contributedQuantity = Math.max(this.system.quantity ?? 0, 0);
    const contributedValue = multiplyCurrency(this.system.price, contributedQuantity);

    if (contributedValue.srdEquivalent > 0) {
      pushChange('system.inventoryValue', contributedValue.srdEquivalent);
    }
    
    const contributedWeight = this.system.weight ?? 0;
    const totalWeight = contributedWeight * contributedQuantity;

    if (totalWeight > 0 && this.system.isCarried) {
      pushChange('system.encumbrance.carriedWeight', totalWeight);
    }


    return results;
  }

  /**
   * Live actor-targeted changes this item contributes while carried - see
   * `ItemSrd35e.getContributedActorChanges()`. Computed fresh from current isCarried/
   * weight/quantity/price/containerUuid state every call; nothing is persisted, so there
   * is no AE document to create, toggle, or delete for this, and no churn/ID/race to
   * worry about. At this time we don't transfer props while in a container - that is
   * handled separately, by containment's own item-to-container AE.
   */
  override getContributedActorChanges(phase: string): EffectChangeDataSrd35e[] {
    if (this.system.containerUuid) return [];
    return this._buildPhysicalChanges().filter((change) => change.phase === phase);
  }

  /**
   * Keeps this item's contribution AE on its container bag in sync whenever
   * the container assignment, weight, quantity, price, or container currency settings change.
   */
  protected override async _onUpdate (
    changed: Record<string, unknown>,
    options: DocumentUpdateCallbackOptions,
    userId: string
  ): Promise<void> {
    await super._onUpdate(changed, options, userId);

    const changedSystem = changed.system as Partial<PhysicalItemSystemData> | undefined;
    if (!changedSystem) return;

    // containment logic
    const hasContainerChanged = 'containerUuid' in changedSystem;
    const containerAlreadyExists = !!this.system.containerUuid;
    const hasKeyValueChanged = hasContainmentContributionChanges(this.type, changed);

    if (hasContainerChanged && (options.updateMetadata?.containmentSync || userId !== game.user?.id)) return;
    if (hasContainerChanged) {
      const event = options.updateMetadata?.pendingEvents?.find(
        event => event.event === 'itemStowed' || event.event === 'itemRetrieved'
      ) as StowedItemEvent | undefined;
      if (!event) throw new Error(`Cannot reconcile container change for ${this.uuid} without its previous container.`);
      const target = this.system.containerUuid
        ? await foundry.utils.fromUuid<Container>(this.system.containerUuid)
        : null;
      if (this.system.containerUuid && !target) throw new Error(`Container ${this.system.containerUuid} is unavailable.`);
      await syncContainmentAe(this, target, false, event.payload.priorContainerUuid);
      return;
    }

    if (
      hasKeyValueChanged && containerAlreadyExists
    ) {
      const containerUuid = this.system.containerUuid;
      const targetContainer = containerUuid
        ? await foundry.utils.fromUuid(containerUuid) as Container
        : null;
        
      await syncContainmentAe(this, targetContainer);
    }
  }
}

registerPhysicalItemEvents();

type PhysicalItemLike = ItemSrd35e<ItemType> & PhysicalItem;

export {
  IdentifiableItemBase,
  PhysicalItem,
};

export type {
  PhysicalItemLike,
  PhysicalItemSource,
  PhysicalItemSourceProps,
};
