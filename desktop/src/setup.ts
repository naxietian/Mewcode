/**
 * 首次启动设置：把用户填的 API Key 写成 ~/.mewcode/config.yaml。
 * 纯逻辑放这里（可单测），窗口与写盘由 setupWindow / main 调。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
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

/** 只生成 providers 块（不含文件头与其它配置），便于合并进已有 config.yaml。 */
export function buildProvidersBlock(values: SetupValues): string {
  return [
    'providers:',
    '  - name: default',
    `    protocol: ${values.protocol}`,
    `    base_url: ${yamlString(values.baseUrl.trim())}`,
    `    api_key: ${yamlString(values.apiKey.trim())}`,
    `    model: ${yamlString(values.model.trim())}`,
  ].join('\n');
}

export function buildConfigYaml(values: SetupValues): string {
  return [
    '# 由 mewcode 桌面端首次启动向导生成；改完重启应用生效。',
    buildProvidersBlock(values),
    'permission_mode: default',
    '',
  ].join('\n');
}

/**
 * 把 providers 块合并进已有 YAML：只替换顶层 `providers:` 段，其它顶层键
 * （mcp_servers/hooks/sandbox/permission_mode…）原样保留。没有 providers 就插到文件头。
 */
export function mergeConfigYaml(existing: string | null, providersBlock: string): string {
  if (!existing || !existing.trim()) {
    return `# 由 mewcode 桌面端设置向导生成；改完重启应用生效。\n${providersBlock}\n`;
  }
  const lines = existing.split(/\r?\n/);
  const start = lines.findIndex((l) => /^providers:\s*(#.*)?$/.test(l));
  if (start < 0) {
    return `${providersBlock}\n${existing}`;
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    // 下一个列 0 的顶层键（`key:`，不是列表项/注释/空行）标志着 providers 段结束
    if (/^[A-Za-z_][\w-]*\s*:/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const before = lines.slice(0, start);
  const after = lines.slice(end);
  return [...before, providersBlock, ...after].join('\n');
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
  if (values.workspace.trim().startsWith('~')) return '工作目录要写完整路径（不要用 ~）';
  return null;
}

/**
 * 写用户级配置：合并而非覆盖（保护已有 mcp_servers/hooks/permission_mode），
 * 先备份 .bak，再原子写（临时文件 + rename），避免写一半断电留下坏配置。
 */
export function writeUserConfig(home: string, values: SetupValues): string {
  const path = userConfigPath(home);
  mkdirSync(join(home, '.mewcode'), { recursive: true });
  let apiKey = values.apiKey;
  if (values.keepKey) {
    const old = readProviderConfig(home);
    if (old?.apiKey) apiKey = old.apiKey;
  }
  const existing = existsSync(path) ? readFileSync(path, 'utf8') : null;
  const merged = mergeConfigYaml(existing, buildProvidersBlock({ ...values, apiKey }));
  if (existing !== null) {
    try {
      copyFileSync(path, `${path}.bak`);
    } catch {
      /* 备份失败不阻断保存 */
    }
  }
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, merged, 'utf8');
  renameSync(tmp, path);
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