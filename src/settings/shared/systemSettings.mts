import { SYSTEM_ID } from '../shared.mjs';
import type { SystemSettings } from './types.mjs';

/** Typed read of a registered system setting. Use this instead of `game.settings.get(SYSTEM_ID, ...)`. */
function getSystemSetting<K extends keyof SystemSettings>(key: K): SystemSettings[K] {
  return game.settings.get(SYSTEM_ID, key) as SystemSettings[K];
}

/**
 * Saves the given keys from a settings menu and, like Foundry's core settings dialog, offers a reload when a
 * changed setting is registered with `requiresReload` (all clients for world settings).
 */
async function saveSystemSettings(keys: readonly string[], data: Record<string, unknown>): Promise<void> {
  let clientReload = false;
  let worldReload = false;
  for (const key of keys) {
    if (!(key in data)) continue;
    const changed = JSON.stringify(game.settings.get(SYSTEM_ID, key)) !== JSON.stringify(data[key]);
    await game.settings.set(SYSTEM_ID, key, data[key]);
    const setting = game.settings.settings.get(`${SYSTEM_ID}.${key}`);
    if (!changed || !setting?.requiresReload) continue;
    if (setting.scope === 'world') worldReload = true;
    else clientReload = true;
  }
  if (clientReload || worldReload) await foundry.applications.settings.SettingsConfig.reloadConfirm({ world: worldReload });
}

export { getSystemSetting, saveSystemSettings };
