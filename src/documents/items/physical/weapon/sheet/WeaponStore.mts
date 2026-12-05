import type { Size } from '@constants/sizes.mjs';
import { SIZE_REACH } from '@constants/sizes.mjs';
import type { UseDocumentStoreOptions } from '@documents/document/sheet/DocumentSheetStore.mjs';
import type { ActiveEffectSystemSourceSrd35e } from '@effects/baseActiveEffect/data/ActiveEffectSystemData.mjs';
import { EFFECT_CHANGE_TARGET } from '@effects/baseActiveEffect/data/constants.mjs';
import type { ActionEditorStore, ActionEditorStoreCreatorParams } from '@items/baseItem/actions/ActionEditorStore.mjs';
import { useActionEditorStoreCreator } from '@items/baseItem/actions/ActionEditorStore.mjs';
import type { ActionChainLinkModel } from '@items/baseItem/actions/ActionSourceData.mjs';
import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { WeaponActionTypeSelectOptions } from '@items/baseItem/actions/constants.mjs';
import type { WeaponAction } from '@items/baseItem/actions/types.mjs';
import type { ItemDocumentActions, ItemDocumentGetters, ItemSheetStoreUtils } from '@items/baseItem/index.mjs';
import type { EquippableDocumentStore } from '@items/physical/equippableItem/index.mjs';
import { useEquippableItemStore } from '@items/physical/equippableItem/index.mjs';
import type {
  EquippableItemActions, EquippableItemGetters, EquippableItemStoreUtils } from '@items/physical/equippableItem/sheet/EquippableItemStore.mjs';
import { physicalItemEffectsTab } from '@items/physical/physicalItem/sheet/tabs/index.mjs';
import { WEAPON_SUBTYPE_LOCALIZED, WEAPON_TYPE_LOCALIZED } from '@items/physical/weapon/data/constants.mjs';
import type { Weapon, WeaponSource } from '@items/physical/weapon/index.mjs';
import type { VueApplicationContext } from '@vueApps/VueAppTypes.mjs';
import type { ComputedRef, Ref } from 'vue';
import { computed } from 'vue';

import { weaponActionsTab, weaponDetailsTab } from './tabs/index.mjs';

