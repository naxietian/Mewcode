import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildConfigYaml,
  buildProvidersBlock,
  defaultWorkspace,
  hasProviderConfig,
  mergeConfigYaml,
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

  it('merges providers into an existing config without dropping other keys', () => {
    const existing = [
      'permission_mode: acceptEdits',
      'mcp_servers:',
      '  - name: context7',
      '    command: npx',
      'providers:',
      '  - name: default',
      '    api_key: old',
      'sandbox:',
      '  enabled: true',
      '',
    ].join('\n');
    const merged = mergeConfigYaml(existing, buildProvidersBlock(values));
    expect(merged).toContain('permission_mode: acceptEdits');
    expect(merged).toContain('mcp_servers:');
    expect(merged).toContain('context7');
    expect(merged).toContain('sandbox:');
    expect(merged).not.toContain('api_key: old');
    expect(merged).toContain("api_key: 'sk-a''b'");
  });

  it('keeps a backup and preserves settings when the menu re-saves the key', () => {
    const home = mkdtempSync(join(tmpdir(), 'mewcode-home-'));
    mkdirSync(join(home, '.mewcode'));
    writeFileSync(
      join(home, '.mewcode', 'config.yaml'),
      'permission_mode: acceptEdits\nmcp_servers:\n  - name: m1\nproviders:\n  - name: default\n    api_key: old\n',
    );
    writeUserConfig(home, { ...values, keepKey: true });
    const text = readFileSync(userConfigPath(home), 'utf8');
    expect(text).toContain('permission_mode: acceptEdits');
    expect(text).toContain('name: m1');
    expect(text).toContain("api_key: 'old'");
    expect(text).toContain("base_url: 'https://api.deepseek.com/v1'");
    expect(readFileSync(`${userConfigPath(home)}.bak`, 'utf8')).toContain('api_key: old');
  });
});