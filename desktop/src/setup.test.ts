import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildConfigYaml,
  defaultWorkspace,
  hasProviderConfig,
  userConfigPath,
  validateSetup,
  writeUserConfig,
  yamlString,
  type SetupValues,
} from './setup';

const values: SetupValues = {
  apiKey: "sk-a'b",
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-v4.1-flash-1017',
  protocol: 'openai-compat',
  workspace: 'C:\\work\\ws',
};

describe('yaml helpers', () => {
  it('quotes single quotes by doubling', () => {
    expect(yamlString("sk-a'b")).toBe("'sk-a''b'");
  });

  it('builds a config the backend can parse', () => {
    const yaml = buildConfigYaml(values);
    expect(yaml).toContain('providers:');
    expect(yaml).toContain('protocol: openai-compat');
    expect(yaml).toContain("api_key: 'sk-a''b'");
    expect(yaml).toContain('permission_mode: default');
  });
});

describe('validateSetup', () => {
  it('accepts a filled form', () => {
    expect(validateSetup(values)).toBeNull();
  });

  it('rejects empty key / placeholders / bad url', () => {
    expect(validateSetup({ ...values, apiKey: ' ' })).toMatch(/API Key/);
    expect(validateSetup({ ...values, apiKey: 'sk-xxxx' })).toMatch(/真实/);
    expect(validateSetup({ ...values, baseUrl: 'api.deepseek.com' })).toMatch(/http/);
    expect(validateSetup({ ...values, model: '' })).toMatch(/模型/);
  });
});

describe('config discovery and writing', () => {
  it('finds a provider config only when api_key is filled', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mewcode-cfg-'));
    expect(hasProviderConfig(dir)).toBe(false);
    mkdirSync(join(dir, '.mewcode'));
    writeFileSync(join(dir, '.mewcode', 'config.yaml'), 'providers:\n  - api_key: ""\n');
    expect(hasProviderConfig(dir)).toBe(false);
    writeFileSync(join(dir, '.mewcode', 'config.yaml'), 'providers:\n  - api_key: "sk-1"\n');
    expect(hasProviderConfig(dir)).toBe(true);
  });

  it('writes to ~/.mewcode/config.yaml and is discoverable from home', () => {
    const home = mkdtempSync(join(tmpdir(), 'mewcode-home-'));
    const path = writeUserConfig(home, values);
    expect(path).toBe(userConfigPath(home));
    expect(hasProviderConfig(home)).toBe(true);
  });

  it('defaults workspace under home', () => {
    expect(defaultWorkspace('C:\\Users\\me')).toBe(join('C:\\Users\\me', 'mewcode-workspace'));
  });
});