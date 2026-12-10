/** 应用图标：打包后优先 resources/icon.png，其次仓库内 assets/icon.png（dev）。 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function appIconPath(): string | null {
  const candidates = [join(process.resourcesPath ?? '', 'icon.png'), join(__dirname, '..', 'assets', 'icon.png')];
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return null;
}