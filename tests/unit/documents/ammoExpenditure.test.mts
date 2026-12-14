// @vitest-environment happy-dom

import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { RANGED_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { Ammo } from '@items/physical/ammo/Ammo.mjs';
import {
  isRecoverableOutcome,
  planSettlement,
  refundProjectileAmmo,
  settleProjectileAmmo,
  settleProjectileHit,
} from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { getAmmoRecoveryQueue, unqueueRecoveryShots } from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { rollAmmoRecovery } from '@items/physical/ammo/logic/ammoRecoveryRoll.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fakeRecoveryCombat } from './fakeRecoveryCombat.mjs';

vi.hoisted(async () => {
  const handlebars = (await import('handlebars')).default;
  handlebars.registerHelper('localize', (key: string) => key);
  vi.stubGlobal('Handlebars', handlebars);
});

vi.mock('@items/physical/ammo/logic/ammoRecoveryRoll.mjs', () => ({ rollAmmoRecovery: vi.fn() }));

afterEach(() => {
  vi.mocked(rollAmmoRecovery).mockReset();
  vi.unstubAllGlobals();
});

const TOKEN_UUID = 'Scene.test.Token.archer';

function setup(quantity: number, options: { partyMember?: boolean; chance?: number; settings?: Partial<Record<string, boolean>> } = {}) {
  const ammo = {
    uuid: 'Actor.archer.Item.arrows', name: 'Arrows', type: 'ammo',
    system: { recoveryChance: options.chance ?? 50 }, _source: { system: { quantity } },
    update: vi.fn(async (data: Record<string, unknown>) => {
      ammo._source.system.quantity = data['system.quantity'] as number;
      actor.system.attacks.ammoOptions[0].quantity = ammo._source.system.quantity;
      return ammo;
    }),
  };
  const actor = {
    uuid: 'Actor.archer', name: 'Archer', items: [ammo],
    testUserPermission: () => true,
    system: {
      settings: { isPartyMember: options.partyMember ?? false },
      attacks: { ammoOptions: [{ itemUuid: ammo.uuid, ammoType: 'Arrow', quantity }] },
    },
  };
  const weapon = { actor, system: { actions: [{ _id: 'shot', type: RANGED_ACTION_TYPE.PROJECTILE, isAmmoRequired: true, allowedAmmoBaseTypes: new Set(['Arrow']) }] } };
  const messages = new Map<string, unknown>();
  function makeMessage(id: string, extra: Record<string, unknown> = {}) {
    const flags = {
      attackAttemptId: id, actionChainId: 'Actor.archer|Actor.archer.Item.bow|shot',
      attackerTokenUuid: TOKEN_UUID as string | null,
      selectedAmmo: { itemUuid: ammo.uuid, name: 'Arrows' } as { itemUuid: string; name: string } | null,
      ammoSpend: { status: 'pending', itemUuid: ammo.uuid } as { status: string; itemUuid: string | null; recovery?: unknown },
      ammoUnavailableWarning: null as string | null,
      warnings: [] as string[],
      targets: [{ actorUuid: 'Actor.defender', tokenUuid: null, targetImage: '', resolved: false, hit: null as boolean | null }],
      modifierList: [], expectedDamageModifierList: [], expectedDamageFormula: '1d6',
      critRange: 20, critMultiplier: 2, critConfirmTotal: null,
      ...extra,
    };
    const roll = { getTooltip: async () => '', isCriticalThreat: () => false };
    const message = {
      id, author: { id: 'owner' }, rolls: [roll], content: '',
      getFlag: () => flags,
      update: vi.fn(async (data: Record<string, unknown>) => {
        // Foundry merges object values into existing flags rather than replacing them.
        if ('flags.srd35e.attackCard.ammoSpend' in data) {
          flags.ammoSpend = foundry.utils.mergeObject(structuredClone(flags.ammoSpend), data['flags.srd35e.attackCard.ammoSpend'] as object);
        }
        for (const key of ['warnings', 'ammoUnavailableWarning'] as const) {
          const path = `flags.srd35e.attackCard.${key}`;
          if (path in data) Object.assign(flags, { [key]: data[path] });
        }
        if (typeof data.content === 'string') message.content = data.content;
        return message;
      }),
    };
    messages.set(id, message);
    return { flags, message: message as unknown as typeof message & ChatMessage, hit: () => { flags.targets[0] = { ...flags.targets[0], resolved: true, hit: true }; } };
  }
  const settings: Record<string, boolean> = {
    [COMBAT_KEYS.DISABLE_AMMO_TRACKING]: false, [COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY]: true, ...options.settings,
  };
  const gm = { id: 'gm', isGM: true };
  vi.stubGlobal('game', {
    user: gm, users: { activeGM: gm, get: (id: string) => id === 'owner' ? { id, isGM: false } : gm },
    messages: { get: (id: string) => messages.get(id) },
    i18n: { localize: (key: string) => key },
    settings: { get: (_scope: string, key: string) => settings[key] },
    combat: null,
  });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  let combat: CombatSrd35e | null = null;
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: (uuid: string) =>
    uuid === actor.uuid ? actor : uuid === 'Actor.archer.Item.bow' ? weapon : uuid === combat?.uuid ? combat : null } });
  return {
    ammo, actor, weapon, settings, makeMessage,
    startCombat: () => {
      combat = fakeRecoveryCombat([{ actor, token: { uuid: TOKEN_UUID } }]);
      (game as { combat: unknown }).combat = combat;
      return combat;
    },
  };
}

