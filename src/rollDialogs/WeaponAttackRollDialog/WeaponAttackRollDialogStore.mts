import type { WieldedHand } from '@constants/equipmentSlots.mjs';
import { canUserSeeActorName } from '@documents/token/logic/tokenNameVisibility.mjs';
import type { RollModifier } from '@source/dice/types.mjs';
import { computed, type ComputedRef,reactive, ref, type WritableComputedRef } from 'vue';

import { type RollDialogStore,type RollDialogStoreActions,type RollDialogStoreApp,useRollDialogStore } from '../RollDialog/RollDialogStore.mjs';
import type { RollBreakdownStore } from '../RollDialog/types.mjs';
import { useRollBreakdown } from '../RollDialog/useRollBreakdown.mjs';
import type { WeaponAttackModifierToggle, WeaponAttackRollDialogContext, WeaponAttackRollDialogResult } from './types.mjs';

function useWeaponAttackRollDialogStore(
  context: WeaponAttackRollDialogContext,
  getAdditionalAttackModifiers: () => RollModifier[] = () => []
) {
  const base = useRollDialogStore(context);
  const hand = ref(context.data.wieldedHand);
  const toggles = reactive<WeaponAttackModifierToggle[]>(context.data.combatModifierToggles.map(toggle => ({ ...toggle })));
  const wieldMode = computed({
    get: () => hand.value,
    set: (value: WieldedHand) => { hand.value = value; },
  });
  const toggleModifiers = computed(() => toggles.map(toggle => toggle.createRollModifiers(toggle.checked, hand.value)));
  const attackRoll = useRollBreakdown(context, () => ({
    ...context.data.attackRoll,
    immutableModifiers: context.data.attackRoll.immutableModifiersByHand[hand.value],
  }), () => [
    ...toggleModifiers.value.flatMap(mod => mod.attackModifiers),
    ...getAdditionalAttackModifiers(),
  ],
  game.i18n.localize('srd35e.ROLL.AttackSituationalModifier'));
  const damageRoll = useRollBreakdown(context, () => ({
    ...context.data.damageRoll,
    immutableModifiers: context.data.damageRoll.immutableModifiersByHand[hand.value],
  }), () => toggleModifiers.value.flatMap(mod => mod.damageModifiers),
  game.i18n.localize('srd35e.ROLL.DamageSituationalModifier'));

  const target: WeaponAttackRollDialogStoreTarget = {
    documents: computed(() => context.data.target ?? []),
    image: computed(() => context.data.target?.[0]?.img ?? ''),
    name: computed(() => {
      const actor = context.data.target?.[0];
      if (!actor) return '';
      const token = context.data.targetToken;
      return canUserSeeActorName(actor, game.user, token?.document)
        ? token?.name ?? actor.token?.name ?? actor.name
        : game.i18n.localize('srd35e.ROLL.HiddenName');
    }),
  };

  const getResult = (): WeaponAttackRollDialogResult => ({
    rollMode: base.app.rollMode.value,
    wieldMode: hand.value,
    attackModifiers: foundry.utils.deepClone(attackRoll.modifiers.value),
    damageModifiers: foundry.utils.deepClone(damageRoll.modifiers.value),
    combatModifiers: toggles.map(({ id, checked }) => ({ id, checked })),
  });

  return {
    ...base,
    target,
    attackRoll,
    damageRoll,
    app: {
      ...base.app,
      wieldMode,
      handBab: computed(() => context.data.handBab),
      attackTypeModifiers: computed(() => toggles.filter(mod => mod.group === 'attackType')),
      combatStatusModifiers: computed(() => toggles.filter(mod => mod.group === 'combatStatus')),
    },
    toggles,
    actions: {
      ...base.actions,
      getResult,
      updateToggle: (mod: WeaponAttackModifierToggle, checked: boolean) => { mod.checked = checked; },
      roll: () => context.resolve(getResult()),
    },
  };
}

type WeaponAttackRollDialogStoreTarget = {
  documents: ComputedRef<Actor[]>;
  image: ComputedRef<string>;
  name: ComputedRef<string>;
};

type WeaponAttackRollDialogStoreApp = RollDialogStoreApp & {
  wieldMode: WritableComputedRef<WieldedHand, WieldedHand>;
  handBab: ComputedRef<Record<WieldedHand, number>>;
  attackTypeModifiers: ComputedRef<WeaponAttackModifierToggle[]>;
  combatStatusModifiers: ComputedRef<WeaponAttackModifierToggle[]>;
};

type WeaponAttackRollDialogStoreActions = RollDialogStoreActions & {
  roll: () => void;
  getResult: () => WeaponAttackRollDialogResult;
  updateToggle: (mod: WeaponAttackModifierToggle, checked: boolean) => void;
};

interface WeaponAttackRollDialogStore extends RollDialogStore {
  target: WeaponAttackRollDialogStoreTarget;
  attackRoll: RollBreakdownStore;
  damageRoll: RollBreakdownStore;
  app: WeaponAttackRollDialogStoreApp;
  toggles: WeaponAttackModifierToggle[];
  actions: WeaponAttackRollDialogStoreActions;
}

export type { WeaponAttackRollDialogStore };
export { useWeaponAttackRollDialogStore };
