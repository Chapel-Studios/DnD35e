import { SYSTEM_ID } from '../shared.mjs';
import type { SystemSettings } from './types.mjs';

/** Typed read of a registered system setting. Use this instead of `game.settings.get(SYSTEM_ID, ...)`. */
function getSystemSetting<K extends keyof SystemSettings>(key: K): SystemSettings[K] {
  return game.settings.get(SYSTEM_ID, key) as SystemSettings[K];
}

export { getSystemSetting };