describe('ammunition recovery rules', () => {
  it.each([
    [false, 50, true],
    [true, 50, false],
    [true, 100, true],
    [false, 0, true],
  ])('hit=%s at %i%% is recoverable: %s', (hit, chance, expected) => {
    expect(isRecoverableOutcome(hit, chance)).toBe(expected);
  });

  it('plans settlement from tracking, availability, combat, and auto recovery', () => {
    const ammo = {} as Ammo;
    const combat = {} as CombatSrd35e;
    const base = { trackingDisabled: false, usableAmmo: ammo, recoveryCombat: null, partyMember: true, autoRecovery: true };
    expect(planSettlement({ ...base, trackingDisabled: true })).toEqual({ status: 'waived' });
    expect(planSettlement({ ...base, usableAmmo: null })).toEqual({ status: 'unavailable' });
    expect(planSettlement({ ...base, recoveryCombat: combat })).toEqual({ status: 'spent', ammo, tracking: 'combat', combat });
    expect(planSettlement(base)).toEqual({ status: 'spent', ammo, tracking: 'roll' });
    expect(planSettlement({ ...base, autoRecovery: false })).toEqual({ status: 'spent', ammo, tracking: 'none' });
    expect(planSettlement({ ...base, partyMember: false })).toEqual({ status: 'spent', ammo, tracking: 'none' });
  });
});

describe('projectile ammunition outside combat', () => {
  it.each([
    [0, false, 1],
    [50, true, 2],
    [100, true, 2],
  ])('rolls a party shot at %i%% (recovered: %s) and refunds it to the original quantity', async (chance, recovered, quantity) => {
    const f = setup(2, { partyMember: true, chance });
    vi.mocked(rollAmmoRecovery).mockResolvedValueOnce({ roll: recovered ? 1 : 100, recovered });
    const attack = f.makeMessage('outside');
    await settleProjectileAmmo('outside', 'owner');
    expect(rollAmmoRecovery).toHaveBeenCalledWith(chance);
    expect(f.ammo._source.system.quantity).toBe(quantity);
    await refundProjectileAmmo(attack.message);
    await refundProjectileAmmo(attack.message);
    expect(f.ammo._source.system.quantity).toBe(2);
    expect(attack.flags.ammoSpend.status).toBe('refunded');
  });

  it('does not recover when automatic recovery is off or the attacker is not a party member', async () => {
    const f = setup(2, { partyMember: true, settings: { [COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY]: false } });
    f.makeMessage('manual');
    await settleProjectileAmmo('manual', 'owner');
    f.settings[COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY] = true;
    f.actor.system.settings.isPartyMember = false;
    f.makeMessage('npc');
    await settleProjectileAmmo('npc', 'owner');
    expect(rollAmmoRecovery).not.toHaveBeenCalled();
    expect(f.ammo._source.system.quantity).toBe(0);
  });

  it.each([[50, 1], [100, 2]])('withdraws a recovered shot that later hits at %i%%', async (chance, quantity) => {
    const f = setup(2, { partyMember: true, chance });
    vi.mocked(rollAmmoRecovery).mockResolvedValueOnce({ roll: 1, recovered: true });
    const attack = f.makeMessage('outsideHit');
    await settleProjectileAmmo('outsideHit', 'owner');
    attack.hit();
    await settleProjectileHit('outsideHit');
    await settleProjectileHit('outsideHit');
    expect(f.ammo._source.system.quantity).toBe(quantity);
    await refundProjectileAmmo(attack.message);
    expect(f.ammo._source.system.quantity).toBe(2);
  });

  it('ignores a hit request when no target was hit', async () => {
    const f = setup(2, { partyMember: true });
    vi.mocked(rollAmmoRecovery).mockResolvedValueOnce({ roll: 1, recovered: true });
    f.makeMessage('miss');
    await settleProjectileAmmo('miss', 'owner');
    await settleProjectileHit('miss');
    expect(f.ammo._source.system.quantity).toBe(2);
  });

  it('warns and never makes the stack negative if recovered ammunition was already spent', async () => {
    const f = setup(1, { partyMember: true });
    vi.mocked(rollAmmoRecovery).mockResolvedValueOnce({ roll: 1, recovered: true });
    const attack = f.makeMessage('spentOutside');
    await settleProjectileAmmo('spentOutside', 'owner');
    f.ammo._source.system.quantity = 0;
    attack.hit();
    await settleProjectileHit('spentOutside');
    expect(f.ammo._source.system.quantity).toBe(0);
    expect(ui.notifications.warn).toHaveBeenCalledWith('srd35e.COMBAT.AMMO_RECOVERY.RecoveredAmmoAlreadySpent', { localize: true });
  });
});