const useWeaponStore = (context: VueApplicationContext<Weapon>, options: UseDocumentStoreOptions = {}): WeaponStore => {
  const equippableStore = useEquippableItemStore<Weapon>(context, {
    defaultTabs: [weaponDetailsTab, weaponActionsTab, physicalItemEffectsTab],
    defaultActiveTab: 'details',
    renderModeStore: options.renderModeStore,
  });
  const document = equippableStore._storeUtils.document;
  let pendingActionMutation: Promise<void> = Promise.resolve();

  const queueActionMutation = (mutation: () => Promise<boolean>): Promise<boolean> => {
    const operation = pendingActionMutation.then(mutation);
    pendingActionMutation = operation.then(() => {}, () => {});
    return operation;
  };

  const addAction = (actionType: WeaponAction['type']): Promise<boolean> => queueActionMutation(async () => {
    const newAction: Record<string, unknown> = {
      _id: foundry.utils.randomID(),
      type: actionType,
      isSystemCreated: false,
      isTopLevel: true,
    };
    if (actionType === ACTION_TYPE.MELEE) {
      const baseReach = SIZE_REACH[document.value.actor?.system.size as Size] ?? 1;
      newAction.reachLength = baseReach * 2;
    }

    return await equippableStore._storeUtils.updateDocument({
      system: { actions: [...document.value.system.actions, newAction as unknown as WeaponAction] },
    }, { diff: false });
  });

  const deleteActionNow = async (actionId: string): Promise<boolean> => {
    const actions = document.value.system.actions;
    if (!actions.some((action) => action._id === actionId)) return false;

    const idsToRemove = new Set<string>();
    const collectDescendants = (id: string): void => {
      if (idsToRemove.has(id)) return;
      idsToRemove.add(id);
      const action = actions.find((candidate) => candidate._id === id);
      for (const link of action?.chain ?? []) {
        collectDescendants(link.actionId);
      }
    };
    collectDescendants(actionId);

    const updatedActions = actions
      .filter((action) => !idsToRemove.has(action._id))
      .map((action) => {
        const chain = action.chain.filter((link) => !idsToRemove.has(link.actionId));
        return chain.length === action.chain.length
          ? action
          : { ...action, isSystemCreated: false, chain };
      });
    const newIndices = new Map(updatedActions.map((action, index) => [action._id, index]));
    const effectUpdates = [];
    for (const effect of document.value.effects) {
      const source = effect.toObject().system as ActiveEffectSystemSourceSrd35e;
      let changed = false;
      const changes = source.changes.flatMap((change) => {
        if (change.target !== EFFECT_CHANGE_TARGET.ITEM) return [change];
        const match = /^system\.actions\.(\d+)(?=\.|$)/.exec(change.key);
        if (!match) return [change];
        const action = actions[Number(match[1])];
        if (!action) return [change];
        const newIndex = newIndices.get(action._id);
        if (newIndex === undefined) {
          changed = true;
          return [];
        }
        const key = `system.actions.${newIndex}${change.key.slice(match[0].length)}`;
        if (key === change.key) return [change];
        changed = true;
        return [{ ...change, key }];
      });
      if (changed) effectUpdates.push({ _id: effect.id, system: { changes } });
    }

    // Embedded effect updates and array compaction must persist together.
    return await equippableStore._storeUtils.updateDocument({
      system: { actions: updatedActions },
      ...(effectUpdates.length ? { effects: effectUpdates } : {}),
    }, { diff: false });
  };
  const deleteAction = (actionId: string): Promise<boolean> => queueActionMutation(() => deleteActionNow(actionId));
  
  const documentGetters = {
    ...equippableStore.documentGetters,
    isBaseWeaponType: computed(() => equippableStore.documentGetters.getViewAwareFieldValue<boolean>('system.isBaseWeaponType')),
    weaponType: computed(() => game.i18n.localize(WEAPON_TYPE_LOCALIZED[document.value.system.weaponType])),
    weaponSubtype: computed(() => game.i18n.localize(WEAPON_SUBTYPE_LOCALIZED[document.value.system.weaponSubtype])),
    topLevelActions: computed(() => document.value.system.actions.filter((action) => action.isTopLevel)),
    getAction: (actionId: string) => document.value.system.actions.find((action) => action._id === actionId),
  };

  // "Add to chain" only ever creates a brand-new, dedicated sub-action (never links to an
  // already-existing one) — keeps this authoring step free of cycle-detection concerns.
  const addChainLink = (parentActionId: string, subActionType: WeaponAction['type']): Promise<boolean> => queueActionMutation(async () => {
    const actions = document.value.system.actions;
    const parentIndex = actions.findIndex((action) => action._id === parentActionId);
    if (parentIndex === -1) return false;

    const newSubActionId = foundry.utils.randomID();
    const newSubAction = {
      _id: newSubActionId,
      type: subActionType,
      // name: game.i18n.localize('srd35e.WEAPON.ACTIONS.NewSubActionName'),
      isSystemCreated: false,
      isTopLevel: false,
    };
    const updatedParent = {
      ...actions[parentIndex],
      isSystemCreated: false,
      chain: [
        ...actions[parentIndex].chain,
        { trigger: 'onSuccess', actionId: newSubActionId },
      ],
    };
    const updatedActions = actions.map((action, index) => (index === parentIndex ? updatedParent : action));
    updatedActions.push(newSubAction as unknown as WeaponAction);
    return await equippableStore._storeUtils.updateDocument({ system: { actions: updatedActions } }, { diff: false });
  });

  // Chain sub-actions are dedicated entries, so removing their link deletes the
  // referenced action and its descendants as well.
  const removeChainLink = async (parentActionId: string, linkActionId: string): Promise<boolean> => {
    const actions = document.value.system.actions;
    const parentIndex = actions.findIndex((action) => action._id === parentActionId);
    if (parentIndex === -1) return false;
    const link = actions[parentIndex].chain
      .find((link: ActionChainLinkModel) => link.actionId === linkActionId);
    if (!link) return false;
    return await deleteActionNow(link.actionId);
  };

  const updateActionNow = async (actionId: string, update: (action: WeaponAction) => Partial<WeaponAction>) => {
    const actions = document.value.system.actions;
    if (!actions.some((action) => action._id === actionId)) {
      console.warn(`Cannot update action ${actionId}: it no longer exists.`);
      return false;
    }
    const updatedActions = actions.map((action) => (action._id === actionId ? { ...action, ...update(action) } : action));
    return await equippableStore._storeUtils
      .updateDocument({ system: { actions: updatedActions } }, { diff: false });
  };
  const updateAction = (actionId: string, update: (action: WeaponAction) => Partial<WeaponAction>, remove?: boolean): Promise<boolean> =>
    queueActionMutation(() => remove ? deleteActionNow(actionId) : updateActionNow(actionId, update));

  const updateViewAwareActionField = (actionId: string, field: string, value: unknown): Promise<boolean> => queueActionMutation(async () => {
    const actionIndex = document.value.system.actions.findIndex((action) => action._id === actionId);
    if (actionIndex < 0) {
      console.warn(`Cannot update action ${actionId}: it no longer exists.`);
      return false;
    }
    const path = `system.actions.${actionIndex}.${field}`;
    if (!game.user.isGM && path in document.value._masks) {
      return await equippableStore.documentActions.getViewAwareFieldUpdater(path)(value);
    }
    return await updateActionNow(actionId, (action) => ({
      ...action,
      isSystemCreated: false,
      [field]: value,
    }));
  });

  const updateLink = (actionId: string, link: ActionChainLinkModel, remove?: boolean): Promise<boolean> => queueActionMutation(async () => {
    const topLevelAction: WeaponAction | undefined = document.value.system.actions.find((action) => action._id === actionId);
    if (!topLevelAction) return false;
    if (remove) {
      return await removeChainLink(actionId, link.actionId);
    }
    if (!topLevelAction.chain.some((currentLink) => currentLink.actionId === link.actionId)) {
      console.warn(`Cannot update action link ${link.actionId}: it no longer exists in action ${actionId}.`);
      return false;
    }
    return await updateActionNow(actionId, (action) => ({
      isSystemCreated: false,
      chain: [
        ...action.chain.filter(l => l.actionId !== link.actionId),
        link,
      ],
    }));
  });
  
  const documentActions = {
    ...equippableStore.documentActions,
    addAction,
    deleteAction,
    updateAction,
    updateViewAwareActionField,
    updateLink,
  };

  const actionEditorStoreParams: ActionEditorStoreCreatorParams<WeaponAction> = {
    actions: computed(() => document.value.system.actions),
    // `Weapon#_source` is typed via the generic `ItemSrd35e` base (lacks `.actions`); cast
    // through the real `WeaponSource` shape — see `ActionEditorStoreParams.sourceAction` doc.
    sourceActions: computed(() => ((document.value._source as unknown as WeaponSource).system.actions ?? []) as unknown as Record<string, unknown>[]),
    actionTypeOptions: WeaponActionTypeSelectOptions,
    updateAction,
    deleteAction,
    updateLink,
    addChainLink,
  };
  const createActionEditorStore = useActionEditorStoreCreator(actionEditorStoreParams);

  const _storeUtils = {
    ...equippableStore._storeUtils,
    createActionEditorStore,
  };

  const store: WeaponStore = {
    ...equippableStore,
    documentGetters,
    documentActions,
    _storeUtils,
  };

  if (options.registerGlobally ?? true) {
    game.srd35e.stores[document.value.documentName][context.document.uuid] = store;
  }

  return store;
};

