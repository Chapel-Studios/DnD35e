// @vitest-environment happy-dom

import { RANGED_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { refundProjectileAmmo, settleProjectileAmmo } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(async () => {
  const handlebars = (await import('handlebars')).default;
  handlebars.registerHelper('localize', (key: string) => key);
  vi.stubGlobal('Handlebars', handlebars);
});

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
      ammoUnavailableWarning: null as string | null,
      warnings: [] as string[],
      targets: [], modifierList: [], expectedDamageModifierList: [], expectedDamageFormula: '1d6',
      critRange: 20, critMultiplier: 2, critConfirmTotal: null,
    };
    const roll = { getTooltip: async () => '', isCriticalThreat: () => false };
    const message = {
      id, author: { id: 'owner' }, rolls: [roll], content: '',
      getFlag: () => flags,
      update: vi.fn(async (data: Record<string, unknown>) => {
        if ('flags.srd35e.attackCard.ammoSpend' in data) {
          Object.assign(flags, { ammoSpend: data['flags.srd35e.attackCard.ammoSpend'] });
        }
        if ('flags.srd35e.attackCard.warnings' in data) {
          Object.assign(flags, { warnings: data['flags.srd35e.attackCard.warnings'] });
        }
        if ('flags.srd35e.attackCard.ammoUnavailableWarning' in data) {
          Object.assign(flags, { ammoUnavailableWarning: data['flags.srd35e.attackCard.ammoUnavailableWarning'] });
        }
        if (typeof data.content === 'string') message.content = data.content;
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
    settings: { get: () => false },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: (uuid: string) =>
    uuid === actor.uuid ? actor : uuid === 'Actor.archer.Item.bow' ? weapon : null } });
  return { ammo, actor, weapon, makeMessage };
}

