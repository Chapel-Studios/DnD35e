import { createBonusRound, startBonusRound } from '@documents/combat/bonusRounds.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@actors/creature/index.mjs', () => ({ Creature: class Creature {} }));
const recoverAmmo = vi.hoisted(() => vi.fn());
vi.mock('@items/physical/ammo/logic/ammoRecovery.mjs', () => ({ recoverAmmo }));

const confirmEnd = vi.fn();
const chooseRecovery = vi.fn();

class CombatStub {
  round = 4;
  turn = 2;
  private readonly flags: Record<string, unknown> = {};

  getFlag(_scope: string, key: string): unknown { return this.flags[key]; }
  async setFlag(_scope: string, key: string, value: unknown): Promise<this> {
    this.flags[key] = structuredClone(value);
    return this;
  }
  async nextTurn(): Promise<this> { this.turn += 1; return this; }
  async nextRound(): Promise<this> { this.round += 1; return this; }
  async previousTurn(): Promise<this> { this.turn -= 1; return this; }
  async previousRound(): Promise<this> { this.round -= 1; return this; }
  async endCombat(): Promise<this> { this.round = 0; return this; }
  async delete(): Promise<this> { this.round = 0; return this; }
  async _preDelete(): Promise<boolean | void> {}
}

vi.stubGlobal('foundry', { ...foundry, documents: { ...foundry.documents, Combat: CombatStub } });
const { CombatSrd35e } = await import('@documents/combat/CombatSrd35e.mjs');
const { endActiveBonusRound, getBonusRounds } = await import('@documents/combat/bonusRoundStore.mjs');

function activeRound(id: string) {
  return startBonusRound(createBonusRound([], id, [
    { combatantId: 'a', grants: ['standard'] },
    { combatantId: 'b', grants: ['move'] },
  ]), id);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('game', {
    user: { id: 'gm', isGM: true }, users: { activeGM: { id: 'gm' } },
    settings: { get: vi.fn((_scope: string, key: string) => key !== 'disableAmmoTracking') },
    i18n: { localize: (key: string) => key },
  });
  vi.stubGlobal('foundry', {
    ...foundry,
    applications: { ...foundry.applications, api: { ...foundry.applications?.api, DialogV2: { confirm: confirmEnd, wait: chooseRecovery } } },
  });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn(), error: vi.fn() } });
});

describe('combat-end ammunition recovery', () => {
  const queued = {
    shot: { ownerUuid: 'Actor.archer', itemUuid: 'Actor.archer.Item.arrows', name: 'Arrows', recoveryChance: 50 },
  };

  it('uses the normal end flow without a recovery dialog when the queue is empty', async () => {
    const combat = new CombatSrd35e();
    await combat.endCombat();
    expect(combat.round).toBe(0);
    expect(confirmEnd).not.toHaveBeenCalled();
    expect(chooseRecovery).not.toHaveBeenCalled();
    expect(recoverAmmo).not.toHaveBeenCalled();
  });

  it('uses the normal end flow when ammunition tracking is disabled, even with shots queued', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'retrievableAmmo', queued);
    vi.mocked(game.settings.get).mockReturnValue(true);
    await combat.endCombat();
    expect(combat.round).toBe(0);
    expect(chooseRecovery).not.toHaveBeenCalled();
    expect(recoverAmmo).not.toHaveBeenCalled();
  });

  it('recovers only after the normal end confirmation is accepted', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'retrievableAmmo', queued);
    confirmEnd.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    recoverAmmo.mockImplementationOnce(async () => combat.setFlag('srd35e', 'retrievableAmmo', {}));
    await combat.endCombat();
    expect(combat.round).toBe(4);
    expect(recoverAmmo).not.toHaveBeenCalled();
    await combat.endCombat();
    expect(recoverAmmo).toHaveBeenCalledWith(combat);
    expect(combat.round).toBe(0);
  });

  it.each([
    ['recover', true, true],
    ['ignore', true, false],
    ['cancel', false, false],
    [null, false, false],
  ])('handles the manual end choice %s', async (choice, deleted, recovered) => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'retrievableAmmo', queued);
    vi.mocked(game.settings.get).mockReturnValue(false);
    chooseRecovery.mockResolvedValueOnce(choice);
    recoverAmmo.mockImplementationOnce(async () => combat.setFlag('srd35e', 'retrievableAmmo', {}));
    await combat.endCombat();
    expect(chooseRecovery).toHaveBeenCalledWith(expect.objectContaining({
      buttons: [
        expect.objectContaining({ action: 'recover' }),
        expect.objectContaining({ action: 'ignore' }),
        expect.objectContaining({ action: 'cancel', default: true }),
      ],
    }));
    expect(combat.round).toBe(deleted ? 0 : 4);
    expect(recoverAmmo).toHaveBeenCalledTimes(recovered ? 1 : 0);
  });

  it('keeps combat open and reports a recovery failure', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'retrievableAmmo', queued);
    confirmEnd.mockResolvedValueOnce(true);
    recoverAmmo.mockRejectedValueOnce(new Error('unavailable stack'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await combat.endCombat();
    expect(combat.round).toBe(4);
    expect(ui.notifications.error).toHaveBeenCalled();
    log.mockRestore();
  });

  it('keeps combat open when new ammunition remains after recovery', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'retrievableAmmo', queued);
    confirmEnd.mockResolvedValueOnce(true);
    recoverAmmo.mockResolvedValueOnce(undefined);
    await combat.endCombat();
    expect(combat.round).toBe(4);
    expect(ui.notifications.warn).toHaveBeenCalledWith('srd35e.COMBAT.AMMO_RECOVERY.NewAmmo', { localize: true });
  });
});

