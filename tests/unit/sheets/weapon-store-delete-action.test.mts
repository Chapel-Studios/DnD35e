import type { WeaponAction } from '@items/baseItem/actions/types.mjs';
import { useEquippableItemStore } from '@items/physical/equippableItem/index.mjs';
import { useWeaponStore } from '@items/physical/weapon/sheet/WeaponStore.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

vi.mock('@items/baseItem/actions/ActionEditorStore.mjs', () => ({
  useActionEditorStoreCreator: vi.fn(() => () => ({})),
}));

vi.mock('@items/physical/equippableItem/index.mjs', () => ({
  useEquippableItemStore: vi.fn(),
}));

vi.mock('@items/physical/physicalItem/sheet/tabs/index.mjs', () => ({
  physicalItemEffectsTab: {},
}));

vi.mock('@items/physical/weapon/sheet/tabs/index.mjs', () => ({
  weaponActionsTab: {},
  weaponDetailsTab: {},
}));

function action(_id: string, chain: string[] = [], isSystemCreated = false): WeaponAction {
  return {
    _id,
    type: 'melee_weapon_attack',
    chain: chain.map((actionId) => ({ actionId, trigger: 'onSuccess' })),
    isSystemCreated,
    isTopLevel: true,
  } as unknown as WeaponAction;
}

describe('weapon action deletion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deletes an action branch and removes links to the deleted entries', async () => {
    const actions = [
      action('root', ['child'], true),
      action('child', ['grandchild']),
      action('grandchild'),
      action('unrelated', ['child'], true),
    ];
    const document = ref({
      system: {
        actions,
        isBaseWeaponType: false,
        weaponType: 'simple',
        weaponSubtype: 'light',
      },
      _source: { system: { actions } },
    });
    const updateDocument = vi.fn().mockResolvedValue(true);
    vi.mocked(useEquippableItemStore).mockReturnValue({
      _storeUtils: { document, updateDocument },
      documentGetters: { getViewAwareFieldValue: vi.fn() },
      documentActions: {},
    } as never);

    const store = useWeaponStore({} as never, { registerGlobally: false });
    const result = await store.documentActions.deleteAction('root');

    expect(result).toBe(true);
    const updatedActions = (updateDocument.mock.calls[0][0].system as { actions: WeaponAction[] }).actions;
    expect(updatedActions.map(({ _id }) => _id)).toEqual(['unrelated']);
    expect(updatedActions[0].chain).toEqual([]);
    expect(updatedActions[0].isSystemCreated).toBe(false);
  });

  it('does not update the document when the action id is missing', async () => {
    const actions = [action('existing')];
    const document = ref({
      system: {
        actions,
        isBaseWeaponType: false,
        weaponType: 'simple',
        weaponSubtype: 'light',
      },
      _source: { system: { actions } },
    });
    const updateDocument = vi.fn().mockResolvedValue(true);
    vi.mocked(useEquippableItemStore).mockReturnValue({
      _storeUtils: { document, updateDocument },
      documentGetters: { getViewAwareFieldValue: vi.fn() },
      documentActions: {},
    } as never);

    const store = useWeaponStore({} as never, { registerGlobally: false });
    const result = await store.documentActions.deleteAction('missing');

    expect(result).toBe(false);
    expect(updateDocument).not.toHaveBeenCalled();
  });
});
