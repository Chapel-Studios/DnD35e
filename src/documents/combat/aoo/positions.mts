import type { TokenDocumentDnd35e } from '@documents/scene/tokenDocument/TokenDocumentDnd35e.mjs';
import { getMeleeReachResult, type MeleeReach } from '@documents/token/logic/meleeThreat.mjs';

import type { AoOOpportunity, HistoricalTokenPosition, ProvocationPosition } from './provocations.mjs';

function getSquareGrid(token: TokenDocumentDnd35e) {
  const scene = token.parent;
  if (!scene || scene.grid.type !== CONST.GRID_TYPES.SQUARE) return null;
  return new foundry.grid.SquareGrid({ size: scene.grid.size, distance: scene.grid.distance, units: scene.grid.units });
}

function getPosition(token: TokenDocumentDnd35e, position: HistoricalTokenPosition = token): ProvocationPosition {
  const grid = getSquareGrid(token);
  if (!grid) throw new Error('Automated AoOs require a square grid.');
  return {
    position: { x: position.x, y: position.y, elevation: position.elevation, width: position.width, height: position.height },
    footprint: grid.getOffsetRange(new PIXI.Rectangle(
      position.x, position.y, position.width * grid.size, position.height * grid.size
    )),
  };
}

function getOpportunityReachResult(token: TokenDocumentDnd35e, opportunity: AoOOpportunity, reach: MeleeReach) {
  return getMeleeReachResult(
    getPosition(token, opportunity.reactorPosition).footprint,
    getPosition(token, opportunity.position).footprint,
    reach
  );
}

export { getOpportunityReachResult, getPosition, getSquareGrid };
