import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { vi } from 'vitest';

/** A Combat whose `update()` applies keyed `flags.srd35e.*` paths and ForcedDeletion like Foundry's merge. */
function fakeRecoveryCombat(combatants: unknown[] = []) {
  const flags: Record<string, unknown> = {};
  const combat = {
    uuid: 'Combat.test',
    started: true,
    combatants,
    getFlag: (_scope: string, key: string) => foundry.utils.getProperty(flags, key),
    update: vi.fn(async (changes: Record<string, unknown>) => {
      for (const [path, value] of Object.entries(changes)) {
        const key = path.replace(/^flags\.srd35e\./, '');
        if (value instanceof foundry.data.operators.ForcedDeletion) {
          const parts = key.split('.');
          const leaf = parts.pop()!;
          const parent = foundry.utils.getProperty(flags, parts.join('.')) as Record<string, unknown> | undefined;
          if (parent) delete parent[leaf];
        } else {
          foundry.utils.setProperty(flags, key, structuredClone(value));
        }
      }
      return combat;
    }),
  };
  return combat as typeof combat & CombatSrd35e;
}

export { fakeRecoveryCombat };
