import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import type { SquareFootprint } from '@documents/token/logic/squareFootprint.mjs';
import { refreshThreatenedSquares, registerThreatenedSquares } from '@documents/token/logic/threatenedSquares.mjs';
import { clearThreatenedTokenBadges, positionThreatenedTokenBadges, updateThreatenedTokenBadges } from '@documents/token/logic/threatenedTokenBadges.mjs';
import { AVAILABLE_AOO_COLOR, THREAT_COLOR, THREAT_HIGHLIGHT_LAYER } from '@documents/token/logic/threatHighlights.mjs';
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

const makeToken = (id: string, disposition: number) => ({
  id, actor: { type: 'character', statuses: new Set<string>(), system: { aooCount: 1 } }, isVisible: true,
  bounds: [0, 0, 1, 1] as SquareFootprint,
  document: { disposition, getFlag: vi.fn((_scope: string, _key: string): unknown => undefined) },
});

function setupCanvas() {
  const selected = makeToken('selected', 1);
  const hostile = makeToken('hostile', -1);
  const layer = {
    clearHighlightLayer: vi.fn(), addHighlightLayer: vi.fn(),
    highlightPosition: vi.fn(), destroyHighlightLayer: vi.fn(),
  };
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
  vi.stubGlobal('canvas', { ready: true, scene: { id: 'scene' }, grid, tokens, interface: { grid: layer } });
  vi.stubGlobal('game', { settings, user, combat });
  return { selected, hostile, layer, grid, tokens, settings, user, combatant, combat };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1, NEUTRAL: 0 } });
});
afterEach(() => vi.unstubAllGlobals());

