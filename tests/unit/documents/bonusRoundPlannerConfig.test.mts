// @vitest-environment happy-dom

import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import type { BonusRoundPlan, CombatTrackerTurn } from '@documents/combat/combatTrackerTypes.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const operations = vi.hoisted(() => ({
  create: vi.fn(),
  edit: vi.fn(),
  saveAndStart: vi.fn(),
  close: vi.fn(),
  AlreadyActiveError: class extends Error {},
}));

vi.mock('@documents/combat/bonusRoundStore.mjs', () => ({
  createPendingBonusRound: operations.create,
  editPendingBonusRound: operations.edit,
  saveAndStartBonusRound: operations.saveAndStart,
  BonusRoundAlreadyActiveError: operations.AlreadyActiveError,
}));
vi.mock('@vueApps/VueAppBaseMixin.mjs', () => ({
  useVueAppBaseMixin: (base: new () => object) => class extends base {
    async close() { operations.close(); }
  },
}));
vi.mock('@documents/document/index.mjs', () => ({
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
  useRenderModeStore: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.resetModules();
});

describe('bonus-round planner save and start', () => {
  it('starts a saved edit using the existing sequence ID', async () => {
    vi.stubGlobal('foundry', { applications: { api: { ApplicationV2: class {} } }, utils: { mergeObject: (_a: object, b: object) => b } });
    const { BonusRoundPlannerConfig } = await import('@documents/combat/combatTracker/BonusRoundPlannerConfig.mjs');
    const combat = {} as CombatDnd35e;
    const app = new BonusRoundPlannerConfig(combat, [], {
      id: 'existing', revision: 3, status: 'pending', currentRound: null, currentIndex: null,
      participants: [{ combatantId: 'a', grants: ['move'], statuses: ['pending'] }], roundIds: ['existing'],
    });
    const makeVueApp: () => { _props: { onSave: (plan: BonusRoundPlan, start: boolean) => Promise<void> } } = Reflect.get(app, '_createVueApp').bind(app);
    operations.saveAndStart.mockResolvedValue({ id: 'existing', started: true });
    await makeVueApp()._props.onSave({
      roundCount: 1,
      participants: [{ combatantId: 'a', name: 'A', active: true, unavailable: false, grants: ['move'] }],
    }, true);
    expect(operations.saveAndStart).toHaveBeenCalledWith(combat, [{ combatantId: 'a', grants: ['move'] }], 1, { id: 'existing', revision: 3 });
    expect(operations.close).toHaveBeenCalledOnce();
  });

  it('creates then starts, and leaves a saved sequence pending when starting fails', async () => {
    vi.stubGlobal('foundry', { applications: { api: { ApplicationV2: class {} } }, utils: { mergeObject: (_a: object, b: object) => b } });
    const error = vi.fn();
    vi.stubGlobal('ui', { notifications: { error } });
    const { BonusRoundPlannerConfig } = await import('@documents/combat/combatTracker/BonusRoundPlannerConfig.mjs');
    const combat = {} as CombatDnd35e;
    const turns: CombatTrackerTurn[] = [];
    const plan: BonusRoundPlan = {
      roundCount: 1,
      participants: [{ combatantId: 'a', name: 'A', active: true, unavailable: false, grants: ['aoo'] }],
    };
    const app = new BonusRoundPlannerConfig(combat, turns);
    const makeVueApp: () => { _props: { onSave: (plan: BonusRoundPlan, start: boolean) => Promise<void> } } = Reflect.get(app, '_createVueApp').bind(app);
    const save = makeVueApp()._props.onSave;
    operations.saveAndStart.mockResolvedValue({ id: 'newRound', started: false, error: new Error('initialization failed') });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    await save(plan, true);
    expect(operations.saveAndStart).toHaveBeenCalledWith(combat, [{ combatantId: 'a', grants: ['aoo'] }], 1, undefined);
    expect(error).toHaveBeenCalledWith('dnd35e.COMBAT.BONUS_ROUND.StartFailedPending', { localize: true });
    expect(operations.close).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });

  it('keeps the window open when an existing round blocks starting', async () => {
    vi.stubGlobal('foundry', { applications: { api: { ApplicationV2: class {} } }, utils: { mergeObject: (_a: object, b: object) => b } });
    const error = vi.fn();
    vi.stubGlobal('ui', { notifications: { error } });
    const { BonusRoundPlannerConfig } = await import('@documents/combat/combatTracker/BonusRoundPlannerConfig.mjs');
    const app = new BonusRoundPlannerConfig({} as CombatDnd35e, []);
    const makeVueApp: () => { _props: { onSave: (plan: BonusRoundPlan, start: boolean) => Promise<void> } } = Reflect.get(app, '_createVueApp').bind(app);
    operations.saveAndStart.mockRejectedValue(new operations.AlreadyActiveError());
    await makeVueApp()._props.onSave({
      roundCount: 1,
      participants: [{ combatantId: 'a', name: 'A', active: true, unavailable: false, grants: ['move'] }],
    }, true);
    expect(error).toHaveBeenCalledWith('dnd35e.COMBAT.BONUS_ROUND.AlreadyActive', { localize: true });
    expect(operations.close).not.toHaveBeenCalled();
  });
});
