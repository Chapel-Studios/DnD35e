import { containmentEffectType } from '@effects/containment/containmentEffectType.mjs';
import { removeItemFromContainer, syncContainmentAe } from '@effects/containment/logic/containmentAe.mjs';
import { CurrencyData } from '@fields/currency/CurrencyData.mjs';
import { ammoItemType } from '@items/itemTypes.mjs';
import type { Container } from '@items/physical/container/Container.mjs';
import type { PhysicalItemLike } from '@items/physical/physicalItem/index.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

function template () {
  return {
    id: 'arrows', name: 'Arrows', uuid: 'Compendium.source.items.Item.arrows', pack: 'source.items', type: ammoItemType,
    system: { quantity: 20, weight: 0.1, price: { stacks: [] }, containerUuid: null as string | null },
    update: vi.fn(),
  };
}

function container () {
  return {
    uuid: 'Item.bag', system: { containerUuid: null },
    effects: [] as { id: string; type: string; system: { sourceItemUuid: string }; update: ReturnType<typeof vi.fn> }[],
    canAddItemToContents: vi.fn(() => true),
    createEmbeddedDocuments: vi.fn(),
    deleteEmbeddedDocuments: vi.fn(),
  };
}

describe('reference-only compendium containment', () => {
  afterEach(() => vi.restoreAllMocks());

  function initializeCurrencyStub () {
    vi.spyOn(CurrencyData, 'fromStacks').mockImplementation(stacks => ({ stacks }) as CurrencyData);
  }

  it.each(['world', 'compendium'])('adds a reference to a %s bag without writing source backlinks', async (destination) => {
    initializeCurrencyStub();
    const item = template();
    const bag = { ...container(), pack: destination === 'compendium' ? 'target.items' : null };
    await syncContainmentAe(item as unknown as PhysicalItemLike, bag as unknown as Container);
    expect(bag.createEmbeddedDocuments).toHaveBeenCalledWith('ActiveEffect', [expect.objectContaining({
      system: expect.objectContaining({ sourceItemUuid: item.uuid, contributedCount: 20, contributedWeight: 2 }),
    })]);
    expect(item.update).not.toHaveBeenCalled();
  });

  it('updates an existing reference in place rather than adding another AE', async () => {
    initializeCurrencyStub();
    const item = template();
    const bag = container();
    const effect = { id: 'effect', type: containmentEffectType, system: { sourceItemUuid: item.uuid }, update: vi.fn() };
    bag.effects.push(effect);
    await syncContainmentAe(item as unknown as PhysicalItemLike, bag as unknown as Container);
    expect(effect.update).toHaveBeenCalledOnce();
    expect(bag.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(item.update).not.toHaveBeenCalled();
  });

  it('removes just the selected bag reference, preserving the template and other bags', async () => {
    const item = template();
    const bag = container();
    bag.effects.push({ id: 'effect', type: containmentEffectType, system: { sourceItemUuid: item.uuid }, update: vi.fn() });
    await removeItemFromContainer(item as unknown as PhysicalItemLike, bag as unknown as Container);
    expect(bag.deleteEmbeddedDocuments).toHaveBeenCalledWith('ActiveEffect', ['effect']);
    expect(item.update).not.toHaveBeenCalled();
  });

  it('does not attempt to write a locked target when its stored contribution is already current', async () => {
    initializeCurrencyStub();
    const item = template();
    const bag = { ...container(), pack: 'locked.items' };
    const effect = {
      id: 'effect', type: containmentEffectType,
      system: {
        sourceItemUuid: item.uuid, contributedCount: 20, contributedWeight: 2,
        contributedPrice: { stacks: [] },
      },
      update: vi.fn(),
    };
    bag.effects.push(effect);
    await syncContainmentAe(item as unknown as PhysicalItemLike, bag as unknown as Container);
    expect(effect.update).not.toHaveBeenCalled();
    expect(bag.createEmbeddedDocuments).not.toHaveBeenCalled();
  });
});

describe('world item containment backlinks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function worldItem (containerUuid: string | null, updateResult: unknown) {
    const item = { ...template(), uuid: 'Actor.hero.Item.arrows', pack: null, update: vi.fn() };
    item.system.containerUuid = containerUuid;
    item.update.mockResolvedValue(updateResult === 'self' ? item : updateResult);
    return item;
  }

  function stubContainers (...bags: ReturnType<typeof container>[]) {
    vi.spyOn(CurrencyData, 'fromStacks').mockImplementation(stacks => ({ stacks }) as CurrencyData);
    vi.stubGlobal('foundry', { ...foundry, utils: {
      ...foundry.utils,
      fromUuid: vi.fn(async (uuid: string) => bags.find(bag => bag.uuid === uuid) ?? null),
    } });
  }

  function bagWithEffect (uuid: string, itemUuid: string) {
    const bag = { ...container(), uuid };
    bag.effects.push({ id: 'effect', type: containmentEffectType, system: { sourceItemUuid: itemUuid }, update: vi.fn() });
    return bag;
  }

  it('leaves containment effects untouched when the stow update is cancelled', async () => {
    const item = worldItem(null, undefined);
    const bag = container();
    stubContainers(bag);
    await expect(syncContainmentAe(item as unknown as PhysicalItemLike, bag as unknown as Container)).resolves.toBe(false);
    expect(item.update).toHaveBeenCalledWith({ 'system.containerUuid': bag.uuid }, {
      updateMetadata: expect.objectContaining({ containmentSync: true }),
    });
    expect(bag.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('leaves the old container effect in place when a retrieve or move is cancelled', async () => {
    const item = worldItem('Item.old', undefined);
    const oldBag = bagWithEffect('Item.old', item.uuid);
    const newBag = container();
    stubContainers(oldBag, newBag);
    await expect(syncContainmentAe(item as unknown as PhysicalItemLike, null)).resolves.toBe(false);
    await expect(syncContainmentAe(item as unknown as PhysicalItemLike, newBag as unknown as Container)).resolves.toBe(false);
    expect(oldBag.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    expect(newBag.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('commits the backlink before moving the contribution effect', async () => {
    const item = worldItem('Item.old', 'self');
    const oldBag = bagWithEffect('Item.old', item.uuid);
    const newBag = container();
    stubContainers(oldBag, newBag);
    await expect(syncContainmentAe(item as unknown as PhysicalItemLike, newBag as unknown as Container)).resolves.toBe(true);
    const backlinkOrder = item.update.mock.invocationCallOrder[0];
    expect(backlinkOrder).toBeLessThan(oldBag.deleteEmbeddedDocuments.mock.invocationCallOrder[0]);
    expect(backlinkOrder).toBeLessThan(newBag.createEmbeddedDocuments.mock.invocationCallOrder[0]);
  });

  it('reconciles an already-committed move without writing the backlink again', async () => {
    const item = worldItem('Item.bag', 'self');
    const oldBag = bagWithEffect('Item.old', item.uuid);
    const newBag = container();
    stubContainers(oldBag, newBag);
    await syncContainmentAe(item as unknown as PhysicalItemLike, newBag as unknown as Container, false, oldBag.uuid);
    expect(oldBag.deleteEmbeddedDocuments).toHaveBeenCalledWith('ActiveEffect', ['effect']);
    expect(newBag.createEmbeddedDocuments).toHaveBeenCalledWith('ActiveEffect', [expect.objectContaining({
      system: expect.objectContaining({ sourceItemUuid: item.uuid, contributedCount: 20 }),
    })]);
    expect(item.update).not.toHaveBeenCalled();
  });

  it('removes the previous contribution for an already-committed retrieval', async () => {
    const item = worldItem(null, 'self');
    const oldBag = bagWithEffect('Item.old', item.uuid);
    stubContainers(oldBag);
    await syncContainmentAe(item as unknown as PhysicalItemLike, null, false, oldBag.uuid);
    expect(oldBag.deleteEmbeddedDocuments).toHaveBeenCalledWith('ActiveEffect', ['effect']);
    expect(item.update).not.toHaveBeenCalled();
  });
});