describe('combat navigation during bonus rounds', () => {
  it('blocks ending or deleting the encounter until the nested stack is ended', async () => {
    const combat = new CombatSrd35e();
    let rounds = createBonusRound(activeRound('parent'), 'child', [{ combatantId: 'b', grants: ['aoo'] }]);
    rounds[1].aoo = { provocationId: 'move', optedIn: ['b'] };
    rounds = startBonusRound(rounds, 'child');
    await combat.setFlag('srd35e', 'bonusRounds', rounds);
    await combat.endCombat();
    expect(combat.round).toBe(4);
    const preDelete = CombatSrd35e.prototype['_preDelete'];
    expect(await preDelete.call(combat, {}, {} as foundry.documents.BaseUser)).toBe(false);
    await endActiveBonusRound(combat, 'child');
    await combat.endCombat();
    expect(combat.round).toBe(4);
    await endActiveBonusRound(combat, 'parent');
    await combat.endCombat();
    expect(combat.round).toBe(0);
    expect(await preDelete.call(combat, {}, {} as foundry.documents.BaseUser)).toBeUndefined();
  });

  it('uses native navigation when no bonus round is active', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'bonusRounds', createBonusRound([], 'pending', [
      { combatantId: 'a', grants: ['standard'] },
    ]));
    await combat.nextTurn();
    expect([combat.round, combat.turn]).toEqual([4, 3]);
    await combat.nextRound();
    expect([combat.round, combat.turn]).toEqual([5, 3]);
    await combat.previousTurn();
    expect([combat.round, combat.turn]).toEqual([5, 2]);
    await combat.previousRound();
    expect([combat.round, combat.turn]).toEqual([4, 2]);
  });

  it('advances bonus participants without changing the normal turn or its state', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'bonusRounds', activeRound('one'));
    await combat.setFlag('srd35e', 'normalState', { movement: 15, remaining: 0 });

    await combat.nextTurn();
    expect(getBonusRounds(combat)[0]).toMatchObject({
      status: 'active', currentIndex: 1, participants: [{ statuses: ['completed'] }, { statuses: ['pending'] }],
    });
    await combat.nextRound();
    expect(getBonusRounds(combat)[0]).toMatchObject({ status: 'active', currentIndex: null });
    expect([combat.round, combat.turn]).toEqual([4, 2]);
    expect(combat.getFlag('srd35e', 'normalState')).toEqual({ movement: 15, remaining: 0 });
    await combat.nextTurn();
    expect([combat.round, combat.turn]).toEqual([4, 2]);
    await endActiveBonusRound(combat, 'one');
    await combat.nextTurn();
    expect([combat.round, combat.turn]).toEqual([4, 3]);
  });

  it('rewinds bonus participants without changing normal combat', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'bonusRounds', activeRound('one'));
    await combat.nextTurn();
    await combat.previousTurn();
    expect(getBonusRounds(combat)[0]).toMatchObject({
      status: 'active', currentIndex: 0, participants: [{ statuses: ['completed'] }, { statuses: ['pending'] }],
    });
    await combat.previousRound();
    expect([combat.round, combat.turn]).toEqual([4, 2]);
    expect(ui.notifications.warn).toHaveBeenCalledTimes(1);
  });

  it('round controls jump rounds without touching the normal turn', async () => {
    const combat = new CombatSrd35e();
    const active = startBonusRound(createBonusRound([], 'one', [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move'] },
    ], ['r1', 'r2', 'r3']), 'one');
    await combat.setFlag('srd35e', 'bonusRounds', active);
    await combat.nextRound();
    expect(getBonusRounds(combat)[0]).toMatchObject({
      currentRound: 1, currentIndex: 0, participants: [{ statuses: ['skipped', 'pending', 'pending'] }, { statuses: ['skipped', 'pending', 'pending'] }],
    });
    await combat.previousRound();
    expect(getBonusRounds(combat)[0]).toMatchObject({ currentRound: 0, currentIndex: 1 });
    expect([combat.round, combat.turn]).toEqual([4, 2]);
  });

  it('reports an unavailable GM and warns when another GM tries to advance', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'bonusRounds', activeRound('one'));
    vi.stubGlobal('game', {
      user: { id: 'player', isGM: false }, users: { activeGM: null },
      i18n: { localize: (key: string) => key },
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await combat.nextTurn();
    vi.stubGlobal('game', { user: { id: 'gm2', isGM: true }, users: { activeGM: { id: 'gm' } } });
    await combat.nextRound();
    expect(getBonusRounds(combat)[0]).toMatchObject({ status: 'active', currentIndex: 0 });
    expect([combat.round, combat.turn]).toEqual([4, 2]);
    expect(ui.notifications.warn).toHaveBeenCalledTimes(1);
    expect(ui.notifications.error).toHaveBeenCalledWith('srd35e.GM_REQUEST.NoActiveGm');
    log.mockRestore();
  });

  it('rejects conflicting active rounds without advancing normal combat', async () => {
    const combat = new CombatSrd35e();
    await combat.setFlag('srd35e', 'bonusRounds', [...activeRound('one'), ...activeRound('two')]);
    await expect(combat.nextTurn()).rejects.toThrow('Multiple bonus rounds');
    expect([combat.round, combat.turn]).toEqual([4, 2]);
  });
});
