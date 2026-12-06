/**
 * Build script: generates the E2E test world's `world.json` from
 * `world.json.template`.
 *
 * Mirrors `build-system-json.mjs`. The pristine Playwright snapshot lives at
 * `tests/e2e/fixtures/test-world/srd35e-e2e/` and its manifest must track the
 * system version we're testing against. We template the version so a
 * `package.json` bump doesn't require hand-editing the snapshot manifest.
 *
 * Generated file (`world.json`) is git-ignored — only the template is committed.
 *
 * Substitutes `{{VERSION}}` from package.json.
 *
 * Usage:
 *   node scripts/build-test-world-json.mjs
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { readPackageVersion } from './package-version.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const version = readPackageVersion(root);

// --- Read template ---
// Template lives one level above the world directory so it survives snapshot
// rebuilds (the world dir gets wiped + recopied wholesale during snapshot
// regeneration; the template is the durable, committed source of truth).
const testWorldDir = path.join(root, 'tests', 'e2e', 'fixtures', 'test-world');
const templatePath = path.join(testWorldDir, 'world.json.template');
if (!fs.existsSync(templatePath)) {
  console.error(`❌ world.json.template not found at ${templatePath}`);
  process.exit(1);
}

let content = fs.readFileSync(templatePath, 'utf8');
content = content.replace('{{VERSION}}', version);

// Validate result is valid JSON
try {
  JSON.parse(content);
} catch (err) {
  console.error('❌ Generated world.json is not valid JSON:', err.message);
  process.exit(1);
}

// --- Write world.json into the world directory ---
const outputPath = path.join(testWorldDir, 'srd35e-e2e', 'world.json');
fs.writeFileSync(outputPath, content);
console.log(`✅ Generated test-world world.json (version: ${version})`);
