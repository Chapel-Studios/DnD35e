import {
  type AoOProvocation,
  type AoOReactor,
  appendMovementProvocation,
  getMovementOpportunities,
  getStationaryOpportunities,
  type ProvocationPosition,
  reconcileMovementProvocations,
} from '@documents/combat/aoo/provocations.mjs';
import { describe, expect, it } from 'vitest';

const position = (x: number, y = 0, width = 1): ProvocationPosition => ({
  position: { x: x * 100, y: y * 100, elevation: 0, width, height: 1 },
  footprint: [y, x, y + 1, x + width],
});
const reactor = (id: string, x: number, y = 0, initiativeOrder = 0): AoOReactor => ({
  ...position(x, y), combatantId: id, tokenUuid: `Scene.test.Token.${id}`, initiativeOrder,
  reaches: [{ baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false }],
});

function record(id: string, path: ProvocationPosition[], reactors: AoOReactor[], protectedStep = false): AoOProvocation {
  return {
    id, kind: 'movement', round: 1, provokerCombatantId: 'mover', provokerTokenUuid: 'Scene.test.Token.mover',
    bonusBudgetId: null, state: protectedStep ? 'protected' : 'pending',
    segments: [{ movementId: id, pathLength: path.length - 1, cost: (path.length - 1) * 5, action: 'walk', protected: protectedStep }],
    opportunities: getMovementOpportunities(path, reactors, id, false),
  };
}

describe('AoO historical opportunity detection', () => {
  it('detects departure, not arrival, and preserves the first threatened position rather than the destination', () => {
    const enemy = reactor('enemy', 0);
    expect(getMovementOpportunities([position(2), position(1)], [enemy], 'enter', false)).toEqual([]);
    const opportunities = getMovementOpportunities(
      [position(1), position(2), position(3), position(2), position(1), position(2)], [enemy], 'leave', false
    );
    expect(opportunities).toHaveLength(1);
    expect(opportunities[0]).toMatchObject({ combatantId: 'enemy', pathIndex: 0, position: { x: 100 } });
  });

  it('orders by path position before initiative and uses initiative to break same-position ties', () => {
    const enemies = [reactor('later', 3, 1, 0), reactor('slow', 0, 1, 3), reactor('fast', 0, -1, 1)];
    const opportunities = getMovementOpportunities(
      [position(0), position(1), position(2), position(3), position(4), position(5)], enemies, 'move', false
    );
    expect(opportunities.map(opportunity => opportunity.combatantId)).toEqual(['fast', 'slow', 'later']);
    expect(opportunities.map(opportunity => opportunity.pathIndex)).toEqual([0, 0, 2]);
  });

  it('does not provoke for threatened squares that a multi-square token has not vacated', () => {
    const enemy = reactor('enemy', 2, 1);
    expect(getMovementOpportunities([position(0, 0, 2), position(1, 0, 2)], [enemy], 'move', false)).toEqual([]);
    expect(getMovementOpportunities([position(1, 0, 2), position(2, 0, 2)], [enemy], 'move', false)).toHaveLength(1);
  });

  it('protects Withdraw starting squares but not later threatened squares, respecting reach dead zones', () => {
    const enemies = [reactor('origin', 0, 1), reactor('later', 3, 1)];
    const path = [position(0), position(1), position(2), position(3), position(4)];
    const opportunities = getMovementOpportunities(path, enemies, 'withdraw', true);
    expect(opportunities.map(opportunity => [opportunity.combatantId, opportunity.pathIndex])).toEqual([
      ['origin', 1], ['later', 2],
    ]);
    const reach = reactor('reach', 0);
    reach.reaches[0].hasReach = true;
    expect(getStationaryOpportunities(position(1), [reach])).toEqual([]);
    expect(getStationaryOpportunities(position(2), [reach])).toHaveLength(1);
    expect(getMovementOpportunities([position(1), position(2)], [reach], 'deadzone', false)).toEqual([]);
  });

  it('detects stationary provoking actions at the occupied footprint without spending or moving anything', () => {
    const enemies = [reactor('slow', 0, 1, 3), reactor('fast', 0, -1, 1), reactor('far', 9)];
    const opportunities = getStationaryOpportunities(position(0), enemies);
    expect(opportunities.map(opportunity => opportunity.combatantId)).toEqual(['fast', 'slow']);
    expect(opportunities[0]).toMatchObject({ pathIndex: 0, movementId: null, position: { x: 0 } });
  });

  it('promotes a provisional 5-foot step when extended, retaining an opportunity at its original position', () => {
    const enemies = [reactor('first', 0, 1), reactor('later', 3, 1)];
    const step = record('step', [position(0), position(1)], enemies, true);
    const extension = record('extension', [position(1), position(2), position(3), position(4)], enemies);
    const records = appendMovementProvocation([step], extension, new Set(['step']), new Set(['first', 'later']));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      id: 'step', state: 'pending', segments: [{ movementId: 'step' }, { movementId: 'extension' }],
    });
    expect(records[0].opportunities.map(opportunity =>
      [opportunity.combatantId, opportunity.pathIndex, opportunity.position.x])).toEqual([
      ['first', 0, 0], ['later', 2, 200],
    ]);
    const restored = reconcileMovementProvocations(records, step.provokerTokenUuid, new Set(['extension']));
    expect(restored[0].state).toBe('protected');
    expect(restored[0].opportunities.map(opportunity => opportunity.combatantId)).toEqual(['first']);
  });

  it('deduplicates replayed movement while retaining separate later provoking actions and budgets', () => {
    const enemies = [reactor('enemy', 0, 1)];
    const first = record('first', [position(0), position(1), position(2)], enemies);
    expect(appendMovementProvocation([first], first, new Set<string>(), new Set(['enemy']))).toEqual([first]);
    const later = record('later', [position(1), position(0)], enemies);
    expect(appendMovementProvocation([first], later, new Set(['first']), new Set(['enemy']))).toHaveLength(2);
    first.state = 'protected';
    later.bonusBudgetId = 'bonus-budget';
    expect(appendMovementProvocation([first], later, new Set(['first']), new Set(['enemy']))).toHaveLength(2);
    expect(reconcileMovementProvocations([first], first.provokerTokenUuid, new Set(['first']))[0].state).toBe('cancelled');
  });

  it('rechecks remaining reactor availability when step protection is lost', () => {
    const enemies = [reactor('enemy', 0, 1)];
    const step = record('step', [position(0), position(1)], enemies, true);
    const extension = record('extension', [position(1), position(2)], []);
    expect(appendMovementProvocation([step], extension, new Set(['step']), new Set<string>())[0]).toMatchObject({
      state: 'pending', opportunities: [],
    });
  });
});
