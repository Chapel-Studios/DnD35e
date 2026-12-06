import type { Creature } from '@actors/creature/Creature.mjs';
import type { MeleeReach } from '@documents/token/logic/meleeThreat.mjs';
import {
  AVAILABLE_AOO_COLOR,
  buildThreatHighlights,
  getActorMeleeReaches,
  getThreatenedTokenState,
  THREAT_COLOR,
  type ThreatEmitter,
} from '@documents/token/logic/threatHighlights.mjs';
import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { IMeleeWeaponAction } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const medium: MeleeReach = { baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false };
const emitter = (disposition: number, aooAvailable = false): ThreatEmitter => ({
  disposition, aooAvailable, footprint: [0, 0, 1, 1], reaches: [medium],
});

beforeEach(() => {
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1, NEUTRAL: 0 } });
});
afterEach(() => vi.unstubAllGlobals());

describe('selected-token-relative threat highlights', () => {
  it('combines both sides of a mixed selection without treating neutral tokens as enemies', () => {
    const friendly = emitter(1);
    const hostile = { ...emitter(-1), footprint: [10, 10, 11, 11] as const };
    const neutral = { ...emitter(0), footprint: [20, 20, 21, 21] as const };
    const combined = buildThreatHighlights([1, -1], [friendly, hostile, neutral], false);
    expect(combined.some(({ i, j }) => i === 1 && j === 0)).toBe(true);
    expect(combined.some(({ i, j }) => i === 11 && j === 10)).toBe(true);
    expect(combined.some(({ i }) => i >= 19)).toBe(false);
    expect(buildThreatHighlights([0, null], [friendly, hostile], true)).toEqual([]);
    expect(buildThreatHighlights([], [hostile], true)).toEqual([]);
    expect(buildThreatHighlights([1], [friendly], true)).toEqual([]);
  });

  it('shows orange to players and gives GM-only red precedence independent of source order', () => {
    const spent = emitter(-1);
    const available = emitter(-1, true);
    expect(buildThreatHighlights([1], [spent, available], false).every(square => square.color === THREAT_COLOR)).toBe(true);
    for (const sources of [[spent, available], [available, spent]]) {
      const highlights = buildThreatHighlights([1], sources, true);
      expect(highlights.length).toBeGreaterThan(0);
      expect(highlights.every(square => square.color === AVAILABLE_AOO_COLOR)).toBe(true);
      expect(new Set(highlights.map(({ i, j }) => `${i},${j}`)).size).toBe(highlights.length);
    }
    expect(buildThreatHighlights([1], [spent], true).every(square => square.color === THREAT_COLOR)).toBe(true);
  });

  it('marks each selected footprint only for its own opponents, not its allies in a mixed selection', () => {
    const friendly = emitter(1, true);
    const hostile = { ...emitter(-1), footprint: [0, 4, 1, 5] as const };
    expect(getThreatenedTokenState(1, [0, 0, 1, 1], [friendly, hostile], true)).toBeUndefined();
    expect(getThreatenedTokenState(-1, [0, 4, 1, 5], [friendly, hostile], true)).toBeUndefined();
    expect(getThreatenedTokenState(0, [0, 0, 1, 1], [friendly, hostile], true)).toBeUndefined();
  });

  it('marks partial footprint overlap and uses red only for an available source that reaches this token', () => {
    const spent = emitter(-1);
    const distant = { ...emitter(-1, true), footprint: [10, 10, 11, 11] as const };
    const target = [0, 1, 2, 3] as const;
    expect(getThreatenedTokenState(1, target, [spent, distant], true)).toEqual({ color: THREAT_COLOR, aooAvailable: false });
    const available = emitter(-1, true);
    expect(getThreatenedTokenState(1, target, [spent, available], true)).toEqual({ color: AVAILABLE_AOO_COLOR, aooAvailable: true });
    expect(getThreatenedTokenState(1, target, [spent, available], false)).toEqual({ color: THREAT_COLOR });
    expect(getThreatenedTokenState(1, target, [spent], false)).toEqual({ color: THREAT_COLOR });
    const reachWeapon = { ...spent, reaches: [{ ...medium, hasReach: true }] };
    expect(getThreatenedTokenState(1, [0, 1, 1, 2], [reachWeapon], false)).toBeUndefined();
  });
});

function actorFixture() {
  const action: IMeleeWeaponAction = {
    id: 'attack', itemId: 'weapon', itemUuid: 'Actor.actor.Item.weapon', type: ACTION_TYPE.MELEE,
    name: 'Attack', img: null, isTopLevel: true, isSystem: true, canBeUsedAsAoO: true,
    wieldedHand: 'mainHand', meleeReach: { ...medium },
  };
  const system = {
    actions: { attack: action },
  };
  const actor: Creature = Object.create(null);
  Object.defineProperties(actor, {
    system: { value: system },
    items: { get: () => { throw new Error('Threat discovery must use the prepared index.'); } },
  });
  return { actor, action, system };
}

describe('eligible melee threat profiles', () => {
  it('uses only indexed top-level melee reach, without reading source items', () => {
    const { actor, action } = actorFixture();
    action.meleeReach.hasReach = true;
    expect(getActorMeleeReaches(actor)).toEqual([{ ...medium, hasReach: true }]);
  });

  it.each(['chain-only', 'not-contributed'])(
    'does not emit threat from a %s action',
    reason => {
      const { actor, action, system } = actorFixture();
      if (reason === 'chain-only') action.isTopLevel = false;
      if (reason === 'not-contributed') Reflect.deleteProperty(system.actions, 'attack');
      expect(getActorMeleeReaches(actor)).toEqual([]);
    }
  );

  it('keeps geometric threat separate from AoO action eligibility', () => {
    const { actor, action } = actorFixture();
    action.canBeUsedAsAoO = false;
    expect(getActorMeleeReaches(actor)).toEqual([medium]);
    expect(getActorMeleeReaches(actor, true)).toEqual([]);
  });
});
