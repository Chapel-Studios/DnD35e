// @vitest-environment happy-dom

import BottomHudBar from '@documents/token/hud/components/BottomHudBar.vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

describe('HUD weapon attacks visibility', () => {
  it.each([true, false])('renders weapon controls only when allowed=%s', (allowed) => {
    const wrapper = mount(BottomHudBar, {
      props: {
        canShowWeaponAttacks: allowed,
        canShowCombatManeuvers: true,
        canShowAoOAttacks: false,
        weaponActions: [{ itemId: 'weapon', actionId: 'attack', label: 'Attack', img: '', enabled: false }],
        combatManeuvers: [],
        aooActions: [],
      },
    });
    expect(wrapper.find('button[data-palette="weaponAttacks"]').exists()).toBe(allowed);
    expect(wrapper.find('[data-action="attackAction"]').exists()).toBe(allowed);
    expect(wrapper.find('button[data-palette="combatManeuvers"]').exists()).toBe(true);
    if (allowed) expect(wrapper.get('[data-action="attackAction"]').classes()).toContain('disabled');
    wrapper.unmount();
  });

  it.each([true, false])('renders maneuver controls only when allowed=%s', (allowed) => {
    const wrapper = mount(BottomHudBar, {
      props: {
        canShowWeaponAttacks: true,
        canShowCombatManeuvers: allowed,
        canShowAoOAttacks: false,
        weaponActions: [],
        combatManeuvers: [{ id: 'totalDefense', label: 'Total Defense', enabled: false }],
        aooActions: [],
      },
    });
    expect(wrapper.find('button[data-palette="combatManeuvers"]').exists()).toBe(allowed);
    expect(wrapper.find('[data-action="combatManeuver"]').exists()).toBe(allowed);
    expect(wrapper.find('button[data-palette="weaponAttacks"]').exists()).toBe(true);
    if (allowed) expect(wrapper.get('[data-action="combatManeuver"]').classes()).toContain('disabled');
    wrapper.unmount();
  });
});

describe('HUD AoO attacks visibility', () => {
  it.each([true, false])('renders AoO controls only when allowed=%s', (allowed) => {
    const wrapper = mount(BottomHudBar, {
      props: {
        canShowWeaponAttacks: false,
        canShowCombatManeuvers: false,
        canShowAoOAttacks: allowed,
        weaponActions: [],
        combatManeuvers: [],
        aooActions: [{ itemId: 'weapon', actionId: 'attack', label: 'Attack', img: '', enabled: false }],
      },
    });
    expect(wrapper.find('button[data-palette="aooAttacks"]').exists()).toBe(allowed);
    expect(wrapper.find('[data-action="aooAttackAction"]').exists()).toBe(allowed);
    if (allowed) expect(wrapper.get('[data-action="aooAttackAction"]').classes()).toContain('disabled');
    wrapper.unmount();
  });
});
