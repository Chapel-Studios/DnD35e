// @vitest-environment happy-dom

import RollDialog from '@source/rollDialogs/RollDialog/RollDialog.vue';
import { RollDialogStoreSymbol, useRollDialogStore } from '@source/rollDialogs/RollDialog/RollDialogStore.mjs';
import type { RollDialogContext } from '@source/rollDialogs/RollDialog/types.mjs';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowReactive } from 'vue';

afterEach(() => vi.unstubAllGlobals());

describe('shared roll dialog warnings', () => {
  it('renders caller warnings as text, reacts to replacements, and never blocks rolling', async () => {
    vi.stubGlobal('CONFIG', { ChatMessage: { modes: { publicroll: { label: 'Public Roll' } } } });
    const actor = Object.assign(Object.create(null) as RollDialogContext['data']['actor'], {
      name: 'Archer', img: 'icons/svg/mystery-man.svg',
    });
    const context = shallowReactive<RollDialogContext>({
      data: { actor, title: 'Roll', rollMode: 'publicroll' },
      formulaContext: {}, familiarSchema: {}, resolve: vi.fn(), cancel: vi.fn(),
    });
    const roll = vi.fn();
    const wrapper = mount(RollDialog, {
      global: { provide: { [RollDialogStoreSymbol]: {
        ...useRollDialogStore(context), actions: { roll, cancel: context.cancel },
      } } },
    });
    try {
      expect(wrapper.find('[role="alert"]').exists()).toBe(false);
      context.data = { ...context.data, warnings: ['Out of range', '<img src=x onerror=alert(1)>'] };
      await nextTick();
      expect(wrapper.get('[role="alert"]').text()).toContain('Out of range');
      expect(wrapper.get('[role="alert"]').text()).toContain('<img src=x onerror=alert(1)>');
      expect(wrapper.get('[role="alert"]').find('img').exists()).toBe(false);
      await wrapper.get('button.roll-btn').trigger('click');
      expect(roll).toHaveBeenCalledOnce();
      context.data = { ...context.data, warnings: [] };
      await nextTick();
      expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });
});