describe('projectile ammunition in combat', () => {
  it('queues each party shot by attempt and removes a refunded miss', async () => {
    const f = setup(3, { partyMember: true });
    const combat = f.startCombat();
    const first = f.makeMessage('first');
    f.makeMessage('second');
    await settleProjectileAmmo('first', 'owner');
    await settleProjectileAmmo('second', 'owner');
    expect(getAmmoRecoveryQueue(combat)).toEqual({
      first: { ownerUuid: f.actor.uuid, itemUuid: f.ammo.uuid, name: 'Arrows', recoveryChance: 50 },
      second: { ownerUuid: f.actor.uuid, itemUuid: f.ammo.uuid, name: 'Arrows', recoveryChance: 50 },
    });
    expect(rollAmmoRecovery).not.toHaveBeenCalled();
    expect(first.flags.ammoSpend.recovery).toEqual({ recoveryChance: 50, combatUuid: combat.uuid });

    await refundProjectileAmmo(first.message);
    expect(Object.keys(getAmmoRecoveryQueue(combat))).toEqual(['second']);
    expect(f.ammo._source.system.quantity).toBe(2);
    expect(ui.notifications.warn).not.toHaveBeenCalled();
  });

  it.each([[50, 0], [100, 1]])('withdraws a hit at %i%% from the queue', async (chance, queued) => {
    const f = setup(2, { partyMember: true, chance });
    const combat = f.startCombat();
    const attack = f.makeMessage('shot');
    await settleProjectileAmmo('shot', 'owner');
    attack.hit();
    await settleProjectileHit('shot');
    expect(Object.keys(getAmmoRecoveryQueue(combat))).toHaveLength(queued);

    await refundProjectileAmmo(attack.message);
    expect(getAmmoRecoveryQueue(combat)).toEqual({});
    expect(f.ammo._source.system.quantity).toBe(2);
    expect(ui.notifications.warn).not.toHaveBeenCalled();
  });

  it('warns the GM when refunding a shot that was already recovered', async () => {
    const f = setup(3, { partyMember: true });
    const combat = f.startCombat();
    const attack = f.makeMessage('recovered');
    await settleProjectileAmmo('recovered', 'owner');
    await unqueueRecoveryShots(combat, ['recovered']);

    await refundProjectileAmmo(attack.message);
    expect(f.ammo._source.system.quantity).toBe(3);
    expect(ui.notifications.warn).toHaveBeenCalledWith('srd35e.COMBAT.AMMO_RECOVERY.AttackUndoCheck', {
      format: { owner: 'Archer', ammo: 'Arrows' },
    });
  });

  it('spends without queuing for non-party attackers', async () => {
    const f = setup(1);
    const combat = f.startCombat();
    f.makeMessage('npc');
    await settleProjectileAmmo('npc', 'owner');
    expect(f.ammo._source.system.quantity).toBe(0);
    expect(getAmmoRecoveryQueue(combat)).toEqual({});
  });

  it('drops the previous combat from recovery when a replay recovers outside combat', async () => {
    const f = setup(2, { partyMember: true });
    const combat = f.startCombat();
    const attack = f.makeMessage('first');
    await settleProjectileAmmo('first', 'owner');
    expect(attack.flags.ammoSpend.recovery).toEqual({ recoveryChance: 50, combatUuid: combat.uuid });

    (game as { combat: unknown }).combat = null;
    vi.mocked(rollAmmoRecovery).mockResolvedValueOnce({ roll: 1, recovered: true });
    Object.assign(attack.flags, { attackAttemptId: 'replay', ammoSpend: { ...attack.flags.ammoSpend, status: 'pending' } });
    await settleProjectileAmmo('first', 'owner');
    expect(attack.flags.ammoSpend.recovery).toEqual({ recoveryChance: 50, combatUuid: null });

    attack.hit();
    await settleProjectileHit('first');
    expect(f.ammo._source.system.quantity).toBe(0);
  });
});

