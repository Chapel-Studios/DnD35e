// @vitest-environment happy-dom

import CombatTrackerApp from '@documents/combat/combatTracker/CombatTrackerApp.vue';
import type { CombatTrackerContext } from '@documents/combat/combatTrackerTypes.mjs';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

function context(isGM: boolean): CombatTrackerContext {
  return {
    isGM, hasCombat: true, combatName: 'Combat', combatRound: 3, combatTurnsLength: 0,
    combats: [{ id: 'combat', name: 'Combat', label: 1, active: true }],
    control: false, css: '', currentIndex: 1, displayCycle: false,
    initiativeIcon: { icon: '', hover: '' }, nextId: undefined, previousId: undefined,
    turns: [], hasDecimals: false, pendingBonusRounds: [], pendingBonusOperations: [],
    bonusRound: {
      id: 'sequence', revision: 4, round: 1, total: 2, awaitingEnd: false,
      participants: [
        { id: 'a', name: 'A', grants: ['standard'], status: 'pending', active: true },
        { id: 'b', name: 'B', grants: ['move'], status: 'skipped', active: false },
      ],
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('combat tracker bonus section', () => {
  it('lets the GM select a hidden combatant when creating a bonus round', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const data = context(true);
    data.turns = [{
      id: 'hidden', name: 'Hidden', img: '', css: '', hidden: true, isDefeated: false, isOwner: true,
      canPing: false, initiative: 1, resource: null, effects: { icons: [], tooltip: '' }, actionEconomy: null,
    }];
    const wrapper = mount(CombatTrackerApp, { props: { context: data }, global: { stubs: { CombatTrackerRow: true } } });
    await wrapper.get('.bonus-round > button').trigger('click');
    const checkbox = wrapper.get<HTMLInputElement>('input[name="participant"]');
    expect(checkbox.element.disabled).toBe(false);
    await checkbox.setValue(true);
    expect(checkbox.element.checked).toBe(true);
    wrapper.unmount();
  });

  it('shows ordered participants and protects the GM skip control with the displayed revision', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const data = context(true);
    const wrapper = mount(CombatTrackerApp, { props: { context: data }, global: { stubs: { CombatTrackerRow: true } } });
    const rows = wrapper.findAll('.bonus-round-participants li');
    expect(rows.map(row => row.get('strong').text())).toEqual(['A', 'B']);
    expect(rows[0].attributes('aria-current')).toBe('step');
    expect(rows[1].text()).toContain('dnd35e.COMBAT.BONUS_ROUND.Status.skipped');
    const skip = wrapper.get('[data-action="skipBonusTurn"]');
    expect(skip.attributes()).toMatchObject({ 'data-bonus-id': 'sequence', 'data-bonus-revision': '4' });
    expect(skip.attributes('disabled')).toBeUndefined();
    data.bonusRound!.awaitingEnd = true;
    await wrapper.setProps({ context: { ...data } });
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
});
