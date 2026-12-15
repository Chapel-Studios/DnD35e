import { isTokenFlanking } from '@documents/token/logic/flankingDetection.mjs';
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
});
