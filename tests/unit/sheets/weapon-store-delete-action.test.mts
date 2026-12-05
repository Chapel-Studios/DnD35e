import type { EffectChangeDataSrd35e } from '@effects/baseActiveEffect/data/ActiveEffectSystemData.mjs';
import { EFFECT_CHANGE_TARGET } from '@effects/baseActiveEffect/data/constants.mjs';
import { useActionEditorStoreCreator } from '@items/baseItem/actions/ActionEditorStore.mjs';
import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { WeaponAction } from '@items/baseItem/actions/types.mjs';
import { useEquippableItemStore } from '@items/physical/equippableItem/index.mjs';
import { useWeaponStore } from '@items/physical/weapon/sheet/WeaponStore.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';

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

type SourceAction = WeaponAction['_source'];

function action(_id: string, chain: string[] = [], isSystemCreated = false): SourceAction {
  return {
    _id,
    type: 'melee_weapon_attack',
    chain: chain.map((actionId) => ({ actionId, trigger: 'onSuccess' })),
    isSystemCreated,
    isTopLevel: true,
  } as unknown as SourceAction;
}

type Change = Pick<EffectChangeDataSrd35e, 'key' | 'target' | 'value'> & { id: string };
type Update = {
  system: { actions: SourceAction[] };
  effects?: { _id: string; system: { changes: Change[] } }[];
};

function change(key: string, target: Change['target'] = EFFECT_CHANGE_TARGET.ITEM): Change {
  return { id: key, key, target, value: '2' };
}

function effect(id: string, changes: Change[]) {
  const source = { name: id, disabled: true, system: { changes } };
  return { id, source, toObject: () => source };
}

function fixture(
  actions: SourceAction[],
  effects: ReturnType<typeof effect>[] = [],
  masks: Record<string, unknown> = {},
  prepareActions: (actions: SourceAction[]) => SourceAction[] = (actions) => foundry.utils.deepClone(actions)
) {
  const sourceActions = foundry.utils.deepClone(actions);
  const document = shallowRef({
    documentName: 'Item',
    _masks: masks,
    system: {
      actions: prepareActions(sourceActions),
      isBaseWeaponType: false,
      weaponType: 'simple',
      weaponSubtype: 'light',
    },
    effects,
    _source: { system: { actions: sourceActions } },
  });
  const persistUpdate = (update: Update): boolean => {
    document.value._source.system.actions = foundry.utils.deepClone(update.system.actions);
    document.value.system.actions = prepareActions(document.value._source.system.actions);
    for (const updatedEffect of update.effects ?? []) {
      const existing = document.value.effects.find((entry) => entry.id === updatedEffect._id);
      if (!existing) throw new Error(`Effect ${updatedEffect._id} not found`);
      existing.source.system.changes = updatedEffect.system.changes;
    }
    return true;
  };
  const updateDocument = vi.fn(async (update: Update) => persistUpdate(update));
  const maskedUpdate = vi.fn(async (path: string, value: unknown) => {
    document.value._masks[path] = value;
    return true;
  });
  const getViewAwareFieldUpdater = vi.fn((path: string) => (value: unknown) => maskedUpdate(path, value));
  vi.mocked(useEquippableItemStore).mockReturnValue({
    _storeUtils: { document, updateDocument },
    documentGetters: { getViewAwareFieldValue: vi.fn() },
    documentActions: { getViewAwareFieldUpdater },
  } as never);
  const store = useWeaponStore({} as never, { registerGlobally: false });
  return { store, document, updateDocument, persistUpdate, maskedUpdate, getViewAwareFieldUpdater };
}

function delayFirstSave(updateDocument: ReturnType<typeof fixture>['updateDocument'], persistUpdate: (update: Update) => boolean) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  updateDocument.mockImplementationOnce(async (update) => {
    await gate;
    return persistUpdate(update);
  });
  return release;
}

