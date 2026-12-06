import type { Character } from '@actors/character/Character.mjs';
import type { MeleeReach } from '@documents/token/logic/meleeThreat.mjs';
import type { SquareFootprint } from '@documents/token/logic/squareFootprint.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { createRangedCombatModifiers } from '@items/physical/weapon/actions/RangedAttack/combatModifiers.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@items/baseItem/actions/logic/actionParticipant.mjs', () => ({
  participantToken: (participant: ActionParticipant) => 'actor' in participant ? participant : null,
}));

vi.mock('@items/physical/weapon/actions/WeaponAttack/combatModifiers.mjs', () => ({
  createWeaponCombatModifiers: vi.fn(() => []),
}));

const ordinaryReach: MeleeReach = {
  baseReach: 1,
  reachLength: 2,
  hasReach: false,
  threatensAdjacent: false,
};

function makeActor(reaches: MeleeReach[] = []): Character {
  const actor = Object.create(null) as Character;
  const actions = Object.fromEntries(reaches.map((meleeReach, index) => [String(index), {
    type: ACTION_TYPE.MELEE,
    isTopLevel: true,
    meleeReach,
  }]));
  Object.defineProperty(actor, 'type', { value: 'character' });
  Object.defineProperty(actor, 'system', { value: { actions } });
  return actor;
}

function makeToken(
  id: string,
  disposition: number,
  footprint: SquareFootprint,
  actor: Character = makeActor(),
  isVisible = true
): TokenSrd35e {
  const token = Object.create(null) as TokenSrd35e;
  Object.assign(token, {
    id,
    actor,
    isVisible,
    bounds: footprint,
    document: { disposition },
  });
  return token;
}

function setCanvas(tokens: TokenSrd35e[]): void {
  vi.stubGlobal('canvas', {
    grid: {
      isSquare: true,
      getOffsetRange: (footprint: SquareFootprint) => footprint,
    },
    tokens: { placeables: tokens },
  });
}

function getFiringIntoMeleeToggle(attacker: ActionParticipant, target: TokenSrd35e | undefined) {
  return createRangedCombatModifiers(attacker, target, false)
    .find(modifier => modifier.id === 'firingIntoMelee');
}

beforeEach(() => {
  vi.stubGlobal('CONST', {
    ...CONST,
    TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1, NEUTRAL: 0 },
  });
  vi.stubGlobal('game', { i18n: { localize: (key: string) => key } });
});

afterEach(() => vi.unstubAllGlobals());

describe('ranged firing-into-melee modifier', () => {
  it('auto-detects a friendly melee action threatening the target and applies -4', () => {
    const attacker = makeToken('attacker', 1, [10, 10, 11, 11]);
    const ally = makeToken('ally', 1, [0, 0, 1, 1], makeActor([ordinaryReach]));
    const target = makeToken('target', -1, [0, 1, 1, 2]);
    setCanvas([attacker, ally, target]);

    const modifier = getFiringIntoMeleeToggle(attacker, target);
    expect(modifier).toMatchObject({ checked: true, wasAutoDetected: true, group: 'combatStatus' });
    expect(modifier?.createRollModifiers(true, 'mainHand').attackModifiers).toEqual([{
      id: 'firingIntoMelee',
      label: 'srd35e.COMBAT.CombatModifiers.FiringIntoMelee.Label',
      value: -4,
      bonusTypeLabel: 'srd35e.COMBAT.CombatModifiers.FiringIntoMelee.BonusType',
    }]);
    expect(modifier?.createRollModifiers(false, 'mainHand').attackModifiers).toEqual([]);
  });

  it('detects engagement when the target threatens the friendly token', () => {
    const attacker = makeToken('attacker', 1, [0, 0, 1, 1]);
    const target = makeToken('target', -1, [0, 1, 1, 2], makeActor([ordinaryReach]));
    setCanvas([attacker, target]);

    expect(getFiringIntoMeleeToggle(attacker, target)?.checked).toBe(true);
  });

  it.each([
    'no friendly in reach',
    'hidden friendly',
    'same disposition',
    'neutral attacker',
  ])('does not auto-detect %s', reason => {
    const attackerDisposition = reason === 'neutral attacker' ? 0 : 1;
    const targetDisposition = reason === 'same disposition' ? 1 : -1;
    const attacker = makeToken('attacker', attackerDisposition, [10, 10, 11, 11]);
    const friendly = makeToken(
      'friendly',
      attackerDisposition,
      reason === 'no friendly in reach' ? [10, 12, 11, 13] : [0, 0, 1, 1],
      makeActor([ordinaryReach]),
      reason !== 'hidden friendly'
    );
    const target = makeToken('target', targetDisposition, [0, 1, 1, 2]);
    setCanvas([attacker, friendly, target]);

    expect(getFiringIntoMeleeToggle(attacker, target)?.checked).toBe(false);
  });

  it('does not auto-detect when the attack has no positioned attacker or target', () => {
    const attacker = makeActor();
    const target = makeToken('target', -1, [0, 1, 1, 2]);
    setCanvas([target]);

    expect(getFiringIntoMeleeToggle(attacker, target)?.checked).toBe(false);
    expect(getFiringIntoMeleeToggle(makeToken('attacker', 1, [0, 0, 1, 1]), undefined)?.checked).toBe(false);
  });

  it('respects a reach weapon dead zone when deciding whether creatures are engaged', () => {
    const reachWeapon: MeleeReach = { ...ordinaryReach, hasReach: true };
    const attacker = makeToken('attacker', 1, [10, 10, 11, 11]);
    const ally = makeToken('ally', 1, [0, 0, 1, 1], makeActor([reachWeapon]));
    const target = makeToken('target', -1, [0, 1, 1, 2]);
    setCanvas([attacker, ally, target]);

    expect(getFiringIntoMeleeToggle(attacker, target)?.checked).toBe(false);
  });
});
