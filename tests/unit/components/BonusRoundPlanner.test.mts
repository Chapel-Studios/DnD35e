// @vitest-environment happy-dom

import BonusRoundPlanner from '@documents/combat/combatTracker/BonusRoundPlanner.vue';
import type { BonusRoundPlan } from '@documents/combat/combatTrackerTypes.mjs';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/document/index.mjs', async () => {
  const { computed } = await import('vue');
  return {
    RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
    useRenderModeStore: () => ({ isEditMode: computed(() => true) }),
  };
});

afterEach(() => vi.unstubAllGlobals());

describe('bonus-round planner', () => {
  it('toggles hidden participants, assigns compatible grants and saves their chosen order', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string, data: object) => `${key} ${JSON.stringify(data)}` } });
    const initialPlan: BonusRoundPlan = {
      roundCount: 1,
      participants: [
        { combatantId: 'a', name: 'Visible', active: false, unavailable: false, grants: ['fullRound'] },
        { combatantId: 'b', name: 'Hidden', active: false, unavailable: false, grants: ['fullRound'] },
      ],
    };
    const onSave = vi.fn(async (_plan: BonusRoundPlan, _start: boolean) => {});
    const wrapper = mount(BonusRoundPlanner, { props: { initialPlan, editing: false, onSave, onCancel: () => {} } });
    const hidden = wrapper.get('[data-participant-id="b"]');
    await hidden.get<HTMLInputElement>('.toggle-switch input').setValue(true);
    const checks = hidden.findAll<HTMLInputElement>('td > input');
    expect(checks[3].element.disabled).toBe(false);
    await checks[3].setValue(true);
    await checks[1].setValue(true);
    await checks[2].setValue(true);
    expect(checks[0].element.checked).toBe(false);
    await checks[0].setValue(true);
    expect(checks[1].element.checked).toBe(false);
    expect(checks[2].element.checked).toBe(false);
    await checks[1].setValue(true);
    await checks[2].setValue(true);
    await wrapper.get('[data-participant-id="a"] .toggle-switch input').setValue(true);
    await hidden.get('.order-controls button:first-child').trigger('click');
    await wrapper.get('input[name="roundCount"]').setValue(2);
    await wrapper.get('form').trigger('submit');
    expect(onSave).toHaveBeenCalledOnce();
    const saved = onSave.mock.calls[0][0];
    expect(saved.roundCount).toBe(2);
    expect(saved.participants.map(row => row.combatantId)).toEqual(['b', 'a']);
    expect(saved.participants[0]).toMatchObject({ active: true, grants: ['aoo', 'standard', 'move'] });
    expect(saved.participants[1]).toMatchObject({ active: true, grants: ['fullRound'] });
    expect(onSave.mock.calls[0][1]).toBe(false);
    wrapper.unmount();
  });

  it('submits create-and-start with the same plan', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const onSave = vi.fn(async (_plan: BonusRoundPlan, _start: boolean) => {});
    const wrapper = mount(BonusRoundPlanner, {
      props: {
        initialPlan: { roundCount: 1, participants: [{ combatantId: 'a', name: 'A', active: true, unavailable: false, grants: ['aoo'] }] },
        editing: false, onSave, onCancel: () => {},
      },
    });
    const button = wrapper.get<HTMLButtonElement>('button[value="start"]').element;
    await wrapper.get('form').trigger('submit', { submitter: button });
    expect(onSave.mock.calls[0][1]).toBe(true);
    expect(onSave.mock.calls[0][0].participants[0].grants).toEqual(['aoo']);
    wrapper.unmount();
  });

  it('prevents saving without an active participant or a grant', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const onSave = vi.fn(async () => {});
    const wrapper = mount(BonusRoundPlanner, {
      props: {
        initialPlan: { roundCount: 1, participants: [{ combatantId: 'a', name: 'A', active: false, unavailable: false, grants: ['move'] }] },
        editing: true, onSave, onCancel: () => {},
      },
    });
    await wrapper.get('form').trigger('submit');
    expect(wrapper.get('[role="alert"]').text()).toContain('NoParticipants');
    await wrapper.get('.toggle-switch input').setValue(true);
    await wrapper.findAll<HTMLInputElement>('td > input')[2].setValue(false);
    await wrapper.get('form').trigger('submit');
    expect(wrapper.get('[role="alert"]').text()).toContain('NoGrants');
    expect(onSave).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('requires removing unavailable participants instead of silently dropping them', async () => {
    vi.stubGlobal('game', { i18n: { localize: (key: string) => key, format: (key: string) => key } });
    const onSave = vi.fn(async () => {});
    const wrapper = mount(BonusRoundPlanner, {
      props: {
        initialPlan: { roundCount: 1, participants: [
          { combatantId: 'missing', name: 'missing', active: true, unavailable: true, grants: ['move'] },
          { combatantId: 'a', name: 'A', active: true, unavailable: false, grants: ['move'] },
        ] },
        editing: true, onSave, onCancel: () => {},
      },
    });
    await wrapper.get('form').trigger('submit');
    expect(wrapper.get('[role="alert"]').text()).toContain('RemoveUnavailable');
    expect(onSave).not.toHaveBeenCalled();
    await wrapper.get('[data-participant-id="missing"] .toggle-switch input').setValue(false);
    await wrapper.get('form').trigger('submit');
    expect(onSave).toHaveBeenCalledOnce();
    wrapper.unmount();
  });
});
