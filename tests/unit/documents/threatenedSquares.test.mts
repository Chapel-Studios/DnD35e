import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import { getSelectedFlankingHighlights } from '@documents/token/logic/flankingDetection.mjs';
import { clearSquareBadges, positionSquareBadges, type SquareBadge,updateSquareBadges } from '@documents/token/logic/squareBadges.mjs';
import type { SquareFootprint } from '@documents/token/logic/squareFootprint.mjs';
import { refreshThreatenedSquares, registerThreatenedSquares } from '@documents/token/logic/threatenedSquares.mjs';
import { clearThreatenedTokenBadges, positionThreatenedTokenBadges, updateThreatenedTokenBadges } from '@documents/token/logic/threatenedTokenBadges.mjs';
import { AVAILABLE_AOO_COLOR, FLANK_COLOR,THREAT_COLOR } from '@documents/token/logic/threatHighlights.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/token/logic/threatHighlights.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('@documents/token/logic/threatHighlights.mjs')>(),
  getActorMeleeReaches: vi.fn(() => [{ baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false }]),
}));

vi.mock('@documents/token/logic/threatenedTokenBadges.mjs', () => ({
  clearThreatenedTokenBadges: vi.fn(),
  positionThreatenedTokenBadges: vi.fn(),
  updateThreatenedTokenBadges: vi.fn(),
}));

vi.mock('@documents/token/logic/squareBadges.mjs', () => ({
  clearSquareBadges: vi.fn(),
  positionSquareBadges: vi.fn(),
  updateSquareBadges: vi.fn(),
}));

vi.mock('@documents/token/logic/flankingDetection.mjs', () => ({
  getSelectedFlankingHighlights: vi.fn(() => []),
}));

const THREAT_SQUARE_BADGE = {
  i: 0, j: 1,
  icons: [{ role: 'threat', iconClass: 'fa-solid fa-swords', color: THREAT_COLOR, tooltipKey: 'srd35e.COMBAT.ThreatenedSquare' }],
};

const makeToken = (id: string, disposition: number) => ({
  id, actor: { type: 'character', statuses: new Set<string>(), system: { aooCount: 1 } }, isVisible: true,
  bounds: [0, 0, 1, 1] as SquareFootprint,
  document: { disposition, getFlag: vi.fn((_scope: string, _key: string): unknown => undefined) },
});

function setupCanvas() {
  const selected = makeToken('selected', 1);
  const hostile = makeToken('hostile', -1);
  const grid = {
    isSquare: true, getOffsetRange: (bounds: SquareFootprint) => bounds,
    getTopLeftPoint: ({ i, j }: GridOffset) => ({ x: j * 100, y: i * 100 }),
  };
  const tokens = { controlled: [selected], placeables: [selected, hostile] };
  const settings = { get: vi.fn((_scope: string, key: string): unknown =>
    key === 'threatened-display-mode' ? 'onSelection' : true) };
  const user = { isGM: false };
  const combatant = { getFlag: vi.fn(() => ({ actions: { aoo: 1 } })) };
  const combat = { started: true, scene: { id: 'scene' }, getCombatantsByToken: vi.fn((id: string) => id === hostile.id ? [combatant] : []) };
  vi.stubGlobal('canvas', { ready: true, scene: { id: 'scene' }, grid, tokens, interface: {} });
  vi.stubGlobal('game', { settings, user, combat });
  return { selected, hostile, grid, tokens, settings, user, combatant, combat };
}

function lastSquareBadges(): SquareBadge[] {
  return vi.mocked(updateSquareBadges).mock.calls.at(-1)?.[0] as SquareBadge[] ?? [];
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSelectedFlankingHighlights).mockReturnValue([]);
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1, NEUTRAL: 0 } });
});
afterEach(() => vi.unstubAllGlobals());

