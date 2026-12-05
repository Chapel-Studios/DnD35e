// @vitest-environment happy-dom

import RangedAttackRollDialog from '@source/rollDialogs/RangedAttackRollDialog/RangedAttackRollDialog.vue';
import type { RangedAttackRollDialogData, RangedAttackRollDialogResult } from '@source/rollDialogs/RangedAttackRollDialog/types.mjs';
import type { RollDialogContext } from '@source/rollDialogs/RollDialog/types.mjs';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, markRaw, shallowReactive } from 'vue';

vi.mock('@settings/index.mjs', () => ({
  useSettingsStore: () => ({
    measurement: {
      convertToLocalizedDistance: (squares: number) => squares * 5,
      distanceDisplayShortLabel: 'ft',
    },
  }),
}));

afterEach(() => vi.unstubAllGlobals());

describe('RangedAttackRollDialog', () => {
  it('lets the user edit target distance', async () => {
    const format = vi.fn((_key: string, { unit }: { unit: string }) => `${unit} Target Distance`);
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format } });

    const actor = markRaw(Object.assign(Object.create(null), { name: 'Archer', img: '' })) as RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult>['data']['actor'];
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
    });
    const context: RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult> = {
      data,
      formulaContext: {},
      familiarSchema: {},
      resolve: vi.fn(),
      cancel: vi.fn(),
    };
    const wrapper = mount(RangedAttackRollDialog, {
      props: { context },
      global: {
        stubs: {
          WeaponAttackRollDialog: defineComponent({
            setup: (_, { slots }) => () => h('div', slots.default?.()),
          }),
        },
      },
    });

    try {
      const input = wrapper.get('#target-distance');
      expect(wrapper.get('label[for="target-distance"]').text()).toBe('ft Target Distance');
      expect(format).toHaveBeenCalledWith('srd35e.COMBAT.TargetDistance', { unit: 'ft' });
      expect((input.element as HTMLInputElement).value).toBe('10');
      await input.setValue('75');
      expect(data.targetDistance).toBe(75);
    } finally {
      wrapper.unmount();
    }
  });
});
