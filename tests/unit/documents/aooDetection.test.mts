import { Creature } from '@actors/creature/Creature.mjs';
import {
  consumeRangedProvocation,
  getAoOProvocations,
  observeProvokingMovement,
  recordStationaryProvocation,
} from '@documents/combat/aoo/detection.mjs';
import { runBonusRoundTask } from '@documents/combat/bonusRoundStore.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/TokenDocumentSrd35e.mjs';
import { ACTION_CHAIN_ID_SEPARATOR } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@source/dice/chatCards/aooCard/aooCard.mjs', () => ({ createAoOCard: vi.fn(async () => {}) }));

function setup() {
  const scene = { id: 'scene', grid: { type: 1, size: 100, distance: 5, units: 'ft' } };
  const actor = (uuid: string, actions: object): Creature => Object.defineProperties(Object.create(Creature.prototype), {
    uuid: { value: uuid }, system: { value: { aooCount: 1, actions } }, statuses: { value: new Set<string>() },
  });
  const shooter = actor('Actor.shooter', {
    shot: { id: 'shot', itemUuid: 'Actor.shooter.Item.bow', type: 'projectile_attack', isTopLevel: true },
  });
  const enemy = actor('Actor.enemy', {
    melee: {
      id: 'melee', type: 'melee_weapon_attack', isTopLevel: true, canBeUsedAsAoO: true,
      meleeReach: { baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false },
    },
  });
  const token = {
    id: 'shooter', uuid: 'Scene.scene.Token.shooter', parent: scene, actor: shooter,
    x: 100, y: 0, width: 1, height: 1, elevation: 0, disposition: 1,
    testUserPermission: vi.fn(() => true),
  } as unknown as TokenDocumentSrd35e;
  const enemyToken = {
    id: 'enemy', uuid: 'Scene.scene.Token.enemy', parent: scene, actor: enemy,
    x: 0, y: 0, width: 1, height: 1, elevation: 0, disposition: -1,
  };
  const combatants = [
    { id: 'shooter', token, actor: shooter },
    { id: 'enemy', token: enemyToken, actor: enemy, getFlag: () => ({ actions: { aoo: 1 } }) },
  ];
  const flags: Record<string, unknown> = {};
  const write = vi.fn(async (_scope: string, key: string, value: unknown) => { flags[key] = value; });
  const combat = {
    started: true, round: 1, scene, turns: combatants, combatants: new Map(combatants.map(combatant => [combatant.id, combatant])),
    getFlag: (_scope: string, key: string) => flags[key],
    update: vi.fn(async (changes: Record<string, unknown>) => {
      await write('srd35e', 'aooProvocations', changes['flags.srd35e.aooProvocations']);
      flags.bonusRounds = changes['flags.srd35e.bonusRounds'];
    }),
    setFlag: write, getCombatantsByToken: (id: string) => combatants.filter(combatant => combatant.token.id === id),
  } as unknown as CombatSrd35e;
  const attackFlags = {
    attackAttemptId: 'attempt1', provokesRanged: true, replayAvailable: false,
    attackerTokenUuid: token.uuid,
    actionChainId: ['Actor.shooter', 'Actor.shooter.Item.bow', 'shot'].join(ACTION_CHAIN_ID_SEPARATOR),
  };
  const message = { author: { id: 'player' }, getFlag: () => attackFlags };
  vi.stubGlobal('game', {
    ...game, combat, user: { id: 'gm', isGM: true },
    users: { activeGM: { id: 'gm' }, get: (id: string) => ({ id, isGM: id === 'gm' }) },
    messages: { get: () => message },
  });
  vi.stubGlobal('fromUuid', vi.fn(async () => token));
  vi.stubGlobal('CONST', { ...CONST, GRID_TYPES: { SQUARE: 1 }, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1 } });
  vi.stubGlobal('PIXI', {
    Rectangle: class {
      constructor(public x: number, public y: number, public width: number, public height: number) {}
    },
  });
  let nextRound = 0;
  vi.stubGlobal('foundry', {
    ...foundry, utils: { ...foundry.utils, randomID: () => `aooround${++nextRound}` }, grid: {
      SquareGrid: class {
        size = 100;
        getOffsetRange(rectangle: { x: number; y: number; width: number; height: number }) {
          return [rectangle.y / 100, rectangle.x / 100,
            (rectangle.y + rectangle.height) / 100, (rectangle.x + rectangle.width) / 100];
        }
      },
    },
  });
  return { combat, token, scene, shooter, enemy, write, message, attackFlags };
}

afterEach(() => vi.unstubAllGlobals());

