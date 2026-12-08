import { AmmoSystemModel } from '@items/physical/ammo/data/AmmoSystemModel.mjs';
import { rollAmmoRecovery } from '@items/physical/ammo/logic/ammoRecoveryRoll.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

describe('ammunition recovery', () => {
  it('defines an integer percentage with the ordinary ammunition default', () => {
    const schema = AmmoSystemModel.defineSchema();
    expect(schema.recoveryChance.options).toMatchObject({
      required: true, nullable: false, initial: 50, integer: true, min: 0, max: 100,
    });
    expect(schema).not.toHaveProperty('isAlwaysRecoverable');
  });

  it.each([
    [0, 1, false],
    [50, 50, true],
    [50, 51, false],
    [100, 100, true],
  ])('rolls a d100 at %i%% and compares %i inclusively', async (chance, total, recovered) => {
    const evaluate = vi.fn(async () => ({ total }));
    const roll = vi.fn(function () { return { evaluate }; });
    vi.stubGlobal('Roll', roll);

    await expect(rollAmmoRecovery(chance)).resolves.toEqual({ roll: total, recovered });
    expect(roll).toHaveBeenCalledWith('1d100');
    expect(evaluate).toHaveBeenCalledOnce();
  });

  it.each([-1, 101, 2.5, NaN])('rejects invalid recovery chance %s', async chance => {
    await expect(rollAmmoRecovery(chance)).rejects.toThrow('recovery chance');
  });

  it('rejects an invalid roll result instead of reporting a recovery', async () => {
    vi.stubGlobal('Roll', vi.fn(function () { return { evaluate: async () => ({ total: null }) }; }));
    await expect(rollAmmoRecovery(50)).rejects.toThrow('valid d100');
  });
});
