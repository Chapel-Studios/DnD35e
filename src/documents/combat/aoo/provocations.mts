import { getMeleeReachResult, type MeleeReach } from '@documents/token/logic/meleeThreat.mjs';
import type { SquareFootprint } from '@documents/token/logic/squareFootprint.mjs';

interface HistoricalTokenPosition {
  x: number;
  y: number;
  elevation: number;
  width: number;
  height: number;
}

interface ProvocationPosition {
  position: HistoricalTokenPosition;
  footprint: SquareFootprint;
}

interface AoOReactor extends ProvocationPosition {
  combatantId: string;
  tokenUuid: string;
  initiativeOrder: number;
  reaches: MeleeReach[];
}

interface AoOOpportunity {
  combatantId: string;
  tokenUuid: string;
  initiativeOrder: number;
  movementId: string | null;
  pathIndex: number;
  position: HistoricalTokenPosition;
  reactorPosition: HistoricalTokenPosition;
}

interface AoOProvocation {
  id: string;
  kind: 'movement' | 'standUp' | 'ranged';
  round: number;
  provokerCombatantId: string;
  provokerTokenUuid: string;
  attackMessageId?: string;
  attackAttemptId?: string;
  bonusBudgetId: string | null;
  state: 'protected' | 'pending' | 'cancelled';
  segments: { movementId: string; pathLength: number; cost: number; action: string; protected: boolean }[];
  opportunities: AoOOpportunity[];
}

function containsSquare(footprint: SquareFootprint, i: number, j: number): boolean {
  return i >= footprint[0] && j >= footprint[1] && i < footprint[2] && j < footprint[3];
}

function getMovementOpportunities(
  path: readonly ProvocationPosition[],
  reactors: readonly AoOReactor[],
  movementId: string,
  withdraw: boolean
): AoOOpportunity[] {
  const opportunities: AoOOpportunity[] = [];
  for (const reactor of reactors) {
    for (let index = 0; index < path.length - 1; index++) {
      const current = path[index];
      const next = path[index + 1];
      let threatensDeparture = false;
      for (let i = current.footprint[0]; i < current.footprint[2]; i++) {
        for (let j = current.footprint[1]; j < current.footprint[3]; j++) {
          if (containsSquare(next.footprint, i, j) || (withdraw && containsSquare(path[0].footprint, i, j))) continue;
          if (reactor.reaches.some(reach => getMeleeReachResult(reactor.footprint, [i, j, i + 1, j + 1], reach) === 'inReach')) {
            threatensDeparture = true;
          }
        }
      }
      if (!threatensDeparture) continue;
      opportunities.push({
        combatantId: reactor.combatantId, tokenUuid: reactor.tokenUuid, initiativeOrder: reactor.initiativeOrder,
        movementId, pathIndex: index, position: current.position, reactorPosition: reactor.position,
      });
      break;
    }
  }
  return sortOpportunities(opportunities);
}

function getStationaryOpportunities(
  position: ProvocationPosition,
  reactors: readonly AoOReactor[]
): AoOOpportunity[] {
  return sortOpportunities(reactors
    .filter(reactor => reactor.reaches.some(reach =>
      getMeleeReachResult(reactor.footprint, position.footprint, reach) === 'inReach'))
    .map(reactor => ({
      combatantId: reactor.combatantId, tokenUuid: reactor.tokenUuid, initiativeOrder: reactor.initiativeOrder,
      movementId: null, pathIndex: 0, position: position.position, reactorPosition: reactor.position,
    })));
}

function sortOpportunities(opportunities: AoOOpportunity[]): AoOOpportunity[] {
  return opportunities.sort((first, second) =>
    first.pathIndex - second.pathIndex || first.initiativeOrder - second.initiativeOrder);
}

function appendMovementProvocation(
  records: readonly AoOProvocation[],
  next: AoOProvocation,
  historyIds: ReadonlySet<string>,
  availableReactors: ReadonlySet<string>
): AoOProvocation[] {
  if (records.some(record => record.id === next.id || record.segments.some(segment => segment.movementId === next.id))) return [...records];
  const provisional = records.find(record =>
    record.kind === 'movement'
    && record.state === 'protected'
    && record.round === next.round
    && record.provokerTokenUuid === next.provokerTokenUuid
    && record.bonusBudgetId === next.bonusBudgetId
    && record.segments.every(segment => historyIds.has(segment.movementId))
  );
  if (!provisional) return [...records, next];
  const offset = provisional.segments.reduce((length, segment) => length + segment.pathLength, 0);
  const seen = new Set(provisional.opportunities.map(opportunity => opportunity.combatantId));
  const opportunities = [
    ...provisional.opportunities,
    ...next.opportunities.filter(opportunity => !seen.has(opportunity.combatantId))
      .map(opportunity => ({ ...opportunity, pathIndex: opportunity.pathIndex + offset })),
  ].filter(opportunity => next.state === 'protected' || availableReactors.has(opportunity.combatantId));
  const merged: AoOProvocation = {
    ...provisional,
    state: next.state,
    segments: [...provisional.segments, ...next.segments],
    opportunities: sortOpportunities(opportunities),
  };
  return records.map(record => record.id === provisional.id ? merged : record);
}

function reconcileMovementProvocations(
  records: readonly AoOProvocation[],
  tokenUuid: string,
  removedIds: ReadonlySet<string>
): AoOProvocation[] {
  return records.map(record => {
    if (record.kind !== 'movement' || record.provokerTokenUuid !== tokenUuid
      || !record.segments.some(segment => removedIds.has(segment.movementId))) return record;
    const segments = record.segments.filter(segment => !removedIds.has(segment.movementId));
    return {
      ...record, segments,
      state: !segments.length ? 'cancelled' : segments.every(segment => segment.protected) ? 'protected' : 'pending',
      opportunities: record.opportunities.filter(opportunity =>
        opportunity.movementId !== null && !removedIds.has(opportunity.movementId)),
    };
  });
}

export {
  appendMovementProvocation,
  getMovementOpportunities,
  getStationaryOpportunities,
  reconcileMovementProvocations,
};
export type { AoOOpportunity, AoOProvocation, AoOReactor, HistoricalTokenPosition, ProvocationPosition };