describe('weapon action mutations', () => {
  const originalIsGM = game.user.isGM;
  beforeEach(() => {
    vi.clearAllMocks();
    (game.user as { isGM: boolean }).isGM = true;
  });
  afterEach(() => {
    (game.user as { isGM: boolean }).isGM = originalIsGM;
  });

  it('deletes an action branch and removes links to the deleted entries', async () => {
    const actions = [
      action('root', ['child'], true),
      action('child', ['grandchild']),
      action('grandchild'),
      action('unrelated', ['child'], true),
    ];
    const { store, updateDocument } = fixture(actions);
    const result = await store.documentActions.deleteAction('root');

    expect(result).toBe(true);
    const updatedActions = updateDocument.mock.calls[0][0].system.actions;
    expect(updatedActions.map(({ _id }) => _id)).toEqual(['unrelated']);
    expect(updatedActions[0].chain).toEqual([]);
    expect(updatedActions[0].isSystemCreated).toBe(false);
  });

  it('does not update the document when the action id is missing', async () => {
    const { store, updateDocument } = fixture([action('existing')]);
    const result = await store.documentActions.deleteAction('missing');

    expect(result).toBe(false);
    expect(updateDocument).not.toHaveBeenCalled();
  });

  it('removes deleted action targets and remaps surviving targets in the same save', async () => {
    const deleted = change('system.actions.1.damageFormula.formula');
    const child = change('system.actions.3.attackFormula.formula');
    const survivor = change('system.actions.2.damageFormula.formula');
    const last = change('system.actions.4.critRange');
    const unchanged = [
      change('system.actions.0.attackFormula.formula'),
      change('system.actions.root.critRange'),
      change('#item.meleeWeaponAttacks.attackDamage'),
      change('system.actions.2.damageFormula.formula', EFFECT_CHANGE_TARGET.ACTOR),
      change('system.weight'),
    ];
    const effects = [
      effect('mixed', [deleted, child, survivor, last, ...unchanged]),
      effect('deleted-only', [deleted]),
      effect('unrelated', [change('system.hardness')]),
    ];
    const { store, updateDocument, document } = fixture([
      action('first'), action('root', ['child']), action('survivor'), action('child'), action('last'),
    ], effects);

    await store.documentActions.deleteAction('root');

    expect(updateDocument).toHaveBeenCalledOnce();
    expect(updateDocument).toHaveBeenCalledWith({
      system: { actions: [action('first'), action('survivor'), action('last')] },
      effects: [
        { _id: 'mixed', system: { changes: [
          { ...survivor, key: 'system.actions.1.damageFormula.formula' },
          { ...last, key: 'system.actions.2.critRange' },
          ...unchanged,
        ] } },
        { _id: 'deleted-only', system: { changes: [] } },
      ],
    }, { diff: false });
    expect(document.value.effects.map(({ id }) => id)).toEqual(['mixed', 'deleted-only', 'unrelated']);
    expect(document.value.effects[0].source.disabled).toBe(true);
    expect(survivor.key).toBe('system.actions.2.damageFormula.formula');
  });

  it('preserves overlapping additions by reading the array after each save', async () => {
    const { store, document, updateDocument, persistUpdate } = fixture([action('existing')]);
    const release = delayFirstSave(updateDocument, persistUpdate);
    const first = store.documentActions.addAction(ACTION_TYPE.MELEE);
    const second = store.documentActions.addAction(ACTION_TYPE.PROJECTILE);
    await Promise.resolve();
    expect(updateDocument).toHaveBeenCalledOnce();
    release();

    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(document.value.system.actions.map(({ type }) => type)).toEqual([
      ACTION_TYPE.MELEE, ACTION_TYPE.MELEE, ACTION_TYPE.PROJECTILE,
    ]);
    expect(new Set(document.value.system.actions.map(({ _id }) => _id)).size).toBe(3);
  });

  it('preserves overlapping deletions and remaps effects from the latest indices', async () => {
    const original = change('system.actions.2.damageFormula.formula');
    const { store, document, updateDocument, persistUpdate } = fixture([
      action('first'), action('second'), action('survivor'),
    ], [effect('survivor-effect', [original])]);
    const release = delayFirstSave(updateDocument, persistUpdate);
    const first = store.documentActions.deleteAction('first');
    const second = store.documentActions.deleteAction('second');
    await Promise.resolve();
    expect(updateDocument).toHaveBeenCalledOnce();
    release();

    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(document.value.system.actions.map(({ _id }) => _id)).toEqual(['survivor']);
    expect(document.value.effects[0].source.system.changes).toEqual([
      { ...original, key: 'system.actions.0.damageFormula.formula' },
    ]);
  });

  it('keeps a queued field edit from overwriting a newly added chain link', async () => {
    const { store, document, updateDocument, persistUpdate } = fixture([action('root')]);
    const addChainLink = vi.mocked(useActionEditorStoreCreator).mock.calls[0][0].addChainLink;
    const release = delayFirstSave(updateDocument, persistUpdate);
    const first = addChainLink('root', ACTION_TYPE.PROJECTILE);
    const second = store.documentActions.updateAction('root', (current) => ({ ...current, provokes: true }));
    await Promise.resolve();
    release();

    expect(await Promise.all([first, second])).toEqual([true, true]);
    const [root, child] = document.value.system.actions;
    expect(root.provokes).toBe(true);
    expect(root.chain.map(({ actionId }) => actionId)).toEqual([child._id]);
    expect(child.isTopLevel).toBe(false);

    await store.documentActions.updateLink('root', root.chain[0], true);
    expect(document.value.system.actions.map(({ _id }) => _id)).toEqual(['root']);
    expect(document.value.system.actions[0].chain).toEqual([]);
  });

  it('continues after a rejected mutation without hiding its error', async () => {
    const { store, document, updateDocument } = fixture([action('existing')]);
    const error = new Error('Save failed');
    updateDocument.mockRejectedValueOnce(error);
    const first = store.documentActions.deleteAction('existing');
    const second = store.documentActions.addAction(ACTION_TYPE.PROJECTILE);

    await expect(first).rejects.toBe(error);
    await expect(second).resolves.toBe(true);
    expect(document.value.system.actions.map(({ type }) => type)).toEqual([
      ACTION_TYPE.MELEE, ACTION_TYPE.PROJECTILE,
    ]);
  });

  it('updates the trigger of a link that still exists', async () => {
    const { store, document } = fixture([action('root', ['child']), action('child')]);

    await expect(store.documentActions.updateLink('root', { actionId: 'child', trigger: 'onFailure' })).resolves.toBe(true);
    expect(document.value.system.actions[0].chain).toEqual([{ actionId: 'child', trigger: 'onFailure' }]);
  });

  it('does not restore a stale chain link when its trigger edit follows child deletion', async () => {
    const { store, document, updateDocument, persistUpdate } = fixture([
      action('root', ['child']), action('child'),
    ]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const release = delayFirstSave(updateDocument, persistUpdate);
    const deletion = store.documentActions.deleteAction('child');
    const triggerEdit = store.documentActions.updateLink('root', { actionId: 'child', trigger: 'onFailure' });
    await Promise.resolve();
    release();

    expect(await Promise.all([deletion, triggerEdit])).toEqual([true, false]);
    expect(updateDocument).toHaveBeenCalledOnce();
    expect(document.value.system.actions.map(({ _id }) => _id)).toEqual(['root']);
    expect(document.value.system.actions[0].chain).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no longer exists'));
    warn.mockRestore();
  });

  it('continues after a failed save without applying the unsaved mutation', async () => {
    const { store, document, updateDocument } = fixture([action('existing')]);
    updateDocument.mockResolvedValueOnce(false);
    const first = store.documentActions.deleteAction('existing');
    const second = store.documentActions.addAction(ACTION_TYPE.PROJECTILE);

    expect(await Promise.all([first, second])).toEqual([false, true]);
    expect(document.value.system.actions.map(({ _id }) => _id)[0]).toBe('existing');
    expect(document.value.system.actions).toHaveLength(2);
  });

  it.each([
    { field: 'isAmmoRequired', mask: false, value: true },
    { field: 'allowedAmmoBaseTypes', mask: ['Masked Arrow'], value: ['Bolt'] },
  ])('routes masked owner edits of $field without replacing real action data', async ({ field, mask, value }) => {
    (game.user as { isGM: boolean }).isGM = false;
    const projectile = Object.assign(action('projectile', [], true), {
      isAmmoRequired: true, allowedAmmoBaseTypes: ['Secret Arrow'],
    });
    const path = `system.actions.0.${field}`;
    const { store, document, updateDocument, getViewAwareFieldUpdater, maskedUpdate } = fixture([projectile], [], { [path]: mask });

    await expect(store.documentActions.updateViewAwareActionField('projectile', field, value)).resolves.toBe(true);

    expect(getViewAwareFieldUpdater).toHaveBeenCalledWith(path);
    expect(maskedUpdate).toHaveBeenCalledWith(path, value);
    expect(document.value._masks[path]).toEqual(value);
    expect(updateDocument).not.toHaveBeenCalled();
    expect(document.value._source.system.actions[0]).toMatchObject({
      isAmmoRequired: true, allowedAmmoBaseTypes: ['Secret Arrow'], isSystemCreated: true,
    });
  });

  it.each([true, false])('retains stable-ID source updates for normal edits when GM is %s', async (isGM) => {
    (game.user as { isGM: boolean }).isGM = isGM;
    const path = 'system.actions.1.isAmmoRequired';
    const masks = isGM ? { [path]: false } : {};
    const projectile = Object.assign(action('projectile', [], true), { isAmmoRequired: false });
    const { store, document, updateDocument, getViewAwareFieldUpdater } = fixture([action('other'), projectile], [], masks);

    await expect(store.documentActions.updateViewAwareActionField('projectile', 'isAmmoRequired', true)).resolves.toBe(true);

    expect(getViewAwareFieldUpdater).not.toHaveBeenCalled();
    expect(updateDocument).toHaveBeenCalledOnce();
    expect(document.value._source.system.actions[1]).toMatchObject({ _id: 'projectile', isAmmoRequired: true, isSystemCreated: false });
    expect(document.value._source.system.actions[0]._id).toBe('other');
    expect(document.value._masks).toEqual(masks);
  });

  it('resolves masked write paths after an earlier queued deletion compacts the actions', async () => {
    (game.user as { isGM: boolean }).isGM = false;
    const projectile = Object.assign(action('projectile'), { isAmmoRequired: true });
    const { store, document, updateDocument, persistUpdate, getViewAwareFieldUpdater } = fixture(
      [action('first'), projectile], [], { 'system.actions.1.isAmmoRequired': false }
    );
    const release = delayFirstSave(updateDocument, (update) => {
      const result = persistUpdate(update);
      document.value._masks = { 'system.actions.0.isAmmoRequired': false };
      return result;
    });
    const deletion = store.documentActions.deleteAction('first');
    const edit = store.documentActions.updateViewAwareActionField('projectile', 'isAmmoRequired', true);
    await Promise.resolve();
    expect(getViewAwareFieldUpdater).not.toHaveBeenCalled();
    release();

    expect(await Promise.all([deletion, edit])).toEqual([true, true]);
    expect(getViewAwareFieldUpdater).toHaveBeenCalledExactlyOnceWith('system.actions.0.isAmmoRequired');
    expect(document.value._masks['system.actions.0.isAmmoRequired']).toBe(true);
    expect(document.value._source.system.actions[0]).toMatchObject({ _id: 'projectile', isAmmoRequired: true });
    expect(updateDocument).toHaveBeenCalledOnce();
  });

  it('rejects a field edit when an earlier queued deletion removes its action', async () => {
    const { store, updateDocument, persistUpdate, getViewAwareFieldUpdater } = fixture([action('projectile')]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const release = delayFirstSave(updateDocument, persistUpdate);
    const deletion = store.documentActions.deleteAction('projectile');
    const edit = store.documentActions.updateViewAwareActionField('projectile', 'isAmmoRequired', true);
    await Promise.resolve();
    release();

    expect(await Promise.all([deletion, edit])).toEqual([true, false]);
    expect(updateDocument).toHaveBeenCalledOnce();
    expect(getViewAwareFieldUpdater).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no longer exists'));
    warn.mockRestore();
  });

  it('waits for masked persistence before starting the next array mutation', async () => {
    (game.user as { isGM: boolean }).isGM = false;
    const { store, maskedUpdate, updateDocument } = fixture([action('projectile')], [], { 'system.actions.0.isAmmoRequired': false });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    maskedUpdate.mockImplementationOnce(async () => {
      await gate;
      return false;
    });
    const edit = store.documentActions.updateViewAwareActionField('projectile', 'isAmmoRequired', true);
    const deletion = store.documentActions.deleteAction('projectile');
    await Promise.resolve();
    expect(maskedUpdate).toHaveBeenCalledOnce();
    expect(updateDocument).not.toHaveBeenCalled();
    release();

    expect(await Promise.all([edit, deletion])).toEqual([false, true]);
    expect(updateDocument).toHaveBeenCalledOnce();
  });

  it('keeps additive prepared values out of repeated ammunition edits and untouched actions', async () => {
    const projectile = Object.assign(action('projectile', [], true), { maxTargets: 1, isAmmoRequired: false });
    const other = Object.assign(action('other'), { maxTargets: 5 });
    const prepare = (actions: SourceAction[]) => actions.map((action) => ({ ...action, maxTargets: action.maxTargets! + 2 }));
    const { store, document } = fixture([projectile, other], [], {}, prepare);
    expect(document.value.system.actions.map((action) => action.maxTargets)).toEqual([3, 7]);

    await store.documentActions.updateViewAwareActionField('projectile', 'isAmmoRequired', true);
    await store.documentActions.updateViewAwareActionField('projectile', 'isAmmoRequired', false);

    expect(document.value._source.system.actions[0]).toMatchObject({ maxTargets: 1, isAmmoRequired: false, isSystemCreated: false });
    expect(document.value._source.system.actions[1].maxTargets).toBe(5);
    expect(document.value.system.actions.map((action) => action.maxTargets)).toEqual([3, 7]);
  });

  it('deletes linked children without persisting prepared values on surviving actions', async () => {
    const root = Object.assign(action('root', ['child'], true), { maxTargets: 1 });
    const other = Object.assign(action('other'), { maxTargets: 5 });
    const prepare = (actions: SourceAction[]) => actions.map((action) => ({ ...action, maxTargets: (action.maxTargets ?? 0) + 2 }));
    const { store, document } = fixture([root, action('child'), other], [], {}, prepare);

    await store.documentActions.updateLink('root', { actionId: 'child', trigger: 'onSuccess' }, true);

    expect(document.value._source.system.actions.map((action) => action._id)).toEqual(['root', 'other']);
    expect(document.value._source.system.actions[0]).toMatchObject({ maxTargets: 1, chain: [], isSystemCreated: false });
    expect(document.value._source.system.actions[1].maxTargets).toBe(5);
    expect(document.value.system.actions.map((action) => action.maxTargets)).toEqual([3, 7]);
  });

  it.each(['addAction', 'addChainLink', 'updateLink'] as const)('preserves source values when performing %s', async (operation) => {
    const root = Object.assign(action('root', ['child'], true), { maxTargets: 1 });
    const other = Object.assign(action('other'), { maxTargets: 5 });
    const prepare = (actions: SourceAction[]) => actions.map((action) => ({ ...action, maxTargets: (action.maxTargets ?? 0) + 2 }));
    const { store, document } = fixture([root, action('child'), other], [], {}, prepare);

    if (operation === 'addAction') {
      await store.documentActions.addAction(ACTION_TYPE.PROJECTILE);
    } else if (operation === 'addChainLink') {
      const { addChainLink } = vi.mocked(useActionEditorStoreCreator).mock.calls[0][0];
      await addChainLink('root', ACTION_TYPE.PROJECTILE);
    } else {
      await store.documentActions.updateLink('root', { actionId: 'child', trigger: 'onFailure' });
    }

    expect(document.value._source.system.actions.find((action) => action._id === 'root')?.maxTargets).toBe(1);
    expect(document.value._source.system.actions.find((action) => action._id === 'other')?.maxTargets).toBe(5);
    expect(document.value.system.actions.find((action) => action._id === 'root')?.maxTargets).toBe(3);
    expect(document.value.system.actions.find((action) => action._id === 'other')?.maxTargets).toBe(7);
  });
});
