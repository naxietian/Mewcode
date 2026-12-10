/**
 * 首次启动设置：把用户填的 API Key 写成 ~/.mewcode/config.yaml。
 * 纯逻辑放这里（可单测），窗口与写盘由 setupWindow / main 调。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface SetupValues {
  apiKey: string;
  /** 用户没改 Key 时只更新其它字段，沿用原有 api_key */
  keepKey?: boolean;
  baseUrl: string;
  model: string;
  /** openai | openai-compat | anthropic */
  protocol: 'openai' | 'openai-compat' | 'anthropic';
  /** 默认工作区目录；后端以它为 cwd（会话、文件历史都落在这里） */
  workspace: string;
}

export const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
export const DEFAULT_MODEL = 'deepseek-v4.1-flash-1017';
export const DEFAULT_PROTOCOL: SetupValues['protocol'] = 'openai-compat';

/** YAML 单引号标量：内部单引号写成两个，其余字符原样。 */
export function yamlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function buildConfigYaml(values: SetupValues): string {
  return [
    '# 由 mewcode 桌面端首次启动向导生成；改完重启应用生效。',
    'providers:',
    '  - name: default',
    `    protocol: ${values.protocol}`,
    `    base_url: ${yamlString(values.baseUrl.trim())}`,
    `    api_key: ${yamlString(values.apiKey.trim())}`,
    `    model: ${yamlString(values.model.trim())}`,
    'permission_mode: default',
    '',
  ].join('\n');
}

/** 用户级配置路径；后端 ConfigLoader 会读 ~/.mewcode/config.yaml。 */
export function userConfigPath(home: string): string {
  return join(home, '.mewcode', 'config.yaml');
}

export function defaultWorkspace(home: string): string {
  return join(home, 'mewcode-workspace');
}

/** 目录里有没有可用的 provider 配置（只看 api_key 是否被填过）。 */
export function hasProviderConfig(dir: string): boolean {
  const file = join(dir, '.mewcode', 'config.yaml');
  const alt = join(dir, '.mewcode', 'config.yml');
  const path = existsSync(file) ? file : existsSync(alt) ? alt : null;
  if (!path) return false;
  try {
    return /^[\s-]*api_key:\s*['"]?[^'"\s#]/m.test(readFileSync(path, 'utf8'));
  } catch {
    return false;
  }
}

export function validateSetup(values: SetupValues): string | null {
  if (!values.keepKey && !values.apiKey.trim()) return 'API Key 不能为空';
  if (/^(sk-)?x{3,}|your[-_ ]?api[-_ ]?key/i.test(values.apiKey.trim())) return '请填写真实的 API Key';
  if (!/^https?:\/\//i.test(values.baseUrl.trim())) return 'Base URL 必须是 http(s) 地址';
  if (!values.model.trim()) return '模型名不能为空';
  if (!values.workspace.trim()) return '工作目录不能为空';
  return null;
}

/** 写用户级配置；返回写入的路径。 */
export function writeUserConfig(home: string, values: SetupValues): string {
  const path = userConfigPath(home);
  mkdirSync(join(home, '.mewcode'), { recursive: true });
  let apiKey = values.apiKey;
  if (values.keepKey) {
    const old = readProviderConfig(home);
    if (old?.apiKey) apiKey = old.apiKey;
  }
  writeFileSync(path, buildConfigYaml({ ...values, apiKey }), 'utf8');
  return path;
}
/** 掩码显示：保留头 6 位和尾 4 位，中间打码（如 sk-ws-****fKOs）。 */
export function maskKey(key: string): string {
  const k = key.trim();
  if (k.length <= 10) return k.slice(0, 2) + '****' + k.slice(-2);
  return k.slice(0, 6) + '****' + k.slice(-4);
}

/** 从已有 config.yaml / config.yml 读出 provider 字段；读不到返回 null。 */
export function readProviderConfig(dir: string): Partial<SetupValues> | null {
  const paths = [join(dir, '.mewcode', 'config.yaml'), join(dir, '.mewcode', 'config.yml')];
  const path = paths.find((p) => existsSync(p));
  if (!path) return null;
  try {
    const text = readFileSync(path, 'utf8');
    const pick = (name: string): string | undefined => {
      const m = new RegExp(`^\\s*${name}:\\s*['"]?(.*?)['"]?\\s*$`, 'm').exec(text);
      return m ? m[1] : undefined;
    };
    const protocol = pick('protocol');
    const apiKey = pick('api_key');
    if (!apiKey) return null;
    return {
      apiKey,
      baseUrl: pick('base_url'),
      model: pick('model'),
      protocol: protocol === 'openai' || protocol === 'anthropic' ? protocol : 'openai-compat',
    };
  } catch {
    return null;
  }
}

