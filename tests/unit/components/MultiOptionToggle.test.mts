// @vitest-environment happy-dom

import MultiOptionToggle from '@vc/fields/MultiOptionToggle.vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

describe('MultiOptionToggle', () => {
  it('emits only enabled option updates', async () => {
    const wrapper = mount(MultiOptionToggle, {
      props: {
        value: 'damage',
        options: [
          { value: 'damage', label: 'Damage' },
          { value: 'healing', label: 'Healing', disabled: true },
        ],
      },
    });

    const buttons = wrapper.findAll('button');
    expect(buttons).toHaveLength(2);

    await buttons[1]!.trigger('click');
    expect(wrapper.emitted('update')).toBeUndefined();

    await buttons[0]!.trigger('click');
    expect(wrapper.emitted('update')).toEqual([['damage']]);
  });

  it('disables all options when the wrapper is disabled', () => {
    const wrapper = mount(MultiOptionToggle, {
      props: {
        disabled: true,
        value: 'none',
        options: [
          { value: 'none', label: 'None' },
          { value: 'improved', label: 'Improved' },
        ],
      },
    });

    for (const button of wrapper.findAll('button')) {
      expect(button.attributes('disabled')).toBeDefined();
    }
  });

  it('marks an option disabled through its option state', () => {
    const wrapper = mount(MultiOptionToggle, {
      props: {
        value: 'none',
        options: [
          { value: 'none', label: 'None' },
          { value: 'improved', label: 'Improved', disabled: true },
        ],
      },
    });

    expect(wrapper.findAll('button')[1]!.attributes('disabled')).toBeDefined();
  });

  it('hides gm-only options from non-GMs', () => {
    const wrapper = mount(MultiOptionToggle, {
      props: {
        isGM: false,
        isOwner: true,
        value: 'none',
        options: [
          { value: 'none', label: 'None', visibility: 'everyone' },
          { value: 'gm', label: 'GM Only', visibility: 'gmOnly' },
        ],
      },
    });

    expect(wrapper.findAll('button')).toHaveLength(1);
  });

  it('shows gm-only options to GMs', () => {
    const wrapper = mount(MultiOptionToggle, {
      props: {
        isGM: true,
        isOwner: false,
        value: 'gm',
        options: [
          { value: 'none', label: 'None', visibility: 'everyone' },
          { value: 'gm', label: 'GM Only', visibility: 'gmOnly' },
        ],
      },
    });

    expect(wrapper.findAll('button')).toHaveLength(2);
  });

  it('disables gm-only editability for non-GMs', async () => {
    const wrapper = mount(MultiOptionToggle, {
      props: {
        isGM: false,
        isOwner: true,
        value: 'none',
        options: [
          { value: 'none', label: 'None', editability: 'gmOnly' },
        ],
      },
    });

    const button = wrapper.find('button');
    expect(button.attributes('disabled')).toBeDefined();
    await button.trigger('click');
    expect(wrapper.emitted('update')).toBeUndefined();
  });

  it('allows owner editability for normal options', async () => {
    const wrapper = mount(MultiOptionToggle, {
      props: {
        isGM: false,
        isOwner: true,
        value: 'none',
        options: [
          { value: 'none', label: 'None', editability: 'normal' },
        ],
      },
    });

    await wrapper.find('button').trigger('click');
    expect(wrapper.emitted('update')).toEqual([['none']]);
  });
});
