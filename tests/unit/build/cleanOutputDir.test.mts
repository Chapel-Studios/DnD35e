import fs from 'fs-extra';
import path from 'path';
import type { Plugin } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { cleanOutputDir } = await vi.importActual<{
  cleanOutputDir: (mode: string) => Plugin;
    }>('../../../vite.config');

afterEach(() => vi.restoreAllMocks());

describe('output cleanup', () => {
  function setup() {
    vi.spyOn(fs, 'pathExists').mockImplementation(async () => true);
    const readdir = vi.spyOn(fs, 'readdir').mockImplementation(async directory => {
      const names = path.basename(String(directory)) === 'packs'
        ? ['active-pack', 'stale-pack']
        : ['packs', 'macros', 'main.mjs'];
      return names.map(name => ({ name, isDirectory: () => true }));
    });
    vi.spyOn(fs, 'readJson').mockImplementation(async () => ({
      packs: [{ name: 'active-pack', path: 'packs/active-pack' }],
    }));
    const remove = vi.spyOn(fs, 'remove').mockResolvedValue();
    const emptyDir = vi.spyOn(fs, 'emptyDir').mockResolvedValue();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    return { readdir, remove, emptyDir };
  }

  async function cleanup(mode: string, watchMode: boolean) {
    const hook = cleanOutputDir(mode).buildStart;
    if (typeof hook !== 'function') throw new Error('Expected a buildStart function');
    await Reflect.apply(hook, { meta: { watchMode } }, []);
  }

  it.each(['development', 'production', 'dist'])('never touches packs during %s watch builds', async mode => {
    const { readdir, remove, emptyDir } = setup();

    await cleanup(mode, true);
    await cleanup(mode, true);

    expect(emptyDir).not.toHaveBeenCalled();
    expect(readdir.mock.calls.every(([directory]) => path.basename(String(directory)) !== 'packs')).toBe(true);
    expect(remove.mock.calls.map(([target]) => path.basename(String(target)))).toEqual(['main.mjs', 'main.mjs']);
  });

  it('still prunes stale packs in one-shot development builds', async () => {
    const { remove, emptyDir } = setup();

    await cleanup('development', false);

    expect(emptyDir).not.toHaveBeenCalled();
    expect(remove.mock.calls.map(([target]) => path.basename(String(target)))).toEqual(['main.mjs', 'stale-pack']);
  });

  it.each(['production', 'dist'])('still empties output in one-shot %s builds', async mode => {
    const { remove, emptyDir } = setup();

    await cleanup(mode, false);

    expect(emptyDir).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
  });
});