describe('projectile ammunition settlement', () => {
  it('waives a pending shot without consuming or warning when tracking is disabled', async () => {
    const f = setup(2, { partyMember: true, settings: { [COMBAT_KEYS.DISABLE_AMMO_TRACKING]: true } });
    const attack = f.makeMessage('waived', {
      warnings: ['srd35e.COMBAT.AmmoUnavailable'], ammoUnavailableWarning: 'srd35e.COMBAT.AmmoUnavailable',
    });
    await settleProjectileAmmo('waived', 'owner');
    expect(attack.flags.ammoSpend).toEqual({ status: 'waived', itemUuid: f.ammo.uuid, recovery: null });
    expect(attack.flags.warnings).toEqual([]);
    expect(f.ammo.update).not.toHaveBeenCalled();
    expect(rollAmmoRecovery).not.toHaveBeenCalled();
  });

  it('spends a new attempt again after a refund', async () => {
    const f = setup(2);
    const attack = f.makeMessage('first');
    await settleProjectileAmmo('first', 'owner');
    await refundProjectileAmmo(attack.message);
    expect(f.ammo._source.system.quantity).toBe(2);
    Object.assign(attack.flags, { attackAttemptId: 'replay', ammoSpend: { ...attack.flags.ammoSpend, status: 'pending' } });
    await settleProjectileAmmo('first', 'owner');
    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(f.ammo._source.system.quantity).toBe(1);
  });

  it('does not consume a disallowed selection', async () => {
    const f = setup(3);
    f.weapon.system.actions[0].allowedAmmoBaseTypes.clear();
    const attack = f.makeMessage('stale');
    await settleProjectileAmmo('stale', 'owner');
    expect(attack.flags.ammoSpend.status).toBe('unavailable');
    expect(f.ammo.update).not.toHaveBeenCalled();
  });

  it('records an advisory when no ammunition was selected', async () => {
    const f = setup(3);
    const attack = f.makeMessage('unselected', { selectedAmmo: null, ammoSpend: { status: 'pending', itemUuid: null } });
    await settleProjectileAmmo('unselected', 'owner');
    expect(attack.flags.ammoSpend).toEqual({ status: 'unavailable', itemUuid: null, recovery: null });
    expect(attack.flags.warnings).toEqual(['srd35e.COMBAT.AmmoUnavailable']);
    expect(f.ammo.update).not.toHaveBeenCalled();
  });

  it('clears only the previous attempt’s ammunition warning after replay, even after a language change', async () => {
    const f = setup(0);
    const attack = f.makeMessage('first', { warnings: ['Other warning'] });
    await settleProjectileAmmo('first', 'owner');
    expect(attack.flags.warnings).toEqual(['Other warning', 'srd35e.COMBAT.AmmoUnavailable']);
    expect(attack.message.content).toContain('srd35e.COMBAT.AmmoUnavailable');

    f.ammo._source.system.quantity = 1;
    f.actor.system.attacks.ammoOptions[0].quantity = 1;
    Object.assign(attack.flags, { attackAttemptId: 'replay', ammoSpend: { ...attack.flags.ammoSpend, status: 'pending' } });
    vi.stubGlobal('game', {
      ...game,
      i18n: { localize: (key: string) => key === 'srd35e.COMBAT.AmmoUnavailable' ? 'Translated ammunition warning' : key },
    });
    await settleProjectileAmmo('first', 'owner');

    expect(f.ammo._source.system.quantity).toBe(0);
    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(attack.flags.ammoUnavailableWarning).toBeNull();
    expect(attack.flags.warnings).toEqual(['Other warning']);
    expect(attack.message.content).toContain('Other warning');
    expect(attack.message.content).not.toContain('srd35e.COMBAT.AmmoUnavailable');
  });

  it('rejects settlement on a client that is not the active GM', async () => {
    const f = setup(2);
    f.makeMessage('first');
    Object.assign(game.users, { activeGM: { id: 'other-gm', isGM: true } });
    await expect(settleProjectileAmmo('first', 'owner')).rejects.toThrow('Only the active GM');
    expect(f.ammo.update).not.toHaveBeenCalled();
  });
});
