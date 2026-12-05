import path from 'node:path';

import fs from 'fs-extra';
import type { Plugin } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { copyStaticFiles } = await vi.importActual<{
  copyStaticFiles: (mode: string) => Plugin;
    }>('../../../vite.config');

afterEach(() => vi.restoreAllMocks());

describe('license packaging', () => {
  it.each([
    ['development', true],
    ['production', false],
    ['dist', false],
  ])('copies the required licenses in %s mode', async (mode, includesFoundryNotices) => {
    vi.spyOn(fs, 'pathExists').mockImplementation(async () => true);
    const copy = vi.spyOn(fs, 'copy').mockResolvedValue();
    const hook = copyStaticFiles(mode).closeBundle;
    if (typeof hook !== 'function') throw new Error('Expected a closeBundle function');
    await Reflect.apply(hook, {}, []);

    for (const file of ['LICENSE', 'NOTICE', 'OGL-1.0a.txt', 'THIRD_PARTY_LICENSES.txt']) {
      const call = copy.mock.calls.find(([source]) => String(source) === path.resolve(file));
      expect(call).toBeDefined();
      expect(String(call?.[1]).endsWith(path.sep + path.normalize(file))).toBe(true);
    }

    for (const file of ['types/foundry/LICENSE', 'types/foundry/NOTICE']) {
      const call = copy.mock.calls.find(([source]) => String(source) === path.resolve(file));
      expect(call !== undefined).toBe(includesFoundryNotices);
      if (call) expect(String(call[1]).endsWith(path.sep + path.normalize(file))).toBe(true);
    }
  });

  it.each(['LICENSE', 'OGL-1.0a.txt', 'THIRD_PARTY_LICENSES.txt'])('fails the build if %s cannot be copied', async file => {
    vi.spyOn(fs, 'pathExists').mockImplementation(async () => true);
    vi.spyOn(fs, 'copy').mockImplementation(async source => {
      if (String(source) === path.resolve(file)) throw new Error('missing license');
    });
    const hook = copyStaticFiles('dist').closeBundle;
    if (typeof hook !== 'function') throw new Error('Expected a closeBundle function');

    await expect(Reflect.apply(hook, {}, [])).rejects.toThrow('missing license');
  });
});
