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

  it('先切到脚本所在目录，正常路径不强制 --no-sandbox', () => {
    const text = readFileSync(launcher, 'latin1');
    expect(text).toMatch(/cd \/d "%~dp0"/);
    expect(text).toMatch(/start "" \/wait "%~dp0mewcode\.exe"/);
    expect(text).not.toMatch(/start "" \/wait "%~dp0mewcode\.exe" --no-sandbox/);
  });

  it('崩溃码触发降级：0x80000003 与 0xC0000005 的有符号/无符号写法都要覆盖', () => {
    const text = readFileSync(launcher, 'latin1');
    for (const code of ['-2147483645', '2147483651', '-1073741819', '3221225477']) {
      expect(text).toContain(code);
    }
    expect(text).toMatch(/start "" "%~dp0mewcode\.exe" --no-sandbox/);
    expect(text).toMatch(/MEWCODE_FORCE_SANDBOX_FAIL/);
  });

  it('正常退出（0）不再二次启动', () => {
    const text = readFileSync(launcher, 'latin1');
    expect(text).toMatch(/if "%CODE%"=="0" exit \/b 0/);
  });
});