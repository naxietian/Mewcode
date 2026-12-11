import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const launcher = fileURLToPath(new URL('../scripts/双击这里启动-mewcode.cmd', import.meta.url));

describe('Windows 启动脚本（双击这里启动-mewcode.cmd）', () => {
  it('必须是纯 ASCII：cmd.exe 按 OEM 码页读批处理，UTF-8 中文注释会破坏解析', () => {
    const bytes = readFileSync(launcher);
    const nonAscii = [...bytes].filter((b) => b > 0x7f);
    expect(nonAscii).toHaveLength(0);
  });

  it('必须用 CRLF 行尾（LF-only 批处理在 cmd 下会被拆错）', () => {
    const text = readFileSync(launcher, 'latin1');
    expect(text).toContain('\r\n');
    expect(text).not.toMatch(/[^\r]\n/);
  });

  it('先切到脚本所在目录，再带 --no-sandbox 启动 mewcode.exe', () => {
    const text = readFileSync(launcher, 'latin1');
    expect(text).toMatch(/cd \/d "%~dp0"/);
    expect(text).toMatch(/start "" "%~dp0mewcode\.exe" --no-sandbox/);
  });
});