describe('threatened-square icon badges', () => {
  it('resolves per-square threat badges and availability by token, not actor', () => {
    const { user, combat } = setupCanvas();
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([THREAT_SQUARE_BADGE]));
    user.isGM = true;
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: AVAILABLE_AOO_COLOR, aooAvailable: true }]);
    expect(combat.getCombatantsByToken).toHaveBeenCalledWith('hostile');
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([
      expect.objectContaining({
        i: 0, j: 1,
        icons: [expect.objectContaining({ color: AVAILABLE_AOO_COLOR, tooltipKey: 'srd35e.COMBAT.ThreatenedSquareAoOAvailable' })],
      }),
    ]));
  });

  it('ignores a foreign-scene encounter with a matching token id when showing GM threats on selection', () => {
    const { user, combat } = setupCanvas();
    user.isGM = true;
    combat.scene.id = 'other-scene';
    refreshThreatenedSquares();
    expect(combat.getCombatantsByToken).not.toHaveBeenCalled();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: THREAT_COLOR, aooAvailable: false },
    ]);
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([
      expect.objectContaining({ i: 0, j: 1, icons: [expect.objectContaining({ color: THREAT_COLOR })] }),
    ]));
  });

  it('keeps GM threat geometry but suppresses availability during Total Defense and restores it when removed', () => {
    const { user, hostile } = setupCanvas();
    user.isGM = true;
    hostile.actor.statuses.add(TOTAL_DEFENSE_CONDITION_ID);
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: THREAT_COLOR, aooAvailable: false },
    ]);
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([
      expect.objectContaining({ i: 0, j: 1, icons: [expect.objectContaining({ color: THREAT_COLOR })] }),
    ]));
    hostile.actor.statuses.delete(TOTAL_DEFENSE_CONDITION_ID);
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: AVAILABLE_AOO_COLOR, aooAvailable: true },
    ]);
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([
      expect.objectContaining({ i: 0, j: 1, icons: [expect.objectContaining({ color: AVAILABLE_AOO_COLOR })] }),
    ]));
  });

  it('requires both a positive effective AoO count and an unspent pool for GM availability', () => {
    const { user, hostile, combatant } = setupCanvas();
    user.isGM = true;
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: AVAILABLE_AOO_COLOR, aooAvailable: true },
    ]);
    hostile.actor.system.aooCount = 0;
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: THREAT_COLOR, aooAvailable: false },
    ]);
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([
      expect.objectContaining({ i: 0, j: 1, icons: [expect.objectContaining({ color: THREAT_COLOR })] }),
    ]));
    hostile.actor.system.aooCount = 1;
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: AVAILABLE_AOO_COLOR, aooAvailable: true },
    ]);
    combatant.getFlag.mockReturnValue({ actions: { aoo: 0 } });
    hostile.actor.system.aooCount = 0;
    refreshThreatenedSquares();
    hostile.actor.system.aooCount = 1;
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: THREAT_COLOR, aooAvailable: false },
    ]);
  });

  it.each(['totalDefense', 'zeroAooCount'])('does not change player highlights or badge state for %s', blocker => {
    const { hostile } = setupCanvas();
    refreshThreatenedSquares();
    const badges = lastSquareBadges();
    expect(badges.length).toBeGreaterThan(0);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
    if (blocker === 'totalDefense') hostile.actor.statuses.add(TOTAL_DEFENSE_CONDITION_ID);
    else hostile.actor.system.aooCount = 0;
    refreshThreatenedSquares();
    expect(lastSquareBadges()).toEqual(badges);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
  });

  it.each(['unseen-source', 'unseen-selection', 'released', 'setting-off', 'non-square'])(
    'clears and does not render for %s',
    reason => {
      const { hostile, selected, tokens, grid, settings } = setupCanvas();
      if (reason === 'unseen-source') hostile.isVisible = false;
      if (reason === 'unseen-selection') selected.isVisible = false;
      if (reason === 'released') tokens.controlled = [];
      if (reason === 'setting-off') settings.get.mockReturnValue(false);
      if (reason === 'non-square') grid.isSquare = false;
      refreshThreatenedSquares();
      if (reason === 'unseen-source') {
        expect(updateThreatenedTokenBadges).toHaveBeenCalledWith([]);
        expect(updateSquareBadges).toHaveBeenCalledWith([]);
      } else {
        expect(clearThreatenedTokenBadges).toHaveBeenCalled();
        expect(clearSquareBadges).toHaveBeenCalled();
        expect(updateSquareBadges).not.toHaveBeenCalled();
      }
    }
  );

  it('limits square shading to a started encounter on this scene while keeping the badge outside combat', () => {
    const { settings, combat } = setupCanvas();
    settings.get.mockImplementation((_scope, key) => key === 'threatened-display-mode' ? 'combatOnly' : true);
    combat.started = false;
    refreshThreatenedSquares();
    expect(lastSquareBadges()).toEqual([]);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
    combat.started = true;
    refreshThreatenedSquares();
    expect(lastSquareBadges().length).toBeGreaterThan(0);
    combat.scene.id = 'other-scene';
    refreshThreatenedSquares();
    expect(lastSquareBadges()).toEqual([]);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
  });

  it('keeps on-selection shading available outside combat', () => {
    const { combat } = setupCanvas();
    combat.started = false;
    refreshThreatenedSquares();
    expect(lastSquareBadges().length).toBeGreaterThan(0);
  });

  it('suppresses only the flagged source visualization, not incoming threats to that token', () => {
    const { hostile, selected } = setupCanvas();
    hostile.document.getFlag.mockReturnValue(false);
    refreshThreatenedSquares();
    expect(lastSquareBadges()).toEqual([]);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([]);
    hostile.document.getFlag.mockReturnValue(true);
    selected.document.getFlag.mockReturnValue(false);
    refreshThreatenedSquares();
    expect(lastSquareBadges().length).toBeGreaterThan(0);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
  });

  it('merges flanking squares with threat squares and keeps flanking combat-only', () => {
    const { combat } = setupCanvas();
    vi.mocked(getSelectedFlankingHighlights).mockReturnValue([{ i: 3, j: 4 }]);
    refreshThreatenedSquares();
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([
      { i: 3, j: 4, icons: [{ role: 'flank', iconClass: 'fa-solid fa-people-arrows-left-right', color: FLANK_COLOR, tooltipKey: 'srd35e.COMBAT.FlankingSquare' }] },
    ]));
    combat.started = false;
    refreshThreatenedSquares();
    expect(lastSquareBadges().some(badge => badge.i === 3 && badge.j === 4)).toBe(false);
  });

  it('shows both threat and flanking icons on a square that carries both roles', () => {
    setupCanvas();
    vi.mocked(getSelectedFlankingHighlights).mockReturnValue([{ i: 0, j: 1 }]);
    refreshThreatenedSquares();
    expect(lastSquareBadges()).toEqual(expect.arrayContaining([
      {
        i: 0, j: 1,
        icons: [
          { role: 'threat', iconClass: 'fa-solid fa-swords', color: THREAT_COLOR, tooltipKey: 'srd35e.COMBAT.ThreatenedSquare' },
          { role: 'flank', iconClass: 'fa-solid fa-people-arrows-left-right', color: FLANK_COLOR, tooltipKey: 'srd35e.COMBAT.FlankingSquare' },
        ],
      },
    ]));
  });

  it('never badges the threatening token\'s own occupied square', () => {
    setupCanvas();
    refreshThreatenedSquares();
    expect(lastSquareBadges().some(badge => badge.i === 0 && badge.j === 0)).toBe(false);
  });

  it('excludes a square from threat and flanking badges once any token occupies it', () => {
    const { tokens } = setupCanvas();
    vi.mocked(getSelectedFlankingHighlights).mockReturnValue([{ i: 0, j: 1 }]);
    refreshThreatenedSquares();
    expect(lastSquareBadges().some(badge => badge.i === 0 && badge.j === 1)).toBe(true);
    const occupant = { ...makeToken('occupant', 0), bounds: [0, 1, 1, 2] as SquareFootprint };
    tokens.placeables = [...tokens.placeables, occupant];
    refreshThreatenedSquares();
    expect(lastSquareBadges().some(badge => badge.i === 0 && badge.j === 1)).toBe(false);
  });

  it('does not let an invisible occupant suppress a badge and reveal its position by absence', () => {
    const { tokens } = setupCanvas();
    vi.mocked(getSelectedFlankingHighlights).mockReturnValue([{ i: 0, j: 1 }]);
    const hiddenOccupant = { ...makeToken('hidden-occupant', 0), bounds: [0, 1, 1, 2] as SquareFootprint, isVisible: false };
    tokens.placeables = [...tokens.placeables, hiddenOccupant];
    refreshThreatenedSquares();
    expect(lastSquareBadges().some(badge => badge.i === 0 && badge.j === 1)).toBe(true);
  });

  it('coalesces hooks, redraws settings changes, repositions badges on pan and cancels queued rendering on teardown', async () => {
    setupCanvas();
    const callbacks = new Map<string, (...args: unknown[]) => void>();
    vi.stubGlobal('Hooks', { on: (name: string, callback: (...args: unknown[]) => void) => callbacks.set(name, callback) });
    const fire = (name: string, ...args: unknown[]) => callbacks.get(name)!(...args);
    registerThreatenedSquares();
    fire('canvasReady');
    fire('controlToken');
    fire('refreshToken');
    await Promise.resolve();
    expect(updateSquareBadges).toHaveBeenCalledTimes(1);
    vi.mocked(updateSquareBadges).mockClear();
    for (const hook of ['updateItem', 'updateActor', 'updateActiveEffect', 'updateCombatant', 'sightRefresh']) fire(hook);
    await Promise.resolve();
    expect(updateSquareBadges).toHaveBeenCalledTimes(1);
    fire('updateSetting', { key: 'srd35e.threatened-show-squares' });
    await Promise.resolve();
    expect(updateSquareBadges).toHaveBeenCalledTimes(2);
    fire('updateSetting', { key: 'srd35e.threatened-display-mode' });
    await Promise.resolve();
    expect(updateSquareBadges).toHaveBeenCalledTimes(3);
    fire('updateSetting', { key: 'srd35e.square-badge-corner' });
    expect(positionSquareBadges).toHaveBeenCalledOnce();
    expect(updateSquareBadges).toHaveBeenCalledTimes(3);
    fire('canvasPan');
    expect(positionThreatenedTokenBadges).toHaveBeenCalledOnce();
    expect(positionSquareBadges).toHaveBeenCalledTimes(2);
    fire('controlToken');
    fire('canvasTearDown');
    await Promise.resolve();
    expect(clearThreatenedTokenBadges).toHaveBeenCalled();
    expect(clearSquareBadges).toHaveBeenCalled();
    expect(updateSquareBadges).toHaveBeenCalledTimes(3);
  });
});