interface WeaponGetters extends EquippableItemGetters {
  weaponType: ComputedRef<string>;
  weaponSubtype: ComputedRef<string>;
  topLevelActions: ComputedRef<WeaponAction[]>;
  isBaseWeaponType: ComputedRef<boolean>;
}

interface WeaponActions extends EquippableItemActions {
  addAction: (actionType: WeaponAction['type']) => Promise<boolean>;
  deleteAction: (actionId: string) => Promise<boolean>;
  updateAction: (actionId: string, update: (action: WeaponAction) => Partial<WeaponAction>, remove?: boolean) => Promise<boolean>;
  updateViewAwareActionField: (actionId: string, field: string, value: unknown) => Promise<boolean>;
  updateLink: (actionId: string, link: ActionChainLinkModel, remove?: boolean) => Promise<boolean>;
}

interface WeaponUtils extends EquippableItemStoreUtils {
  createActionEditorStore: (actionId: string, link?: Ref<ActionChainLinkModel>, chainOwnerActionId?: string) => ActionEditorStore;
}

type WeaponStore = EquippableDocumentStore<Weapon> & {
  documentGetters: WeaponGetters & ItemDocumentGetters;
  documentActions: WeaponActions & ItemDocumentActions<Weapon>;
  _storeUtils: WeaponUtils & ItemSheetStoreUtils<Weapon>;
};

export { useWeaponStore };
export type { WeaponGetters, WeaponStore };
