import { readFileSync } from 'node:fs';

interface PackageInfo {
  version?: string;
}

let cachedInfo: PackageInfo | undefined;

export function getPackageVersion(): string {
  if (!cachedInfo) {
    const packageJsonUrl = new URL('../package.json', import.meta.url);
    cachedInfo = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as PackageInfo;
  }

  return cachedInfo.version ?? '0.0.0';
}
