import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { registerCombatSettings } from '@settings/combat/registration.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@settings/combat/sheet/index.mjs', () => ({ CombatSettingsConfig: class {} }));

afterEach(() => vi.unstubAllGlobals());

it('registers automatic ammunition recovery as an enabled-by-default world setting in the GM menu', () => {
  const register = vi.fn();
  const registerMenu = vi.fn();
  vi.stubGlobal('game', { settings: { register, registerMenu } });

  registerCombatSettings();

  expect(register).toHaveBeenCalledWith(SYSTEM_ID, COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY, expect.objectContaining({
    scope: 'world', type: Boolean, default: true,
  }));
  expect(register).toHaveBeenCalledWith(SYSTEM_ID, COMBAT_KEYS.DISABLE_AMMO_TRACKING, expect.objectContaining({
    scope: 'world', type: Boolean, default: false,
  }));
  expect(registerMenu).toHaveBeenCalledWith(SYSTEM_ID, expect.any(String), expect.objectContaining({ restricted: true }));
});
