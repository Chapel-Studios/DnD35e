import { RANGED_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { refundProjectileAmmo, settleProjectileAmmo } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@source/dice/chatCards/attackRollCard/attackRollCard.mjs', () => ({
  appendAttackCardWarnings: vi.fn(async (message: { warnings: string[] }, warnings: string[]) => { message.warnings.push(...warnings); }),
}));

afterEach(() => vi.unstubAllGlobals());

function setup(quantity: number) {
  const receipts: Record<string, string> = {};
  const ammo = {
    uuid: 'Actor.archer.Item.arrows', type: 'ammo', _source: { system: { quantity } },
    getFlag: (_scope: string, key: string) => receipts[key],
    update: vi.fn(async (data: Record<string, unknown>) => {
      ammo._source.system.quantity = data['system.quantity'] as number;
      const key = Object.keys(data).find(path => path.startsWith('flags.srd35e.ammoExpenditures.'))!;
      receipts[key.slice('flags.srd35e.'.length)] = data[key] as string;
      actor.system.attacks.ammoOptions[0].quantity = ammo._source.system.quantity;
      return ammo;
    }),
  };
  const actor = {
    uuid: 'Actor.archer', items: [ammo],
    testUserPermission: () => true,
    system: { attacks: { ammoOptions: [{ itemUuid: ammo.uuid, ammoType: 'Arrow', quantity }] } },
  };
  const weapon = { actor, system: { actions: [{ _id: 'shot', type: RANGED_ACTION_TYPE.PROJECTILE, isAmmoRequired: true, allowedAmmoBaseTypes: new Set(['Arrow']) }] } };
  const messages = new Map<string, ReturnType<typeof makeMessage>>();
  function makeMessage(id: string) {
    const flags = {
      attackAttemptId: id, actionChainId: 'Actor.archer|Actor.archer.Item.bow|shot',
      selectedAmmo: { itemUuid: ammo.uuid, name: 'Arrows' },
      ammoSpend: { status: 'pending', itemUuid: ammo.uuid },
    };
    const message = {
      id, author: { id: 'owner' }, warnings: [] as string[],
      getFlag: () => flags,
      update: vi.fn(async (data: Record<string, unknown>) => {
        Object.assign(flags, { ammoSpend: data['flags.srd35e.attackCard.ammoSpend'] });
        return message;
      }),
    };
    messages.set(id, { flags, message });
    return { flags, message };
  }
  const gm = { id: 'gm', isGM: true };
  vi.stubGlobal('game', {
    user: gm, users: { activeGM: gm, get: (id: string) => id === 'owner' ? { id, isGM: false } : gm },
    messages: { get: (id: string) => messages.get(id)?.message },
    i18n: { localize: (key: string) => key },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: (uuid: string) =>
    uuid === actor.uuid ? actor : uuid === 'Actor.archer.Item.bow' ? weapon : null } });
  return { ammo, actor, weapon, makeMessage };
}

describe('projectile ammunition expenditure', () => {
  it('serializes competing attacks and records a depleted-stack warning instead of overspending', async () => {
    const { ammo, makeMessage } = setup(1);
    const first = makeMessage('first');
    const second = makeMessage('second');
    await Promise.all([settleProjectileAmmo('first', 'owner'), settleProjectileAmmo('second', 'owner')]);
    expect(ammo._source.system.quantity).toBe(0);
    expect(first.flags.ammoSpend.status).toBe('spent');
    expect(second.flags.ammoSpend.status).toBe('unavailable');
    expect(second.message.warnings).toEqual(['srd35e.COMBAT.AmmoUnavailable']);
    await settleProjectileAmmo('first', 'owner');
    expect(ammo.update).toHaveBeenCalledOnce();
  });

  it('refunds the recorded shot exactly once and spends it again for a new attempt', async () => {
    const { ammo, makeMessage } = setup(2);
    const first = makeMessage('first');
    await settleProjectileAmmo('first', 'owner');
    await refundProjectileAmmo(first.flags as unknown as AttackCardFlags);
    await refundProjectileAmmo(first.flags as unknown as AttackCardFlags);
    expect(ammo._source.system.quantity).toBe(2);
    const replay = makeMessage('replay');
    await settleProjectileAmmo('replay', 'owner');
    expect(replay.flags.ammoSpend.status).toBe('spent');
    expect(ammo._source.system.quantity).toBe(1);
  });

  it('does not consume a stale or disallowed selection', async () => {
    const { ammo, weapon, makeMessage } = setup(3);
    weapon.system.actions[0].allowedAmmoBaseTypes.clear();
    const attack = makeMessage('stale');
    await settleProjectileAmmo('stale', 'owner');
    expect(attack.flags.ammoSpend.status).toBe('unavailable');
    expect(ammo.update).not.toHaveBeenCalled();
  });

  it('records an advisory when no ammunition was selected', async () => {
    const { ammo, makeMessage } = setup(3);
    const attack = makeMessage('unselected');
    Object.assign(attack.flags, { selectedAmmo: null, ammoSpend: { status: 'pending', itemUuid: null } });
    await settleProjectileAmmo('unselected', 'owner');
    expect(attack.flags.ammoSpend).toEqual({ status: 'unavailable', itemUuid: null });
    expect(attack.message.warnings).toEqual(['srd35e.COMBAT.AmmoUnavailable']);
    expect(ammo.update).not.toHaveBeenCalled();
  });

  it('recovers a completed spend if updating the attack card initially fails', async () => {
    const { ammo, makeMessage } = setup(2);
    const attack = makeMessage('retry');
    attack.message.update.mockRejectedValueOnce(new Error('message update failed'));
    await expect(settleProjectileAmmo('retry', 'owner')).rejects.toThrow('message update failed');
    expect(ammo._source.system.quantity).toBe(1);
    await settleProjectileAmmo('retry', 'owner');
    expect(ammo._source.system.quantity).toBe(1);
    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(ammo.update).toHaveBeenCalledOnce();
  });

  it('treats a cancelled attack-card update as a failure and retries without spending twice', async () => {
    const { ammo, makeMessage } = setup(2);
    const attack = makeMessage('cancelled');
    attack.message.update.mockResolvedValueOnce(undefined as never);
    await expect(settleProjectileAmmo('cancelled', 'owner')).rejects.toThrow('could not be recorded');
    expect(ammo._source.system.quantity).toBe(1);
    await settleProjectileAmmo('cancelled', 'owner');
    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(ammo.update).toHaveBeenCalledOnce();
  });
});
