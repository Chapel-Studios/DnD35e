// @vitest-environment happy-dom

import CombatTrackerApp from '@documents/combat/combatTracker/CombatTrackerApp.vue';
import type { CombatTrackerContext, CombatTrackerTurn } from '@documents/combat/combatTrackerTypes.mjs';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

function context(isGM: boolean): CombatTrackerContext {
  return {
    isGM, hasCombat: true, hasRecoverableAmmo: false, recoveringAmmo: false, combatName: 'Combat', combatRound: 3, combatTurnsLength: 0,
    combats: [{ id: 'combat', name: 'Combat', label: 1, active: true }],
    control: false, css: '', currentIndex: 1, displayCycle: false,
    initiativeIcon: { icon: '', hover: '' }, nextId: undefined, previousId: undefined,
    turns: [], bonusTurns: [], hasDecimals: false, pendingBonusRounds: [], pendingBonusOperations: [],
    bonusRound: {
      id: 'sequence', resumesParent: false, revision: 4, round: 1, total: 2, awaitingEnd: false,
      participants: [
        { id: 'a', name: 'A', grants: ['standard'], status: 'pending', active: true },
        { id: 'b', name: 'B', grants: ['move'], status: 'skipped', active: false },
      ],
    },
  };
}

function turn(id: string): CombatTrackerTurn {
  return {
    id, name: id, img: '', css: '', hidden: false, isDefeated: false, isOwner: true,
    canPing: false, initiative: 10, resource: null, effects: { icons: [], tooltip: '' },
    actionEconomy: {
      actions: { standard: 1, move: 0, swift: 0, aoo: 1 },
      bab: { mainHand: 5, offHand: 5 },
      used: { standard: false, move: true, swift: true, standardAttackUsed: false, movedAfterAttack: false, chargedThisTurn: false },
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('combat tracker bonus section', () => {
  it('only shows the GM recovery button and disables it for an empty queue', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const data = context(true);
    const wrapper = mount(CombatTrackerApp, { props: { context: data }, global: { stubs: { CombatTrackerRow: true } } });
    expect(wrapper.get('[data-action="recoverAmmo"]').attributes('disabled')).toBeDefined();
    await wrapper.setProps({ context: { ...data, hasRecoverableAmmo: true } });
    expect(wrapper.get('[data-action="recoverAmmo"]').attributes('disabled')).toBeUndefined();
    await wrapper.setProps({ context: { ...data, hasRecoverableAmmo: true, recoveringAmmo: true } });
    expect(wrapper.get('[data-action="recoverAmmo"]').attributes('disabled')).toBeDefined();
    await wrapper.setProps({ context: { ...data, hasRecoverableAmmo: true, recoveringAmmo: false } });
    expect(wrapper.get('[data-action="recoverAmmo"]').attributes('disabled')).toBeUndefined();
    await wrapper.setProps({ context: { ...data, isGM: false, hasRecoverableAmmo: true } });
    expect(wrapper.find('[data-action="recoverAmmo"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('exposes create and edit controls for pending rounds only to the GM', () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const data = context(true);
    data.pendingBonusRounds = [{ id: 'pending', participants: ['Hidden'], total: 1 }];
    const wrapper = mount(CombatTrackerApp, { props: { context: data }, global: { stubs: { CombatTrackerRow: true } } });
    expect(wrapper.find('[data-action="createBonusRound"]').exists()).toBe(true);
    expect(wrapper.get('[data-action="editBonusRound"]').attributes('data-bonus-id')).toBe('pending');
    wrapper.unmount();
    data.isGM = false;
    const player = mount(CombatTrackerApp, { props: { context: data }, global: { stubs: { CombatTrackerRow: true } } });
    expect(player.find('[data-action="createBonusRound"]').exists()).toBe(false);
    expect(player.find('[data-action="editBonusRound"]').exists()).toBe(false);
    player.unmount();
  });

  it('shows only bonus participant rows and protects the GM skip control with the displayed revision', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const data = context(true);
    const wrapper = mount(CombatTrackerApp, { props: { context: data }, global: { stubs: { CombatTrackerRow: true } } });
    expect(wrapper.find('.bonus-round-participants').exists()).toBe(false);
    expect(wrapper.get('.encounter-title').text()).toContain('srd35e.COMBAT.BONUS_ROUND.TrackerRound');
    const skip = wrapper.get('[data-action="skipBonusTurn"]');
    expect(skip.attributes()).toMatchObject({ 'data-bonus-id': 'sequence', 'data-bonus-revision': '4' });
    expect(wrapper.get('[data-action="endBonusRound"]').attributes()).toMatchObject({
      'data-bonus-id': 'sequence', 'data-bonus-revision': '4',
    });
    expect(skip.attributes('disabled')).toBeUndefined();
    expect(wrapper.find('[data-bonus-resumes-parent]').exists()).toBe(false);
    data.bonusRound!.resumesParent = true;
    data.bonusRound!.awaitingEnd = true;
    await wrapper.setProps({ context: { ...data } });
    expect(wrapper.find('[data-bonus-resumes-parent]').exists()).toBe(true);
    expect(wrapper.get('[data-action="skipBonusTurn"]').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('does not expose skip or end controls to players', () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const wrapper = mount(CombatTrackerApp, { props: { context: context(false) }, global: { stubs: { CombatTrackerRow: true } } });
    expect(wrapper.find('[data-action="skipBonusTurn"]').exists()).toBe(false);
    expect(wrapper.find('[data-action="endBonusRound"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('switches between normal rows and ordered bonus rows with only granted pips', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const data = context(true);
    data.turns = [turn('normal'), turn('a')];
    data.bonusTurns = [
      { ...turn('b'), css: 'active', bonus: { id: 'sequence', revision: 4, budgetId: 'budget', grants: ['standard', 'aoo'] } },
      { ...turn('a'), bonus: { id: 'sequence', revision: 4, budgetId: 'budget', grants: ['move'] } },
    ];
    const wrapper = mount(CombatTrackerApp, { props: { context: data } });
    expect(wrapper.findAll('.combatant').map(row => row.attributes('data-combatant-id'))).toEqual(['b', 'a']);
    const rows = wrapper.findAll('.combatant');
    expect(rows[0].classes()).toContain('active');
    expect(rows[0].findAll('.action-economy-pip').map(pip => pip.attributes('data-action-flag'))).toEqual(['standard', 'aoo']);
    expect(rows[0].find('[data-action-flag="aoo"]').attributes('data-action')).toBeUndefined();
    expect(rows[1].get('[data-action-flag="move"]').classes()).toContain('is-spent');
    expect(rows[0].get('[data-action-flag="standard"]').attributes()).toMatchObject({
      'data-bonus-id': 'sequence', 'data-bonus-revision': '4', 'data-bonus-budget-id': 'budget',
    });
    await wrapper.setProps({ context: { ...data, bonusRound: null } });
    expect(wrapper.findAll('.combatant').map(row => row.attributes('data-combatant-id'))).toEqual(['normal', 'a']);
    expect(wrapper.get('.encounter-title').text()).toContain('COMBAT.Round');
    wrapper.unmount();
  });
});
