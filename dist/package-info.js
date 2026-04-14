import { readFileSync } from 'node:fs';
let cachedInfo;
export function getPackageVersion() {
    if (!cachedInfo) {
        const packageJsonUrl = new URL('../package.json', import.meta.url);
        cachedInfo = JSON.parse(readFileSync(packageJsonUrl, 'utf8'));
    }
    return cachedInfo.version ?? '0.0.0';
}
//# sourceMappingURL=package-info.js.map