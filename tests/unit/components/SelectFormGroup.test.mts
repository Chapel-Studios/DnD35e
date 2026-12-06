// @vitest-environment happy-dom

import type { DocumentSheetStore } from '@documents/document/index.mjs';
import { AmmoTypeCache } from '@items/physical/ammo/logic/AmmoTypeCache.mjs';
import AmmoType from '@items/physical/ammo/sheet/components/AmmoType.vue';
import { BaseWeaponNameCache } from '@items/physical/weapon/logic/BaseWeaponNameCache.mjs';
import BaseWeaponType from '@items/physical/weapon/sheet/components/BaseWeaponType.vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

vi.mock('@documents/document/index.mjs', () => ({
  DocumentSheetStoreSymbol: Symbol.for('test.DocumentSheetStore'),
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
  defaultDetailsTab: {},
}));
vi.mock('@documents/document/sheet/stores/RenderModeStore.mjs', () => ({
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
}));

import SelectFormGroup from '@vc/fields/formGroups/SelectFormGroup.vue';

import { createMockDocumentStore, createMockRenderModeStore, makeGlobalProvide } from './setup';

const FIELD_PATH = 'system.weaponType';

const OPTIONS = [
  { value: 'simple', label: 'Simple' },
  { value: 'martial', label: 'Martial' },
  { value: 'exotic', label: 'Exotic' },
];

const mountSelectFormGroup = (options: { editable: boolean }) => {
  return mount(SelectFormGroup, {
    props: {
      fieldPath: FIELD_PATH,
      label: 'Weapon Type',
      value: 'martial',
      options: OPTIONS,
    },
    global: {
      provide: makeGlobalProvide({
        documentStore: createMockDocumentStore({
          fieldEditability: { [FIELD_PATH]: options.editable },
          sourceValues: { [FIELD_PATH]: 'martial' },
        }),
        renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
      }),
      stubs: {
        FieldControls: { template: '<div class="fc-stub"><slot /></div>' },
      },
    },
  });
};

describe('SelectFormGroup — passthrough smoke test', () => {
  it('renders the select element with options when editable', () => {
    const wrapper = mountSelectFormGroup({ editable: true });
    const select = wrapper.find('select');
    expect(select.exists()).toBe(true);
    expect(select.findAll('option').length).toBe(OPTIONS.length);
  });

  it('renders the readonly slot (no select) when not editable', () => {
    const wrapper = mountSelectFormGroup({ editable: false });
    expect(wrapper.find('select').exists()).toBe(false);
    // readonly fallback renders the selected option label in a span
    expect(wrapper.find('span').exists()).toBe(true);
  });
});

describe('cached item type selectors', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { component: BaseWeaponType, cache: BaseWeaponNameCache, path: 'system.weaponBaseType', saved: 'Uncached Longbow' },
    { component: AmmoType, cache: AmmoTypeCache, path: 'system.ammoType', saved: 'Uncached Arrow' },
  ])('keeps $path selected during cache loading and after an incomplete refresh without writing to the document', async ({ component, cache, path, saved }) => {
    let resolve!: (names: Set<string>) => void;
    vi.spyOn(cache, 'getNames').mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const baseStore = createMockDocumentStore({ sourceValues: { [path]: saved } }) as DocumentSheetStore;
    const update = vi.fn();
    const wrapper = mount(component, {
      global: {
        provide: makeGlobalProvide({
          documentStore: {
            ...baseStore,
            documentGetters: { ...baseStore.documentGetters, isBaseWeaponType: ref(false), isBaseAmmoType: ref(false) },
            documentActions: { ...baseStore.documentActions, getViewAwareFieldUpdater: () => update },
          },
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
        }),
        stubs: { FieldControls: true },
      },
    });
    const selectedLabel = () => wrapper.get('select').findAll('option')
      .find(option => option.element.selected)?.text();
    try {
      expect(selectedLabel()).toBe(saved);
      resolve(new Set(['Other Type']));
      await flushPromises();
      expect(selectedLabel()).toBe(saved);
      vi.mocked(cache.getNames).mockResolvedValueOnce(new Set());
      cache.invalidate();
      await flushPromises();
      expect(selectedLabel()).toBe(saved);
      expect(update).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });
});
