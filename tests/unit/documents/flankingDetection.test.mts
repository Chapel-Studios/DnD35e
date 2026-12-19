import { getSelectedFlankingHighlights,isTokenFlanking } from '@documents/token/logic/flankingDetection.mjs';
import type { MeleeReach } from '@documents/token/logic/meleeThreat.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const medium: MeleeReach = { baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false };

vi.mock('@documents/token/logic/threatHighlights.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('@documents/token/logic/threatHighlights.mjs')>(),
  getActorMeleeReaches: () => [medium],
}));

const square = (i: number, j: number) => [i, j, i + 1, j + 1] as const;
const makeToken = (id: string, disposition: number, footprint: readonly number[], isCharacter = true) => ({
  actor: isCharacter ? { id, type: 'character' } : { id, type: 'npc' },
  bounds: footprint,
  isVisible: true,
  document: { uuid: `Token.${id}`, disposition },
});

beforeEach(() => {
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1, NEUTRAL: 0 } });
});
afterEach(() => vi.unstubAllGlobals());

function setupCanvas(isSquare: boolean, placeables: ReturnType<typeof makeToken>[]) {
  vi.stubGlobal('canvas', {
    grid: { isSquare, getOffsetRange: (bounds: readonly number[]) => bounds },
    tokens: { placeables },
  });
}

describe('live token flanking detection', () => {
  it('detects flanking from an ally already in position, scanning all placed tokens', () => {
    const attacker = makeToken('attacker', 1, square(0, -1));
    const target = makeToken('target', -1, square(0, 0));
    const ally = makeToken('ally', 1, square(0, 1));
    setupCanvas(true, [attacker, target, ally]);
    expect(isTokenFlanking(attacker as never, target as never)).toBe(true);
  });

  it('does not flank without a qualifying ally', () => {
    const attacker = makeToken('attacker', 1, square(0, -1));
    const target = makeToken('target', -1, square(0, 0));
    setupCanvas(true, [attacker, target]);
    expect(isTokenFlanking(attacker as never, target as never)).toBe(false);
  });

  it('ignores a non-character token as a potential attacker', () => {
    const attacker = makeToken('attacker', 1, square(0, -1), false);
    const target = makeToken('target', -1, square(0, 0));
    const ally = makeToken('ally', 1, square(0, 1));
    setupCanvas(true, [attacker, target, ally]);
    expect(isTokenFlanking(attacker as never, target as never)).toBe(false);
  });

  it('ignores a non-character token as a potential ally', () => {
    const attacker = makeToken('attacker', 1, square(0, -1));
    const target = makeToken('target', -1, square(0, 0));
    const ally = makeToken('ally', 1, square(0, 1), false);
    setupCanvas(true, [attacker, target, ally]);
    expect(isTokenFlanking(attacker as never, target as never)).toBe(false);
  });

  it('returns false on a non-square grid rather than guessing at geometry', () => {
    const attacker = makeToken('attacker', 1, square(0, -1));
    const target = makeToken('target', -1, square(0, 0));
    const ally = makeToken('ally', 1, square(0, 1));
    setupCanvas(false, [attacker, target, ally]);
    expect(isTokenFlanking(attacker as never, target as never)).toBe(false);
  });

  it('excludes the attacker and target from their own ally scan', () => {
    const attacker = makeToken('attacker', 1, square(0, -1));
    const target = makeToken('target', -1, square(0, 0));
    // Only the attacker and target are placed — neither may serve as the other's ally.
    setupCanvas(true, [attacker, target]);
    expect(isTokenFlanking(attacker as never, target as never)).toBe(false);
  });

  it('does not reveal an invisible ally or attacker through flanking detection', () => {
    const attacker = makeToken('attacker', 1, square(0, -1));
    const target = makeToken('target', -1, square(0, 0));
    const hiddenAlly = { ...makeToken('ally', 1, square(0, 1)), isVisible: false };
    setupCanvas(true, [attacker, target, hiddenAlly]);
    expect(isTokenFlanking(attacker as never, target as never)).toBe(false);
    const hiddenAttacker = { ...attacker, isVisible: false };
    const ally = makeToken('ally', 1, square(0, 1));
    setupCanvas(true, [hiddenAttacker, target, ally]);
    expect(isTokenFlanking(hiddenAttacker as never, target as never)).toBe(false);
  });
});

describe('selected-token flanking square highlights', () => {
  it('finds squares that would complete a flank against each opposed token, merging duplicates', () => {
    const selected = makeToken('selected', 1, square(0, 0));
    const enemy = makeToken('enemy', -1, square(0, 2));
    const ally = makeToken('ally', 1, square(0, 3));
    setupCanvas(true, [selected, enemy, ally]);
    const positions = getSelectedFlankingHighlights(selected as never);
    expect(positions.some(({ i, j }) => i === 0 && j === 1)).toBe(true);
  });

  it('returns nothing without any opposed token on the canvas', () => {
    const selected = makeToken('selected', 1, square(0, 0));
    setupCanvas(true, [selected]);
    expect(getSelectedFlankingHighlights(selected as never)).toEqual([]);
  });

  it('returns nothing when no ally already threatens the opposed token', () => {
    const selected = makeToken('selected', 1, square(0, 0));
    const enemy = makeToken('enemy', -1, square(0, 2));
    setupCanvas(true, [selected, enemy]);
    expect(getSelectedFlankingHighlights(selected as never)).toEqual([]);
  });

  it('ignores a non-character selected token and non-square grids', () => {
    const selected = makeToken('selected', 1, square(0, 0), false);
    const enemy = makeToken('enemy', -1, square(0, 2));
    const ally = makeToken('ally', 1, square(0, 3));
    setupCanvas(true, [selected, enemy, ally]);
    expect(getSelectedFlankingHighlights(selected as never)).toEqual([]);

    const characterSelected = makeToken('selected', 1, square(0, 0));
    setupCanvas(false, [characterSelected, enemy, ally]);
    expect(getSelectedFlankingHighlights(characterSelected as never)).toEqual([]);
  });

  it('does not reveal an invisible enemy\'s position through flanking squares', () => {
    const selected = makeToken('selected', 1, square(0, 0));
    const hiddenEnemy = { ...makeToken('enemy', -1, square(0, 2)), isVisible: false };
    const ally = makeToken('ally', 1, square(0, 3));
    setupCanvas(true, [selected, hiddenEnemy, ally]);
    expect(getSelectedFlankingHighlights(selected as never)).toEqual([]);
  });

  it('excludes a flanking square already occupied by another visible token', () => {
    const selected = makeToken('selected', 1, square(0, 0));
    const enemy = makeToken('enemy', -1, square(0, 2));
    const ally = makeToken('ally', 1, square(0, 3));
    const blocker = makeToken('blocker', 0, square(0, 1));
    setupCanvas(true, [selected, enemy, ally, blocker]);
    const positions = getSelectedFlankingHighlights(selected as never);
    expect(positions.some(({ i, j }) => i === 0 && j === 1)).toBe(false);
  });

  it('finds no highlights against one enemy when only other enemies are present, with no real ally', () => {
    const selected = makeToken('selected', 1, square(0, 0));
    const enemy = makeToken('enemy', -1, square(0, 2));
    const otherEnemy = makeToken('otherEnemy', -1, square(5, 5));
    setupCanvas(true, [selected, enemy, otherEnemy]);
    expect(getSelectedFlankingHighlights(selected as never)).toEqual([]);
  });
});
