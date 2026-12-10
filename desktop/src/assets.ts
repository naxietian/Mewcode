/** 应用图标：打包后在 asar 内的 build/icon.png，其次 resources 旁的 icon.png。 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function appIconPath(): string | null {
  const candidates = [join(__dirname, '..', 'build', 'icon.png'), join(process.resourcesPath ?? '', 'icon.png')];
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return null;
}