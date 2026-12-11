import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildConfigYaml, maskKey, readProviderConfig, writeUserConfig } from './setup';

let dirs: string[] = [];
function tempHome(): string {
  const d = mkdtempSync(join(tmpdir(), 'mewcode-setup-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const base = {
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-v4.1-flash-1017',
  protocol: 'openai-compat' as const,
  workspace: 'C:\\work',
};

describe('maskKey', () => {
  it('保留头 6 位和尾 4 位', () => {
    expect(maskKey('sk-ws-H.YIDDEDxyz1234fKOs')).toBe('sk-ws-****fKOs');
  });
});

describe('readProviderConfig', () => {
  it('从已有 config.yaml 读回字段', () => {
    const home = tempHome();
    writeUserConfig(home, { ...base, apiKey: 'sk-real-key-1234' });
    const got = readProviderConfig(home);
    expect(got?.apiKey).toBe('sk-real-key-1234');
    expect(got?.baseUrl).toBe(base.baseUrl);
    expect(got?.model).toBe(base.model);
    expect(got?.protocol).toBe('openai-compat');
  });

  it('没有配置时返回 null', () => {
    expect(readProviderConfig(tempHome())).toBeNull();
  });
});

describe('writeUserConfig keepKey', () => {
  it('只改其它字段时沿用原 api_key', () => {
    const home = tempHome();
    writeUserConfig(home, { ...base, apiKey: 'sk-original-9999' });
    writeUserConfig(home, { ...base, apiKey: '', keepKey: true, model: 'deepseek-chat' });
    const text = buildConfigYaml({ ...base, apiKey: readProviderConfig(home)!.apiKey! });
    expect(readProviderConfig(home)?.apiKey).toBe('sk-original-9999');
    expect(readProviderConfig(home)?.model).toBe('deepseek-chat');
    expect(text).toContain("'sk-original-9999'");
  });

  it('填了新 Key 就覆盖', () => {
    const home = tempHome();
    writeUserConfig(home, { ...base, apiKey: 'sk-original-9999' });
    writeUserConfig(home, { ...base, apiKey: 'sk-new-1111' });
    expect(readProviderConfig(home)?.apiKey).toBe('sk-new-1111');
  });
});