describe('GM-authoritative AoO detection', () => {
  it('persists and deduplicates the Story F ranged signal without emitting it for ordinary attack cards', async () => {
    const { combat, write } = setup();
    expect(getAoOProvocations(combat)).toEqual([]);
    await consumeRangedProvocation('attack-message', 'player', 'attempt1');
    await consumeRangedProvocation('attack-message', 'player', 'attempt1');
    expect(write).toHaveBeenCalledTimes(1);
    expect(getAoOProvocations(combat)).toMatchObject([{
      id: 'ranged:attack-message:attempt1', kind: 'ranged', provokerTokenUuid: 'Scene.scene.Token.shooter',
      attackMessageId: 'attack-message', attackAttemptId: 'attempt1',
      opportunities: [{ combatantId: 'enemy', tokenUuid: 'Scene.scene.Token.enemy', position: { x: 100 } }],
    }]);
  });

  it('records a new opportunity for a replay and invalidates the undone attempt', async () => {
    const { combat, attackFlags } = setup();
    await consumeRangedProvocation('attack-message', 'player', 'attempt1');
    attackFlags.replayAvailable = true;
    await expect(consumeRangedProvocation('attack-message', 'player', 'attempt1')).rejects.toThrow('Invalid ranged-provocation');
    attackFlags.attackAttemptId = 'attempt2';
    attackFlags.replayAvailable = false;
    await expect(consumeRangedProvocation('attack-message', 'player', 'attempt1')).rejects.toThrow('Invalid ranged-provocation');
    await consumeRangedProvocation('attack-message', 'player', 'attempt2');
    expect(getAoOProvocations(combat)).toMatchObject([
      { attackAttemptId: 'attempt1' },
      { attackAttemptId: 'attempt2' },
    ]);
  });

  it('does not create an opportunity if the attack is undone while its signal waits in the combat queue', async () => {
    const { combat, attackFlags } = setup();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const blocker = runBonusRoundTask(combat, async () => { await gate; });
    const signal = consumeRangedProvocation('attack-message', 'player', 'attempt1');
    await Promise.resolve();
    attackFlags.replayAvailable = true;
    release();
    await blocker;
    await signal;
    expect(getAoOProvocations(combat)).toEqual([]);
  });

  it('rejects unsettled, non-projectile and forged signals', async () => {
    const { combat, attackFlags, shooter } = setup();
    Object.assign(attackFlags, { ammoSpend: { status: 'pending' } });
    await expect(consumeRangedProvocation('attack-message', 'player', 'attempt1')).rejects.toThrow('Invalid ranged-provocation');
    Object.assign(attackFlags, { ammoSpend: { status: 'spent' }, bonusSettlement: { status: 'pending' } });
    await expect(consumeRangedProvocation('attack-message', 'player', 'attempt1')).rejects.toThrow('Invalid ranged-provocation');
    Object.assign(attackFlags, { bonusSettlement: undefined });
    const action = Object.values(shooter.system.actions)[0];
    Object.assign(action, { type: 'melee_weapon_attack' });
    await expect(consumeRangedProvocation('attack-message', 'player', 'attempt1')).rejects.toThrow('Invalid ranged-provocation');
    expect(getAoOProvocations(combat)).toEqual([]);
  });

  it('rejects unauthorized and forged ranged signals without persisting an opportunity', async () => {
    const { combat, token, message } = setup();
    message.author.id = 'other';
    await expect(consumeRangedProvocation('attack-message', 'player', 'attempt1')).rejects.toThrow('Invalid ranged-provocation');
    message.author.id = 'player';
    vi.mocked(token.testUserPermission).mockReturnValue(false);
    await expect(consumeRangedProvocation('attack-message', 'player', 'attempt1')).rejects.toThrow('Invalid ranged-provocation');
    expect(getAoOProvocations(combat)).toEqual([]);
  });

  it('does not let a non-active-GM client write detection results', async () => {
    const { combat, token, write } = setup();
    vi.stubGlobal('game', { ...game, user: { id: 'player', isGM: false } });
    await observeProvokingMovement(token, {} as Parameters<typeof observeProvokingMovement>[1], false);
    await expect(recordStationaryProvocation(combat, token, 'stand', 'standUp')).rejects.toThrow('Only the active GM');
    expect(write).not.toHaveBeenCalled();
  });

  it('leaves non-square grids to manual adjudication and excludes ineffective AoO pools', async () => {
    const { combat, token, scene, enemy } = setup();
    scene.grid.type = 0;
    await recordStationaryProvocation(combat, token, 'gridless-stand', 'standUp');
    expect(getAoOProvocations(combat)).toEqual([]);
    scene.grid.type = 1;
    enemy.statuses.add('totalDefense');
    await recordStationaryProvocation(combat, token, 'defensive-stand', 'standUp');
    expect(getAoOProvocations(combat)[0].opportunities).toEqual([]);
  });
});
