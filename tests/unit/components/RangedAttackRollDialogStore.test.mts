import { useRangedAttackRollDialogStore } from '@source/rollDialogs/RangedAttackRollDialog/RangedAttackRollDialogStore.mjs';
import type { RangedAttackRollDialogData, RangedAttackRollDialogResult } from '@source/rollDialogs/RangedAttackRollDialog/types.mjs';
import type { RollDialogContext } from '@source/rollDialogs/RollDialog/types.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markRaw, shallowReactive } from 'vue';

vi.mock('@settings/index.mjs', () => ({
  useSettingsStore: () => ({
    measurement: {
      convertToLocalizedDistance: (squares: number) => squares * 5,
    },
  }),
}));

afterEach(() => vi.unstubAllGlobals());

describe('ranged attack roll dialog distance', () => {
  it('updates the range penalty as the target distance changes and returns the chosen distance', () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key } });
    vi.stubGlobal('foundry', { utils: { deepClone: (value: unknown) => structuredClone(value) } });

    const actor = markRaw(Object.assign(Object.create(null), { name: 'Archer', img: '' })) as RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult>['data']['actor'];
    const resolve = vi.fn();
    const data = shallowReactive<RangedAttackRollDialogData>({
      actor,
      title: 'Ranged Attack',
      rollMode: 'publicroll',
      target: null,
      attackRoll: {
        label: 'Attack',
        immutableModifiersByHand: { mainHand: [], offHand: [], bothHands: [] },
      },
      damageRoll: {
        label: 'Damage',
        immutableModifiersByHand: { mainHand: [], offHand: [], bothHands: [] },
      },
      combatModifierToggles: [],
      wieldedHand: 'mainHand',
      handBab: { mainHand: 1, offHand: 1, bothHands: 1 },
      targetDistance: 10,
      rangeIncrement: 20,
      maxRange: 10,
      warnings: ['Unmeasured range', 'Other warning'],
    });
    const context: RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult> = {
      data,
      formulaContext: {},
      familiarSchema: {},
      resolve,
      cancel: vi.fn(),
    };

    const store = useRangedAttackRollDialogStore(context);
    expect(store.attackRoll.modifiers.value).toEqual([]);

    store.ranged.targetDistance.value = 101;
    expect(store.attackRoll.modifiers.value).toEqual([{
      id: 'rangePenalty',
      label: 'srd35e.WEAPON.ACTIONS.rangePenalty',
      value: -2,
    }]);

    store.actions.roll();
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      targetDistance: 101,
      attackModifiers: [expect.objectContaining({ id: 'rangePenalty', value: -2 })],
      warnings: ['Unmeasured range', 'Other warning'],
    }));

    store.ranged.targetDistance.value = 1000;
    expect(store.app.warnings.value).toEqual(['Unmeasured range', 'Other warning']);
    store.ranged.targetDistance.value = 1001;
    expect(store.attackRoll.modifiers.value).toEqual([expect.objectContaining({ id: 'rangePenalty', value: -20 })]);
    expect(store.app.warnings.value).toEqual([
      'Unmeasured range', 'Other warning', 'srd35e.WEAPON.ACTIONS.outOfRange',
    ]);
    store.actions.roll();
    expect(resolve).toHaveBeenLastCalledWith(expect.objectContaining({
      targetDistance: 1001,
      warnings: ['Unmeasured range', 'Other warning', 'srd35e.WEAPON.ACTIONS.outOfRange'],
    }));

    data.warnings = ['Unmeasured range', 'srd35e.WEAPON.ACTIONS.outOfRange'];
    store.ranged.targetDistance.value = 1000;
    expect(store.app.warnings.value).toEqual(['Unmeasured range']);
    store.actions.roll();
    expect(resolve).toHaveBeenLastCalledWith(expect.objectContaining({
      targetDistance: 1000,
      warnings: ['Unmeasured range'],
    }));
  });

  it('returns a snapshot of the selected ammo option', () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key } });
    vi.stubGlobal('foundry', { utils: { deepClone: (value: unknown) => structuredClone(value) } });

    const actor = markRaw(Object.assign(Object.create(null), { name: 'Archer', img: '' })) as RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult>['data']['actor'];
    const resolve = vi.fn();
    const data = shallowReactive<RangedAttackRollDialogData>({
      actor,
      title: 'Ranged Attack',
      rollMode: 'publicroll',
      target: null,
      attackRoll: {
        label: 'Attack',
        immutableModifiersByHand: { mainHand: [], offHand: [], bothHands: [] },
      },
      damageRoll: {
        label: 'Damage',
        immutableModifiersByHand: { mainHand: [], offHand: [], bothHands: [] },
      },
      combatModifierToggles: [],
      wieldedHand: 'mainHand',
      handBab: { mainHand: 1, offHand: 1, bothHands: 1 },
      ammo: 'Item.arrows',
      ammoOptions: [{ itemUuid: 'Item.arrows', name: 'Fire Arrows', quantity: 20 }],
    });
    const context: RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult> = {
      data,
      formulaContext: {},
      familiarSchema: {},
      resolve,
      cancel: vi.fn(),
    };

    useRangedAttackRollDialogStore(context).actions.roll();

    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      ammo: 'Item.arrows',
      selectedAmmo: { itemUuid: 'Item.arrows', name: 'Fire Arrows' },
    }));
  });
});
