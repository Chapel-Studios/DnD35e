import { Creature } from '@actors/creature/Creature.mjs';
import type { AoOProvocation } from '@documents/combat/aoo/provocations.mjs';
import { persistAoOProvocations, respondToAoOCard } from '@documents/combat/aoo/rounds.mjs';
import { createPendingBonusRound, editPendingBonusRound, getBonusRounds, runBonusRoundTask } from '@documents/combat/bonusRoundStore.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@source/dice/chatCards/aooCard/aooCard.mjs', () => ({ createAoOCard: vi.fn(async () => {}) }));

function setup() {
  const scene = { id: 'scene' };
  const flags: Record<string, unknown> = {};
  const pools = { first: 1, second: 1, mover: 1 };
  const combatants = new Map<string, CombatantDnd35e>();
  const combat = {
    id: 'combat', started: true, scene,
    combatants,
    getFlag: (_scope: string, key: string) => foundry.utils.getProperty(flags, key),
    setFlag: async (_scope: string, key: string, value: unknown) => { foundry.utils.setProperty(flags, key, structuredClone(value)); },
    update: async (changes: Record<string, unknown>) => {
      for (const [path, value] of Object.entries(changes)) {
        foundry.utils.setProperty(flags, path.replace('flags.dnd35e.', ''), structuredClone(value));
      }
    },
  } as unknown as CombatDnd35e;
  for (const id of ['first', 'second', 'mover'] as const) {
    const actor = Object.defineProperties(Object.create(Creature.prototype), {
      system: { value: { bab: 4, aooCount: 1, actions: { attack: { isTopLevel: true, canBeUsedAsAoO: true } } } },
      statuses: { value: new Set<string>() },
    });
    combatants.set(id, {
      id, combat, actor,
      token: { uuid: `Scene.scene.Token.${id}`, parent: scene, disposition: id === 'mover' ? 1 : -1 },
      testUserPermission: (user: { id: string }) => user.id === id,
      getFlag: () => ({ actions: { aoo: pools[id] } }),
    } as unknown as CombatantDnd35e);
  }
  const position = { x: 0, y: 0, elevation: 0, width: 1, height: 1 };
  const record: AoOProvocation = {
    id: 'move', kind: 'movement', state: 'pending', provokerCombatantId: 'mover',
    provokerTokenUuid: 'Scene.scene.Token.mover', bonusBudgetId: null, segments: [],
    opportunities: ['second', 'first'].map((id, index) => ({
      combatantId: id, tokenUuid: `Scene.scene.Token.${id}`, pathIndex: index, initiativeOrder: index,
      movementId: 'move', position, reactorPosition: position,
    })),
  };
  let nextId = 0;
  const identity = { combatId: combat.id, roundId: 'round1' };
  const message = { author: { isGM: true }, getFlag: () => identity };
  vi.stubGlobal('game', {
    ...game, user: { id: 'gm', isGM: true }, combats: new Map([[combat.id, combat]]),
    users: { activeGM: { id: 'gm' }, get: (id: string) => ({ id, isGM: id === 'gm' }) },
    messages: { get: () => message },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => `round${++nextId}` } });
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1 } });
  const persist = () => runBonusRoundTask(combat, () => persistAoOProvocations(combat, [record]));
  return { combat, combatants, pools, record, persist, identity, message };
}

afterEach(() => vi.unstubAllGlobals());

describe('AoO invitation rounds', () => {
  it('creates one stable round only after protection is lost and keeps later actions separate', async () => {
    const { combat, record, persist } = setup();
    record.state = 'protected';
    await persist();
    expect(getBonusRounds(combat)).toEqual([]);
    record.state = 'pending';
    await persist();
    await persist();
    expect(getBonusRounds(combat)).toMatchObject([{ id: 'round1', aoo: { provocationId: 'move', optedIn: [] } }]);
    await runBonusRoundTask(combat, () => persistAoOProvocations(combat, [record, { ...record, id: 'stand', kind: 'standUp' }]));
    expect(getBonusRounds(combat).map(round => round.id)).toEqual(['round1', 'round2']);
  });

  it('serializes multiple owners and duplicate opt-ins without allowing another owner or player start', async () => {
    const { combat, persist } = setup();
    await persist();
    await expect(respondToAoOCard('card', 'first', true, 'second')).rejects.toThrow('cannot respond');
    await expect(respondToAoOCard('card', null, false, 'first')).rejects.toThrow('Only a GM');
    await Promise.all([
      respondToAoOCard('card', 'first', true, 'first'),
      respondToAoOCard('card', 'second', true, 'second'),
      respondToAoOCard('card', 'first', true, 'first'),
    ]);
    expect(getBonusRounds(combat)[0].aoo?.optedIn).toEqual(['first', 'second']);
    await respondToAoOCard('card', 'first', false, 'gm');
    expect(getBonusRounds(combat)[0].aoo?.optedIn).toEqual(['second']);
    await respondToAoOCard('card', 'first', true, 'first');
    await respondToAoOCard('card', null, false, 'gm');
    expect(getBonusRounds(combat)[0].participants.map(participant => participant.combatantId)).toEqual(['second', 'first']);
  });

  it('starts only the original card round in path order, filtering exhausted opt-ins without spending pools', async () => {
    const { combat, pools, persist } = setup();
    await persist();
    const other = await createPendingBonusRound(combat, [{ combatantId: 'mover', grants: ['move'] }]);
    await respondToAoOCard('card', 'first', true, 'gm');
    await respondToAoOCard('card', 'second', true, 'gm');
    pools.first = 0;
    await respondToAoOCard('card', null, false, 'gm');
    expect(getBonusRounds(combat)).toMatchObject([
      { id: 'round1', status: 'active', participants: [{ combatantId: 'second', grants: ['aoo'] }] },
      { id: other, status: 'pending' },
    ]);
    expect(getBonusRounds(combat)[0].participants).toHaveLength(1);
    expect(getBonusRoundBudget(combat.combatants.get('second')!, 'round1').aooAvailable).toBe(true);
    expect(pools.second).toBe(1);
    await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('not pending');
  });

  it('rejects stale, forged and ineffective responses and does not allow generic editing to bypass opt-in', async () => {
    const { combat, combatants, record, persist, message } = setup();
    await persist();
    await expect(editPendingBonusRound(combat, 'round1', 0, [{ combatantId: 'first', grants: ['fullRound'] }], 1))
      .rejects.toThrow('opportunity card');
    combatants.get('first')!.actor!.statuses.add('totalDefense');
    await expect(respondToAoOCard('card', 'first', true, 'first')).rejects.toThrow('cannot respond');
    combatants.get('first')!.actor!.statuses.clear();
    const firstActor = combatants.get('first')!.actor;
    if (!(firstActor instanceof Creature)) throw new Error('Missing fixture creature');
    firstActor.system.actions = {};
    await expect(respondToAoOCard('card', 'first', true, 'first')).rejects.toThrow('cannot respond');
    await respondToAoOCard('card', 'second', true, 'second');
    record.state = 'cancelled';
    await persist();
    await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('no longer available');
    message.author.isGM = false;
    await expect(respondToAoOCard('card', 'second', true, 'gm')).rejects.toThrow('Invalid AoO card');
  });
});
