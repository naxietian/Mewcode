/** 应用图标：打包后优先 resources/icon.png，其次 asar 内 build/icon.png。 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function appIconPath(): string | null {
  const candidates = [join(process.resourcesPath ?? '', 'icon.png'), join(__dirname, '..', 'build', 'icon.png')];
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return null;
}