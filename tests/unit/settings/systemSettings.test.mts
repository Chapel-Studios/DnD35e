import { saveSystemSettings } from '@settings/shared/systemSettings.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

function setup(registered: Record<string, { scope: 'world' | 'client'; requiresReload?: boolean }>) {
  const values: Record<string, unknown> = { plain: 1, reloadWorld: false, reloadClient: 'a' };
  const reloadConfirm = vi.fn(async () => {});
  vi.stubGlobal('game', { settings: {
    get: (_scope: string, key: string) => values[key],
    set: vi.fn(async (_scope: string, key: string, value: unknown) => { values[key] = value; }),
    settings: new Map(Object.entries(registered).map(([key, config]) => [`srd35e.${key}`, config])),
  } });
  vi.stubGlobal('foundry', { ...foundry, applications: { ...foundry.applications, settings: { SettingsConfig: { reloadConfirm } } } });
  return { values, reloadConfirm };
}

const registered = {
  plain: { scope: 'world' as const },
  reloadWorld: { scope: 'world' as const, requiresReload: true },
  reloadClient: { scope: 'client' as const, requiresReload: true },
};
const keys = Object.keys(registered);

describe('saveSystemSettings', () => {
  it('saves every provided key and does not prompt when no reload setting changed', async () => {
    const { values, reloadConfirm } = setup(registered);
    await saveSystemSettings(keys, { plain: 2, reloadWorld: false });
    expect(values).toMatchObject({ plain: 2, reloadWorld: false, reloadClient: 'a' });
    expect(reloadConfirm).not.toHaveBeenCalled();
  });

  it('prompts once, reloading all clients when a changed setting is world-scoped', async () => {
    const { reloadConfirm } = setup(registered);
    await saveSystemSettings(keys, { reloadWorld: true, reloadClient: 'b' });
    expect(reloadConfirm).toHaveBeenCalledOnce();
    expect(reloadConfirm).toHaveBeenCalledWith({ world: true });
  });

  it('prompts only the current client for a changed client-scoped setting', async () => {
    const { reloadConfirm } = setup(registered);
    await saveSystemSettings(keys, { reloadClient: 'b' });
    expect(reloadConfirm).toHaveBeenCalledWith({ world: false });
  });
});