describe('projectile ammunition expenditure', () => {
  it('waives pending expenditure without consuming or warning when tracking is disabled', async () => {
    const { ammo, makeMessage } = setup(2);
    const attack = makeMessage('waived');
    attack.flags.warnings = ['srd35e.COMBAT.AmmoUnavailable'];
    attack.flags.ammoUnavailableWarning = 'srd35e.COMBAT.AmmoUnavailable';
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });

    await settleProjectileAmmo('waived', 'owner');

    expect(attack.flags.ammoSpend).toEqual({ status: 'waived', itemUuid: ammo.uuid });
    expect(attack.flags.warnings).toEqual([]);
    expect(ammo.update).not.toHaveBeenCalled();
  });

  it('records an already-completed spend before honoring a newly disabled setting', async () => {
    const { ammo, makeMessage } = setup(2);
    const attack = makeMessage('retryDisabled');
    attack.message.update.mockRejectedValueOnce(new Error('message update failed'));
    await expect(settleProjectileAmmo('retryDisabled', 'owner')).rejects.toThrow('message update failed');
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });

    await settleProjectileAmmo('retryDisabled', 'owner');
    await refundProjectileAmmo(attack.flags as unknown as AttackCardFlags);
    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(ammo._source.system.quantity).toBe(2);
  });

  it('revalidates a waived shot when tracking is re-enabled for replay', async () => {
    const { ammo, makeMessage } = setup(2);
    const attack = makeMessage('replayWaived');
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
    await settleProjectileAmmo('replayWaived', 'owner');
    expect(attack.flags.ammoSpend.status).toBe('waived');

    attack.flags.attackAttemptId = 'newAttempt';
    attack.flags.ammoSpend.status = 'pending';
    vi.stubGlobal('game', { ...game, settings: { get: () => false } });
    await settleProjectileAmmo('replayWaived', 'owner');

    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(ammo._source.system.quantity).toBe(1);
  });

  it('serializes competing attacks and records a depleted-stack warning instead of overspending', async () => {
    const { ammo, makeMessage } = setup(1);
    const first = makeMessage('first');
    const second = makeMessage('second');
    await Promise.all([settleProjectileAmmo('first', 'owner'), settleProjectileAmmo('second', 'owner')]);
    expect(ammo._source.system.quantity).toBe(0);
    expect(first.flags.ammoSpend.status).toBe('spent');
    expect(second.flags.ammoSpend.status).toBe('unavailable');
    expect(second.flags.warnings).toEqual(['srd35e.COMBAT.AmmoUnavailable']);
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
    expect(attack.flags.warnings).toEqual(['srd35e.COMBAT.AmmoUnavailable']);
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

  it('clears only the previous attempt’s ammunition warning after successful replay, even after a language change', async () => {
    const { ammo, actor, makeMessage } = setup(0);
    const attack = makeMessage('first');
    attack.flags.warnings = ['Other warning'];
    await settleProjectileAmmo('first', 'owner');
    expect(attack.flags.warnings).toEqual(['Other warning', 'srd35e.COMBAT.AmmoUnavailable']);
    expect(attack.message.content).toContain('srd35e.COMBAT.AmmoUnavailable');

    ammo._source.system.quantity = 1;
    actor.system.attacks.ammoOptions[0].quantity = 1;
    attack.flags.attackAttemptId = 'replay';
    attack.flags.ammoSpend.status = 'pending';
    vi.stubGlobal('game', {
      ...game,
      i18n: { localize: (key: string) => key === 'srd35e.COMBAT.AmmoUnavailable' ? 'Translated ammunition warning' : key },
    });
    await settleProjectileAmmo('first', 'owner');

    expect(ammo._source.system.quantity).toBe(0);
    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(attack.flags.ammoUnavailableWarning).toBeNull();
    expect(attack.flags.warnings).toEqual(['Other warning']);
    expect(attack.message.content).toContain('Other warning');
    expect(attack.message.content).not.toContain('srd35e.COMBAT.AmmoUnavailable');
    expect(attack.message.update).toHaveBeenLastCalledWith(expect.objectContaining({
      'flags.srd35e.attackCard.ammoSpend': { status: 'spent', itemUuid: ammo.uuid },
      'flags.srd35e.attackCard.warnings': ['Other warning'],
      content: expect.not.stringContaining('srd35e.COMBAT.AmmoUnavailable'),
    }));
  });

  it('clears a stale warning when retrying a spend whose card update failed', async () => {
    const { ammo, makeMessage } = setup(1);
    const attack = makeMessage('retryWarning');
    attack.flags.warnings = ['Other warning', 'srd35e.COMBAT.AmmoUnavailable'];
    attack.flags.ammoUnavailableWarning = 'srd35e.COMBAT.AmmoUnavailable';
    attack.message.update.mockRejectedValueOnce(new Error('message update failed'));

    await expect(settleProjectileAmmo('retryWarning', 'owner')).rejects.toThrow('message update failed');
    expect(ammo._source.system.quantity).toBe(0);
    await settleProjectileAmmo('retryWarning', 'owner');
    expect(ammo.update).toHaveBeenCalledOnce();
    expect(attack.flags.ammoSpend.status).toBe('spent');
    expect(attack.flags.warnings).toEqual(['Other warning']);
    expect(attack.message.content).toContain('Other warning');
    expect(attack.message.content).not.toContain('srd35e.COMBAT.AmmoUnavailable');
  });

  it.each(['settlement', 'refund'])('rejects a queued %s after active GM authority changes', async operation => {
    const { ammo, makeMessage } = setup(2);
    const first = makeMessage('first');
    const second = makeMessage('second');
    const originalUpdate = ammo.update.getMockImplementation()!;
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const began = new Promise<void>(resolve => { started = resolve; });
    ammo.update.mockImplementationOnce(async data => {
      started();
      await gate;
      return originalUpdate(data);
    });

    const firstSettlement = settleProjectileAmmo('first', 'owner');
    await began;
    const queued = operation === 'settlement'
      ? settleProjectileAmmo('second', 'owner')
      : refundProjectileAmmo({ ...first.flags, ammoSpend: { status: 'spent', itemUuid: ammo.uuid } } as unknown as AttackCardFlags);
    const outcome = queued.then(() => null, (error: Error) => error);
    Object.assign(game.users, { activeGM: { id: 'other-gm', isGM: true } });
    release();

    await firstSettlement;
    expect(await outcome).toEqual(expect.objectContaining({ message: 'Only the active GM can modify ammunition.' }));
    expect(ammo.update).toHaveBeenCalledOnce();
    expect(ammo._source.system.quantity).toBe(1);
    expect(first.flags.ammoSpend.status).toBe('spent');
    expect(second.flags.ammoSpend.status).toBe('pending');
  });
});
