import fs from 'node:fs';
import path from 'node:path';

export function readPackageVersion(root) {
  const packagePath = path.join(root, 'package.json');
  const { version } = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Invalid numeric package version in ${packagePath}: ${String(version)}`);
  }
  return version;
}
