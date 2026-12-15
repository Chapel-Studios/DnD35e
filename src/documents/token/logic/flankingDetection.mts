import { characterActorType } from '@actors/actorTypes.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';

import { type Flanker, type FlankingToken,isFlanking } from './flanking.mjs';
import { getActorMeleeReaches } from './threatHighlights.mjs';

function toFlanker(token: TokenSrd35e): Flanker | undefined {
  const actor = token.actor;
  if (actor?.type !== characterActorType) return undefined;
  return {
    tokenUuid: token.document.uuid,
    disposition: token.document.disposition,
    footprint: canvas.grid.getOffsetRange(token.bounds),
    reaches: getActorMeleeReaches(actor as Creature),
  };
}

/**
 * Live flanking detection (Story R) for the attack roll dialog's Flanking toggle. Only
 * considers an ally already in position and threatening the target — it never speculates
 * about squares another creature could move into. Historical (delayed AoO) reactions can't
 * reliably reconstruct ally positions and stay manual; see `WeaponAttackDataModel`'s
 * `context.aoo` override, which resets this toggle to manual for that case.
 */
function isTokenFlanking(attackerToken: TokenSrd35e, targetToken: TokenSrd35e): boolean {
  if (!canvas.grid.isSquare) return false;
  const attacker = toFlanker(attackerToken);
  if (!attacker) return false;
  const target: FlankingToken = {
    tokenUuid: targetToken.document.uuid,
    disposition: targetToken.document.disposition,
    footprint: canvas.grid.getOffsetRange(targetToken.bounds),
  };
  const allies: Flanker[] = [];
  for (const token of canvas.tokens.placeables as TokenSrd35e[]) {
    if (token === attackerToken || token === targetToken) continue;
    const ally = toFlanker(token);
    if (ally) allies.push(ally);
  }
  return isFlanking(attacker, target, allies);
}

export { isTokenFlanking };
