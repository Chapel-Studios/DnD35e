import type { Creature } from '@actors/creature/Creature.mjs';
import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import { weaponItemType } from '@items/itemTypes.mjs';
import type { MeleeWeaponAttack } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';

import { getMeleeReach, getMeleeReachResult, getThreatenedSquares, type MeleeReach } from './meleeThreat.mjs';
import type { SquareFootprint } from './squareFootprint.mjs';

const THREAT_HIGHLIGHT_LAYER = 'dnd35e-threat';
const THREAT_COLOR = 0xff9900;
const AVAILABLE_AOO_COLOR = 0xff3333;

interface ThreatEmitter {
  disposition: number | null;
  footprint: SquareFootprint;
  reaches: readonly MeleeReach[];
  aooAvailable: boolean;
}

interface ThreatHighlight extends GridOffset {
  color: number;
}

interface ThreatenedTokenState {
  color: number;
  aooAvailable?: boolean;
}

function getActorMeleeReaches(actor: Creature): MeleeReach[] {
  const contributed = new Set(Object.values(actor.system.actions).map(stub => `${stub.itemUuid}#${stub.id}`));
  const reaches: MeleeReach[] = [];
  const weapons = [...actor.items].filter((item): item is typeof item & Weapon => item.type === weaponItemType);
  for (const weapon of weapons) {
    if (!weapon.system.isCarried) continue;
    for (const action of weapon.system.actions) {
      if (action.type !== ACTION_TYPE.MELEE || !action.isTopLevel
        || action.hasCriticalPreparationIssue || !contributed.has(`${weapon.uuid}#${action._id}`)
        || (!weapon.system.isEquipped && action.requiresEquipped)) continue;
      reaches.push(getMeleeReach(actor.system.size, action as MeleeWeaponAttack));
    }
  }
  return reaches;
}

function areOpposed(first: number | null, second: number | null): boolean {
  const { FRIENDLY, HOSTILE } = CONST.TOKEN_DISPOSITIONS;
  return (first === FRIENDLY && second === HOSTILE) || (first === HOSTILE && second === FRIENDLY);
}

function getThreatenedTokenState(
  disposition: number | null,
  footprint: SquareFootprint,
  emitters: readonly ThreatEmitter[],
  isGM: boolean
): ThreatenedTokenState | undefined {
  let state: ThreatenedTokenState | undefined;
  for (const emitter of emitters) {
    if (!areOpposed(disposition, emitter.disposition)
      || !emitter.reaches.some(reach => getMeleeReachResult(emitter.footprint, footprint, reach) === 'inReach')) continue;
    if (isGM && emitter.aooAvailable) return { color: AVAILABLE_AOO_COLOR, aooAvailable: true };
    state = isGM
      ? { color: THREAT_COLOR, aooAvailable: false }
      : { color: THREAT_COLOR };
  }
  return state;
}

function buildThreatHighlights(
  selectedDispositions: readonly (number | null)[],
  emitters: readonly ThreatEmitter[],
  isGM: boolean
): ThreatHighlight[] {
  const highlights = new Map<string, ThreatHighlight>();
  for (const emitter of emitters) {
    const opposed = selectedDispositions.some(disposition => areOpposed(disposition, emitter.disposition));
    if (!opposed) continue;
    const color = isGM && emitter.aooAvailable ? AVAILABLE_AOO_COLOR : THREAT_COLOR;
    for (const square of getThreatenedSquares(emitter.footprint, emitter.reaches)) {
      const key = `${square.i},${square.j}`;
      if (highlights.get(key)?.color !== AVAILABLE_AOO_COLOR) {
        highlights.set(key, { ...square, color });
      }
    }
  }
  return [...highlights.values()];
}

export {
  AVAILABLE_AOO_COLOR,
  buildThreatHighlights,
  getActorMeleeReaches,
  getThreatenedTokenState,
  THREAT_COLOR,
  THREAT_HIGHLIGHT_LAYER,
};
export type { ThreatEmitter, ThreatenedTokenState, ThreatHighlight };
