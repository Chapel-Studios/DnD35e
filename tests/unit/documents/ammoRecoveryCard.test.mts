// @vitest-environment happy-dom

import type { AmmoRecoveryEntry } from '@documents/combat/ammoRecoveryQueue.mjs';
import { changeAmmoRecoveryQueue, getAmmoRecoveryQueue } from '@documents/combat/ammoRecoveryQueue.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { rollAmmoRecovery } from '@items/physical/ammo/logic/ammoRecoveryRoll.mjs';
import { recoverAmmo, undoAmmoRecovery } from '@source/dice/chatCards/ammoRecoveryCard/ammoRecoveryCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(async () => {
  const handlebars = (await import('handlebars')).default;
  handlebars.registerHelper('localize', (key: string) => key);
  vi.stubGlobal('Handlebars', handlebars);
});

vi.mock('@items/physical/ammo/logic/ammoExpenditure.mjs', () => ({
  withAmmoLock: async (_uuid: string, operation: () => Promise<unknown>) => operation(),
}));
vi.mock('@items/physical/ammo/logic/ammoRecoveryRoll.mjs', () => ({ rollAmmoRecovery: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function setup(entries: AmmoRecoveryEntry[]) {
  let queue: unknown = structuredClone(entries);
  const combat = {
    uuid: 'Combat.test',
    getFlag: () => queue,
    setFlag: vi.fn(async (_scope: string, _key: string, value: unknown) => { queue = structuredClone(value); }),
  };
  const actor = { uuid: 'Actor.archer', name: 'Archer' };
  const items = new Map(entries.map(entry => {
    const ammo = {
      uuid: entry.itemUuid, type: 'ammo', actor, _source: { system: { quantity: 3 } },
      update: vi.fn(async (data: Record<string, number>) => {
        ammo._source.system.quantity = data['system.quantity'];
        return ammo;
      }),
    };
    return [entry.itemUuid, ammo];
  }));
  const messages: TestMessage[] = [];
  type CardFlags = { combatUuid: string; entries: (AmmoRecoveryEntry & { ownerName: string; rolls: number[]; recovered: number })[]; complete: boolean; undone: boolean };
  class TestMessage {
    id = `message${messages.length}`;
    author = { isGM: true };
    content: string;
    whisper: string[];
    flags: CardFlags;

    constructor(data: { content: string; whisper: string[]; flags: { srd35e: { ammoRecoveryCard: CardFlags } } }) {
      this.content = data.content;
      this.whisper = data.whisper;
      this.flags = structuredClone(data.flags.srd35e.ammoRecoveryCard);
    }

    toObject() { return this; }
    getFlag() { return this.flags; }
    async update(data: Record<string, unknown>) {
      this.content = data.content as string;
      this.flags = structuredClone(data['flags.srd35e.ammoRecoveryCard'] as CardFlags);
      return this;
    }

    static async create(message: TestMessage) {
      messages.push(message);
      return message;
    }
  }
  const gm = { id: 'gm', isGM: true };
  const users = [gm, { id: 'player', isGM: false }];
  Object.assign(users, { activeGM: gm });
  vi.stubGlobal('game', {
    user: gm, users, i18n: { format: (key: string, values: object) => `${key} ${JSON.stringify(values)}` },
  });
  vi.stubGlobal('ChatMessage', TestMessage);
  let combatExists = true;
  vi.stubGlobal('foundry', { ...foundry, utils: {
    ...foundry.utils,
    fromUuid: async (uuid: string) => uuid === combat.uuid ? (combatExists ? combat : null) : items.get(uuid) ?? null,
  } });
  return {
    combat: combat as unknown as CombatSrd35e, items, messages,
    deleteCombat: () => { combatExists = false; },
  };
}

function entry(item: string, chance: number, quantity: number): AmmoRecoveryEntry {
  return { ownerUuid: 'Actor.archer', itemUuid: `Actor.archer.Item.${item}`, name: item, recoveryChance: chance, quantity };
}

function rolls(...values: number[]) {
  for (const roll of values) vi.mocked(rollAmmoRecovery).mockImplementationOnce(async chance => ({ roll, recovered: roll <= chance }));
}

describe('ammunition recovery card', () => {
  it('rolls each queued shot, updates exact stacks, and records the details', async () => {
    const arrows = entry('arrows', 50, 3);
    const bolts = entry('bolts', 100, 1);
    const stones = entry('stones', 0, 1);
    const f = setup([arrows, bolts, stones]);
    rolls(1, 50, 51, 100, 1);

    await recoverAmmo(f.combat);

    expect(getAmmoRecoveryQueue(f.combat)).toEqual([]);
    expect(f.items.get(arrows.itemUuid)!._source.system.quantity).toBe(5);
    expect(f.items.get(bolts.itemUuid)!._source.system.quantity).toBe(4);
    expect(f.items.get(stones.itemUuid)!._source.system.quantity).toBe(3);
    expect(f.messages[0].whisper).toEqual(['gm']);
    expect(f.messages[0].flags.entries).toMatchObject([
      { ...arrows, ownerName: 'Archer', rolls: [1, 50, 51], recovered: 2 },
      { ...bolts, rolls: [100], recovered: 1 },
      { ...stones, rolls: [1], recovered: 0 },
    ]);
    expect(f.messages[0].flags.complete).toBe(true);
    expect(f.messages[0].content).toContain('data-action="undo-ammo-recovery"');
  });

  it('allows repeated recoveries and merges an earlier undo with newer shots', async () => {
    const arrows = entry('arrows', 50, 2);
    const f = setup([arrows]);
    rolls(1, 99, 1);
    await recoverAmmo(f.combat);
    await changeAmmoRecoveryQueue(f.combat, arrows, 1);
    await recoverAmmo(f.combat);
    await changeAmmoRecoveryQueue(f.combat, arrows, 1);

    await undoAmmoRecovery(f.messages[0] as unknown as ChatMessage);
    expect(f.items.get(arrows.itemUuid)!._source.system.quantity).toBe(4);
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([{ ...arrows, quantity: 3 }]);
    expect(f.messages[0].flags.undone).toBe(true);
    await expect(undoAmmoRecovery(f.messages[0] as unknown as ChatMessage)).rejects.toThrow();
  });

  it('serializes simultaneous Undo requests for the same recovery card', async () => {
    const arrows = entry('arrows', 100, 1);
    const f = setup([arrows]);
    rolls(1);
    await recoverAmmo(f.combat);
    const message = f.messages[0] as unknown as ChatMessage;
    const [first, second] = await Promise.allSettled([undoAmmoRecovery(message), undoAmmoRecovery(message)]);
    expect(first.status).toBe('fulfilled');
    expect(second.status).toBe('rejected');
    expect(f.items.get(arrows.itemUuid)!._source.system.quantity).toBe(3);
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([arrows]);
    expect(f.messages[0].flags.undone).toBe(true);
  });

  it('undoes recovered ammunition without restoring a deleted combat queue', async () => {
    const arrows = entry('arrows', 100, 1);
    const f = setup([arrows]);
    rolls(10);
    await recoverAmmo(f.combat);
    f.deleteCombat();
    await undoAmmoRecovery(f.messages[0] as unknown as ChatMessage);
    expect(f.items.get(arrows.itemUuid)!._source.system.quantity).toBe(3);
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([]);
  });

  it('leaves the queue intact and reports an unavailable stack', async () => {
    const arrows = entry('arrows', 50, 1);
    const f = setup([arrows]);
    f.items.delete(arrows.itemUuid);
    await expect(recoverAmmo(f.combat)).rejects.toThrow('unavailable');
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([arrows]);
    expect(f.messages).toHaveLength(0);
  });

  it('restores a queue entry when its quantity update fails', async () => {
    const arrows = entry('arrows', 100, 1);
    const f = setup([arrows]);
    f.items.get(arrows.itemUuid)!.update.mockResolvedValueOnce(undefined as never);
    rolls(1);
    await expect(recoverAmmo(f.combat)).rejects.toThrow('not accepted');
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([arrows]);
    expect(f.messages[0].flags.entries).toEqual([]);
  });

  it('keeps already recovered entries undoable when a later stack fails', async () => {
    const arrows = entry('arrows', 100, 1);
    const bolts = entry('bolts', 100, 1);
    const f = setup([arrows, bolts]);
    f.items.get(bolts.itemUuid)!.update.mockResolvedValueOnce(undefined as never);
    rolls(1, 1);
    await expect(recoverAmmo(f.combat)).rejects.toThrow('not accepted');
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([bolts]);
    expect(f.messages[0].flags.entries).toMatchObject([{ ...arrows, recovered: 1 }]);
    expect(f.messages[0].flags.complete).toBe(true);
    await undoAmmoRecovery(f.messages[0] as unknown as ChatMessage);
    expect(f.items.get(arrows.itemUuid)!._source.system.quantity).toBe(3);
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([bolts, arrows]);
  });

  it('does not undo when the recovered ammunition has already been spent', async () => {
    const arrows = entry('arrows', 100, 1);
    const f = setup([arrows]);
    rolls(1);
    await recoverAmmo(f.combat);
    f.items.get(arrows.itemUuid)!._source.system.quantity = 0;
    await expect(undoAmmoRecovery(f.messages[0] as unknown as ChatMessage)).rejects.toThrow('Not enough');
    expect(getAmmoRecoveryQueue(f.combat)).toEqual([]);
    expect(f.messages[0].flags.undone).toBe(false);
  });
});
