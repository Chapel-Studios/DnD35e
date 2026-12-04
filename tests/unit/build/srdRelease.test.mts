import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import fsExtra from 'fs-extra';
import type { Plugin } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { copyStaticFiles } = await vi.importActual<{
  copyStaticFiles: (mode: string) => Plugin;
    }>('../../../vite.config');

afterEach(() => vi.restoreAllMocks());

describe('SRD release exclusion', () => {
  it('omits the documentation pack from the production manifest but retains it in development', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd35e-srd-manifest-'));
    try {
      fs.mkdirSync(path.join(root, 'scripts'));
      fs.copyFileSync('scripts/build-system-json.mjs', path.join(root, 'scripts', 'build-system-json.mjs'));
      fs.copyFileSync('system.json.template', path.join(root, 'system.json.template'));

      const buildManifest = (dev: boolean) => {
        execFileSync(process.execPath, [
          path.join(root, 'scripts', 'build-system-json.mjs'),
          ...(dev ? ['--dev'] : []),
        ]);
        return JSON.parse(fs.readFileSync(path.join(root, 'system.json'), 'utf8')) as {
          packs: Array<{ name: string }>;
          packFolders: Array<{ packs: string[] }>;
        };
      };

      const production = buildManifest(false);
      expect(production.packs.some(pack => pack.name === 'documentation')).toBe(false);
      expect(production.packFolders.some(folder => folder.packs.includes('documentation'))).toBe(false);
      expect(production.packs.some(pack => pack.name === 'weapons')).toBe(true);

      const development = buildManifest(true);
      expect(development.packs.some(pack => pack.name === 'documentation')).toBe(true);
      expect(development.packFolders.some(folder => folder.packs.includes('documentation'))).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    ['development', true],
    ['production', false],
    ['dist', false],
  ])('copies SRD diagrams in %s mode: %s', async (mode, includesDiagrams) => {
    vi.spyOn(fsExtra, 'pathExists').mockImplementation(async () => true);
    const copy = vi.spyOn(fsExtra, 'copy').mockResolvedValue();
    const hook = copyStaticFiles(mode).closeBundle;
    if (typeof hook !== 'function') throw new Error('Expected a closeBundle function');
    await Reflect.apply(hook, {}, []);

    const sources = copy.mock.calls.map(([source]) => String(source));
    const diagrams = path.join(process.cwd(), 'src', 'assets', 'srd-journal', 'images');
    expect(sources.some(source => source.startsWith(diagrams + path.sep))).toBe(includesDiagrams);
    expect(sources).toContain(path.join(process.cwd(), 'src', 'assets', 'crown.svg'));
  });
});