describe('threat overlay integration', () => {
  it('renders actual grid top-left points and resolves availability by token, not actor', () => {
    const { layer, user, combat } = setupCanvas();
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
    expect(layer.highlightPosition).toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, { x: 100, y: 0, color: THREAT_COLOR, alpha: 0.25 }
    );
    user.isGM = true;
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: AVAILABLE_AOO_COLOR, aooAvailable: true }]);
    expect(combat.getCombatantsByToken).toHaveBeenCalledWith('hostile');
    expect(layer.highlightPosition).toHaveBeenLastCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: AVAILABLE_AOO_COLOR })
    );
  });

  it('ignores a foreign-scene encounter with a matching token id when showing GM threats on selection', () => {
    const { layer, user, combat } = setupCanvas();
    user.isGM = true;
    combat.scene.id = 'other-scene';
    refreshThreatenedSquares();
    expect(combat.getCombatantsByToken).not.toHaveBeenCalled();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: THREAT_COLOR, aooAvailable: false },
    ]);
    expect(layer.highlightPosition).toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: THREAT_COLOR })
    );
    expect(layer.highlightPosition).not.toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: AVAILABLE_AOO_COLOR })
    );
  });

  it('keeps GM threat geometry but suppresses availability during Total Defense and restores it when removed', () => {
    const { layer, user, hostile } = setupCanvas();
    user.isGM = true;
    hostile.actor.statuses.add(TOTAL_DEFENSE_CONDITION_ID);
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: THREAT_COLOR, aooAvailable: false },
    ]);
    expect(layer.highlightPosition).toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: THREAT_COLOR })
    );
    expect(layer.highlightPosition).not.toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: AVAILABLE_AOO_COLOR })
    );
    hostile.actor.statuses.delete(TOTAL_DEFENSE_CONDITION_ID);
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: AVAILABLE_AOO_COLOR, aooAvailable: true },
    ]);
    expect(layer.highlightPosition).toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: AVAILABLE_AOO_COLOR })
    );
  });

  it('requires both a positive effective AoO count and an unspent pool for GM availability', () => {
    const { layer, user, hostile, combatant } = setupCanvas();
    user.isGM = true;
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: AVAILABLE_AOO_COLOR, aooAvailable: true },
    ]);
    hostile.actor.system.aooCount = 0;
    layer.highlightPosition.mockClear();
    refreshThreatenedSquares();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([
      { id: 'selected', color: THREAT_COLOR, aooAvailable: false },
    ]);
    expect(layer.highlightPosition).toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: THREAT_COLOR })
    );
    expect(layer.highlightPosition).not.toHaveBeenCalledWith(
      THREAT_HIGHLIGHT_LAYER, expect.objectContaining({ color: AVAILABLE_AOO_COLOR })
    );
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
    const { layer, hostile } = setupCanvas();
    refreshThreatenedSquares();
    const highlights = layer.highlightPosition.mock.calls.slice();
    expect(highlights.length).toBeGreaterThan(0);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
    layer.highlightPosition.mockClear();
    if (blocker === 'totalDefense') hostile.actor.statuses.add(TOTAL_DEFENSE_CONDITION_ID);
    else hostile.actor.system.aooCount = 0;
    refreshThreatenedSquares();
    expect(layer.highlightPosition.mock.calls).toEqual(highlights);
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
  });

  it.each(['unseen-source', 'unseen-selection', 'released', 'setting-off', 'non-square'])(
    'clears and does not render for %s',
    reason => {
      const { layer, hostile, selected, tokens, grid, settings } = setupCanvas();
      if (reason === 'unseen-source') hostile.isVisible = false;
      if (reason === 'unseen-selection') selected.isVisible = false;
      if (reason === 'released') tokens.controlled = [];
      if (reason === 'setting-off') settings.get.mockReturnValue(false);
      if (reason === 'non-square') grid.isSquare = false;
      refreshThreatenedSquares();
      expect(layer.clearHighlightLayer).toHaveBeenCalledWith(THREAT_HIGHLIGHT_LAYER);
      expect(layer.highlightPosition).not.toHaveBeenCalled();
      if (reason === 'unseen-source') expect(updateThreatenedTokenBadges).toHaveBeenCalledWith([]);
      else expect(clearThreatenedTokenBadges).toHaveBeenCalled();
    }
  );

  it('limits square shading to a started encounter on this scene while keeping the badge outside combat', () => {
    const { layer, settings, combat } = setupCanvas();
    settings.get.mockImplementation((_scope, key) => key === 'threatened-display-mode' ? 'combatOnly' : true);
    combat.started = false;
    refreshThreatenedSquares();
    expect(layer.highlightPosition).not.toHaveBeenCalled();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
    combat.started = true;
    refreshThreatenedSquares();
    expect(layer.highlightPosition).toHaveBeenCalled();
    layer.highlightPosition.mockClear();
    combat.scene.id = 'other-scene';
    refreshThreatenedSquares();
    expect(layer.highlightPosition).not.toHaveBeenCalled();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
  });

  it('keeps on-selection shading available outside combat', () => {
    const { layer, combat } = setupCanvas();
    combat.started = false;
    refreshThreatenedSquares();
    expect(layer.highlightPosition).toHaveBeenCalled();
  });

  it('suppresses only the flagged source visualization, not incoming threats to that token', () => {
    const { layer, hostile, selected } = setupCanvas();
    hostile.document.getFlag.mockReturnValue(false);
    refreshThreatenedSquares();
    expect(layer.highlightPosition).not.toHaveBeenCalled();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([]);
    hostile.document.getFlag.mockReturnValue(true);
    selected.document.getFlag.mockReturnValue(false);
    refreshThreatenedSquares();
    expect(layer.highlightPosition).toHaveBeenCalled();
    expect(updateThreatenedTokenBadges).toHaveBeenLastCalledWith([{ id: 'selected', color: THREAT_COLOR }]);
  });

  it('coalesces hooks, redraws settings changes and cancels queued rendering on teardown', async () => {
    const { layer } = setupCanvas();
    const callbacks = new Map<string, (...args: unknown[]) => void>();
    vi.stubGlobal('Hooks', { on: (name: string, callback: (...args: unknown[]) => void) => callbacks.set(name, callback) });
    const fire = (name: string, ...args: unknown[]) => callbacks.get(name)!(...args);
    registerThreatenedSquares();
    fire('canvasReady');
    fire('controlToken');
    fire('refreshToken');
    await Promise.resolve();
    expect(layer.clearHighlightLayer).toHaveBeenCalledTimes(1);
    layer.clearHighlightLayer.mockClear();
    for (const hook of ['updateItem', 'updateActor', 'updateActiveEffect', 'updateCombatant', 'sightRefresh']) fire(hook);
    await Promise.resolve();
    expect(layer.clearHighlightLayer).toHaveBeenCalledTimes(1);
    fire('updateSetting', { key: 'srd35e.threatened-show-squares' });
    await Promise.resolve();
    expect(layer.clearHighlightLayer).toHaveBeenCalledTimes(2);
    fire('updateSetting', { key: 'srd35e.threatened-display-mode' });
    await Promise.resolve();
    expect(layer.clearHighlightLayer).toHaveBeenCalledTimes(3);
    fire('canvasPan');
    expect(positionThreatenedTokenBadges).toHaveBeenCalledOnce();
    fire('controlToken');
    fire('canvasTearDown');
    await Promise.resolve();
    expect(layer.destroyHighlightLayer).toHaveBeenCalledWith(THREAT_HIGHLIGHT_LAYER);
    expect(clearThreatenedTokenBadges).toHaveBeenCalled();
    expect(layer.clearHighlightLayer).toHaveBeenCalledTimes(3);
  });
});
