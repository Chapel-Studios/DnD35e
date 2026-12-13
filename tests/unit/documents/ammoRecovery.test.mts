// @vitest-environment happy-dom

import { recoverAmmo, undoAmmoRecovery } from '@items/physical/ammo/logic/ammoRecovery.mjs';
import type { AmmoRecoveryShot } from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { getAmmoRecoveryQueue, queueRecoveryShots } from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { rollAmmoRecovery } from '@items/physical/ammo/logic/ammoRecoveryRoll.mjs';
import type { AmmoRecoveryCardFlags } from '@source/dice/chatCards/ammoRecoveryCard/ammoRecoveryCardData.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fakeRecoveryCombat } from './fakeRecoveryCombat.mjs';

vi.hoisted(async () => {
  // Recompile cached card templates with real Handlebars, not the shared setup stub.
  vi.resetModules();
  const handlebars = (await import('handlebars')).default;
  handlebars.registerHelper('localize', (key: string) => key);
  vi.stubGlobal('Handlebars', handlebars);
});

vi.mock('@items/physical/ammo/logic/ammoRecoveryRoll.mjs', () => ({ rollAmmoRecovery: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

interface TestAmmo {
  uuid: string;
  name: string;
  type: string;
  actor: { uuid: string; name: string };
  _source: { system: { quantity: number } };
  update: ReturnType<typeof vi.fn>;
}

function setup() {
  const combat = fakeRecoveryCombat();
  const actor = { uuid: 'Actor.archer', name: 'Archer', items: [] as TestAmmo[] };
  function makeAmmo(name: string, quantity = 3): TestAmmo {
    const ammo: TestAmmo = {
      uuid: `Actor.archer.Item.${name}`, name, type: 'ammo', actor, _source: { system: { quantity } },
      update: vi.fn(async (data: Record<string, number>) => {
        ammo._source.system.quantity = data['system.quantity'];
        return ammo;
      }),
    };
    actor.items.push(ammo);
    return ammo;
  }
  const messages: TestMessage[] = [];
  class TestMessage {
    id = `message${messages.length}`;
    content: string;
    whisper: string[];
    flags: AmmoRecoveryCardFlags;

    constructor(data: { content: string; whisper: string[]; flags: { srd35e: { ammoRecoveryCard: AmmoRecoveryCardFlags } } }) {
      this.content = data.content;
      this.whisper = data.whisper;
      this.flags = structuredClone(data.flags.srd35e.ammoRecoveryCard);
    }

    toObject() { return this; }
    getFlag() { return this.flags; }
    async update(data: Record<string, unknown>) {
      this.content = data.content as string;
      this.flags = structuredClone(data['flags.srd35e.ammoRecoveryCard'] as AmmoRecoveryCardFlags);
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
  const settings: Record<string, boolean> = { disableAmmoTracking: false };
  vi.stubGlobal('game', {
    user: gm, users, i18n: { format: (key: string, values: object) => `${key} ${JSON.stringify(values)}` },
    settings: { get: (_scope: string, key: string) => settings[key] },
  });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('ChatMessage', TestMessage);
  let combatExists = true;
  vi.stubGlobal('foundry', { ...foundry, utils: {
    ...foundry.utils,
    fromUuidSync: (uuid: string) => uuid === combat.uuid ? (combatExists ? combat : null) : uuid === actor.uuid ? actor : null,
  } });
  return {
    combat, makeAmmo, messages, settings,
    deleteCombat: () => { combatExists = false; },
    card: (index = 0) => messages[index] as unknown as ChatMessage,
  };
}

function shot(name: string, recoveryChance: number): AmmoRecoveryShot {
  return { ownerUuid: 'Actor.archer', itemUuid: `Actor.archer.Item.${name}`, name, recoveryChance };
}

function rolls(...values: number[]) {
  for (const roll of values) vi.mocked(rollAmmoRecovery).mockImplementationOnce(async chance => ({ roll, recovered: roll <= chance }));
}

describe('ammunition recovery', () => {
  it('rolls each queued shot per stack, updates the exact stacks, and records the details', async () => {
    const f = setup();
    const arrows = f.makeAmmo('arrows');
    const bolts = f.makeAmmo('bolts');
    const stones = f.makeAmmo('stones');
    await queueRecoveryShots(f.combat, {
      a1: shot('arrows', 50), a2: shot('arrows', 50), a3: shot('arrows', 50), b1: shot('bolts', 100), s1: shot('stones', 0),
    });
    rolls(1, 50, 51, 100, 1);

    await recoverAmmo(f.combat);

    expect(getAmmoRecoveryQueue(f.combat)).toEqual({});
    expect(arrows._source.system.quantity).toBe(5);
    expect(bolts._source.system.quantity).toBe(4);
    expect(stones._source.system.quantity).toBe(3);
    expect(f.messages[0].whisper).toEqual(['gm']);
    expect(f.messages[0].flags.entries).toMatchObject([
      { ownerUuid: 'Actor.archer', ownerName: 'Archer', itemUuid: arrows.uuid, recoveryChances: [50], quantity: 3, rolls: [1, 50, 51], recovered: 2 },
      { itemUuid: bolts.uuid, recoveryChances: [100], quantity: 1, rolls: [100], recovered: 1 },
      { itemUuid: stones.uuid, recoveryChances: [0], quantity: 1, rolls: [1], recovered: 0 },
    ]);
    expect(f.messages[0].content).toContain('data-action="undo-ammo-recovery"');
  });

  it('batches every queued shot from one stack into a single update, even with mixed chances', async () => {
    const f = setup();
    const arrows = f.makeAmmo('arrows', 1);
    await queueRecoveryShots(f.combat, { a1: shot('arrows', 50), a2: shot('arrows', 100), a3: shot('arrows', 50) });
    rolls(10, 99, 99);

    await recoverAmmo(f.combat);
    expect(arrows.update).toHaveBeenCalledOnce();
    expect(arrows._source.system.quantity).toBe(3);
    expect(f.messages[0].flags.entries).toMatchObject([{ recoveryChances: [50, 100], quantity: 3, rolls: [10, 99, 99], recovered: 2 }]);

    arrows._source.system.quantity = 1;
    await expect(undoAmmoRecovery(f.card())).rejects.toThrow('Not enough');
    expect(arrows.update).toHaveBeenCalledOnce();
  });

  it('leaves the queue alone when ammunition tracking is disabled', async () => {
    const f = setup();
    f.makeAmmo('arrows');
    await queueRecoveryShots(f.combat, { first: shot('arrows', 50) });
    f.settings.disableAmmoTracking = true;
    await recoverAmmo(f.combat);
    expect(rollAmmoRecovery).not.toHaveBeenCalled();
    expect(Object.keys(getAmmoRecoveryQueue(f.combat))).toEqual(['first']);
    expect(f.messages).toHaveLength(0);
  });

  it('recovers again after Undo restores earlier shots alongside newer ones', async () => {
    const f = setup();
    const arrows = f.makeAmmo('arrows');
    await queueRecoveryShots(f.combat, { first: shot('arrows', 50) });
    rolls(1);
    await recoverAmmo(f.combat);
    await queueRecoveryShots(f.combat, { second: shot('arrows', 50) });

    await undoAmmoRecovery(f.card());
    expect(arrows._source.system.quantity).toBe(3);
    expect(Object.keys(getAmmoRecoveryQueue(f.combat)).sort()).toEqual(['first', 'second']);
    expect(f.messages[0].flags.undone).toBe(true);
    expect(f.messages[0].content).toContain('srd35e.COMBAT.AMMO_RECOVERY.Undone');
    expect(f.messages[0].content).not.toContain('data-action="undo-ammo-recovery"');
    await expect(undoAmmoRecovery(f.card())).rejects.toThrow();

    rolls(1, 99);
    await recoverAmmo(f.combat);
    expect(arrows._source.system.quantity).toBe(4);
    expect(f.messages[1].flags.entries[0]).toMatchObject({ quantity: 2, recovered: 1 });
  });

  it('undoes recovered quantities without re-queuing into a deleted combat', async () => {
    const f = setup();
    const arrows = f.makeAmmo('arrows');
    await queueRecoveryShots(f.combat, { first: shot('arrows', 100) });
    rolls(10);
    await recoverAmmo(f.combat);
    f.deleteCombat();
    await undoAmmoRecovery(f.card());
    expect(arrows._source.system.quantity).toBe(3);
    expect(getAmmoRecoveryQueue(f.combat)).toEqual({});
  });

  it('discards shots whose stack no longer exists and warns the GM', async () => {
    const f = setup();
    await queueRecoveryShots(f.combat, { first: shot('arrows', 50) });
    await recoverAmmo(f.combat);
    expect(getAmmoRecoveryQueue(f.combat)).toEqual({});
    expect(ui.notifications.warn).toHaveBeenCalledWith('srd35e.COMBAT.AMMO_RECOVERY.StackUnavailable', { format: { ammo: 'arrows' } });
    expect(rollAmmoRecovery).not.toHaveBeenCalled();
  });

  it('refuses Undo when the recovered ammunition has already been spent', async () => {
    const f = setup();
    const arrows = f.makeAmmo('arrows');
    await queueRecoveryShots(f.combat, { first: shot('arrows', 100) });
    rolls(1);
    await recoverAmmo(f.combat);
    arrows._source.system.quantity = 0;
    await expect(undoAmmoRecovery(f.card())).rejects.toThrow('Not enough');
    expect(getAmmoRecoveryQueue(f.combat)).toEqual({});
    expect(f.messages[0].flags.undone).toBe(false);
  });
});
