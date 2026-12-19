import { characterActorType } from '@actors/actorTypes.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';

import { type Flanker, type FlankingToken, getFlankingPositions, isFlanking } from './flanking.mjs';
import type { SquareFootprint } from './squareFootprint.mjs';
import { areOpposed, getActorMeleeReaches } from './threatHighlights.mjs';

function toFlanker(token: TokenSrd35e): Flanker | undefined {
  const actor = token.actor;
  if (!token.isVisible || actor?.type !== characterActorType) return undefined;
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

/**
 * Squares (Story R) where `selectedToken` would complete a flank against some opposed token
 * on the canvas, given an ally already in position and threatening that opponent. Scans every
 * opposed token as a potential target and merges the resulting candidate squares. Callers gate
 * this to combat + an actual selection; it does no gating of its own beyond grid/actor checks.
 */
function getSelectedFlankingHighlights(selectedToken: TokenSrd35e): GridOffset[] {
  if (!canvas.grid.isSquare) return [];
  const selected = toFlanker(selectedToken);
  if (!selected) return [];
  // Occupied footprints (excluding the selected token's own) reject candidates that would
  // overlap another token — a candidate only partially blocked is still not a real destination.
  const occupied: SquareFootprint[] = (canvas.tokens.placeables as TokenSrd35e[])
    .filter(token => token !== selectedToken && !!token.actor && token.isVisible)
    .map(token => canvas.grid.getOffsetRange(token.bounds));
  const highlights = new Map<string, GridOffset>();
  for (const enemyToken of canvas.tokens.placeables as TokenSrd35e[]) {
    if (
      enemyToken === selectedToken
      || !enemyToken.isVisible
      || !areOpposed(selected.disposition, enemyToken.document.disposition)
    ) {
      continue;
    }
    
    const target: FlankingToken = {
      tokenUuid: enemyToken.document.uuid,
      disposition: enemyToken.document.disposition,
      footprint: canvas.grid.getOffsetRange(enemyToken.bounds),
    };
    const allies: Flanker[] = [];
    for (const token of canvas.tokens.placeables as TokenSrd35e[]) {
      if (token === selectedToken || token === enemyToken) continue;
      if (!areOpposed(token.document.disposition, target.disposition)) continue;
      const ally = toFlanker(token);
      if (ally) allies.push(ally);
    }
    if (!allies.length) continue;
    for (const square of getFlankingPositions(selected, target, allies, occupied)) {
      highlights.set(`${square.i},${square.j}`, square);
    }
  }
  return [...highlights.values()];
}

export { getSelectedFlankingHighlights, isTokenFlanking };
