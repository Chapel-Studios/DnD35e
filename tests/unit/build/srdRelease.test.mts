import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import fsExtra from 'fs-extra';
import type { Plugin } from 'vite';
import { transformWithEsbuild } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { copyStaticFiles } = await vi.importActual<{
  copyStaticFiles: (mode: string) => Plugin;
    }>('../../../vite.config');

afterEach(() => vi.restoreAllMocks());

describe('SRD release exclusion', () => {
  it.each([
    ['development', true],
    ['production', false],
    ['dist', false],
  ])('includes the build-warning request in %s mode: %s', async (mode, expected) => {
    const source = fs.readFileSync('src/main.mts', 'utf8');
    const result = await transformWithEsbuild(source, 'src/main.mts', {
      define: { 'import.meta.env.MODE': JSON.stringify(mode) },
      minifySyntax: true,
    });
    expect(result.code.includes('build-warnings.json')).toBe(expected);
  });

  it('omits the documentation pack from the production manifest but retains it in development', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'srd35e-srd-manifest-'));
    try {
      fs.mkdirSync(path.join(root, 'scripts'));
      fs.copyFileSync('scripts/build-system-json.mjs', path.join(root, 'scripts', 'build-system-json.mjs'));
      fs.copyFileSync('scripts/package-version.mjs', path.join(root, 'scripts', 'package-version.mjs'));
      fs.copyFileSync('system.json.template', path.join(root, 'system.json.template'));
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '14.2.3' }));

      const buildManifest = (dev: boolean) => {
        execFileSync(process.execPath, [
          path.join(root, 'scripts', 'build-system-json.mjs'),
          ...(dev ? ['--dev'] : []),
        ]);
        return JSON.parse(fs.readFileSync(path.join(root, 'system.json'), 'utf8')) as {
          version: string;
          manifest: string;
          download: string;
          packs: Array<{ name: string }>;
          packFolders: Array<{ packs: string[] }>;
        };
      };

      const production = buildManifest(false);
      expect(production.version).toBe('14.2.3');
      expect(production.manifest).toBe('https://github.com/Chapel-Studios/DnD35e/releases/download/v14.2.3/system.json');
      expect(production.download).toBe('https://github.com/Chapel-Studios/DnD35e/releases/download/v14.2.3/srd35e-dist-v14.2.3.zip');
      expect(JSON.stringify(production)).not.toContain('{{VERSION}}');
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

  describe('release manifest versions', () => {
    it('uses the package version for the E2E world and fails on invalid versions', () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'srd35e-world-manifest-'));
      try {
        const scripts = path.join(root, 'scripts');
        const worldDir = path.join(root, 'tests', 'e2e', 'fixtures', 'test-world');
        fs.mkdirSync(scripts);
        fs.mkdirSync(path.join(worldDir, 'srd35e-e2e'), { recursive: true });
        for (const script of ['build-system-json.mjs', 'build-test-world-json.mjs', 'package-version.mjs']) {
          fs.copyFileSync(path.join('scripts', script), path.join(scripts, script));
        }
        fs.copyFileSync('system.json.template', path.join(root, 'system.json.template'));
        fs.copyFileSync('tests/e2e/fixtures/test-world/world.json.template', path.join(worldDir, 'world.json.template'));
        const packagePath = path.join(root, 'package.json');
        fs.writeFileSync(packagePath, JSON.stringify({ version: '14.2.3' }));

        const worldScript = path.join(scripts, 'build-test-world-json.mjs');
        execFileSync(process.execPath, [worldScript]);
        const world = JSON.parse(fs.readFileSync(path.join(worldDir, 'srd35e-e2e', 'world.json'), 'utf8')) as {
          systemVersion: string;
        };
        expect(world.systemVersion).toBe('14.2.3');

        for (const version of ['', '14.0.0-poc.1', undefined]) {
          fs.writeFileSync(packagePath, JSON.stringify({ version }));
          for (const script of ['build-system-json.mjs', 'build-test-world-json.mjs']) {
            expect(() => execFileSync(process.execPath, [path.join(scripts, script)], { stdio: 'pipe' })).toThrow();
          }
        }
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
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
