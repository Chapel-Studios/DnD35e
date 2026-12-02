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
import { MELEE_WEAPON_PROPERTY } from '@items/physical/weapon/actions/MeleeAttack/constants.mjs';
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
  const action = {
    _id: 'attack', type: ACTION_TYPE.MELEE as string, isTopLevel: true,
    hasCriticalPreparationIssue: false, requiresEquipped: true,
    reachLength: 2, properties: new Set<string>(),
  };
  const weapon = {
    uuid: 'Actor.actor.Item.weapon', type: 'weapon',
    system: { isCarried: true, isEquipped: true, actions: [action] },
  };
  const system = {
    size: 'medium',
    actions: { attack: { id: 'attack', itemUuid: weapon.uuid, type: ACTION_TYPE.MELEE, isSystem: true } },
  };
  const actor: Creature = Object.create(null);
  Object.defineProperties(actor, { system: { value: system }, items: { value: [weapon] } });
  return { actor, weapon, action, system };
}

describe('eligible melee threat profiles', () => {
  it('uses contributed top-level melee actions and their authored reach properties', () => {
    const { actor, action } = actorFixture();
    action.properties.add(MELEE_WEAPON_PROPERTY.REACH);
    expect(getActorMeleeReaches(actor)).toEqual([{ ...medium, hasReach: true }]);
  });

  it.each(['ranged', 'chain-only', 'invalid', 'not-contributed', 'not-carried', 'not-equipped'])(
    'does not emit threat from a %s action',
    reason => {
      const { actor, weapon, action, system } = actorFixture();
      if (reason === 'ranged') action.type = ACTION_TYPE.PROJECTILE;
      if (reason === 'chain-only') action.isTopLevel = false;
      if (reason === 'invalid') action.hasCriticalPreparationIssue = true;
      if (reason === 'not-contributed') system.actions.attack.id = 'not-contributed';
      if (reason === 'not-carried') weapon.system.isCarried = false;
      if (reason === 'not-equipped') weapon.system.isEquipped = false;
      expect(getActorMeleeReaches(actor)).toEqual([]);
    }
  );

  it('allows a carried action that explicitly does not require equipping', () => {
    const { actor, weapon, action } = actorFixture();
    weapon.system.isEquipped = false;
    action.requiresEquipped = false;
    expect(getActorMeleeReaches(actor)).toEqual([medium]);
    weapon.system.isCarried = false;
    expect(getActorMeleeReaches(actor)).toEqual([]);
  });
});
