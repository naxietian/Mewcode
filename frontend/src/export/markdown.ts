import type { Block } from '../stores/reduce';

export interface ExportMeta {
  title?: string;
  exportedAt?: Date;
  /** App 侧维护的审批结论：id → allow/deny/settled */
  decisions?: Record<string, string>;
}

const MAX_TOOL_OUTPUT = 10_000;
const MAX_TOTAL_CHARS = 5 * 1024 * 1024;

const DECISION_LABEL: Record<string, string> = {
  allow: '允许',
  deny: '拒绝',
  settled: '已处理（刷新前）',
};

function statusOf(b: Block): string {
  if (b.isError) return '失败';
  return b.output !== undefined ? '完成' : '执行中';
}

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n…（已截断，原文 ${text.length} 字）`;
}

/** 用比正文中最长反引号串多一个的围栏，避免内容里的 ``` 破版。 */
function fence(text: string, lang = ''): string {
  let ticks = 3;
  for (const run of text.match(/`{3,}/g) ?? []) {
    ticks = Math.max(ticks, run.length + 1);
  }
  const f = '`'.repeat(ticks);
  return `${f}${lang}\n${text}\n${f}`;
}

function formatTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 会话 → Markdown。纯函数，浏览器与 Electron 壳共用（下载由调用方负责）。
 */
export function sessionToMarkdown(blocks: Block[], meta: ExportMeta = {}): string {
  const out: string[] = [];
  out.push(`# ${meta.title?.trim() || 'mewcode 会话'}`, '');
  if (meta.exportedAt) out.push(`> 导出时间：${formatTime(meta.exportedAt)}`, '');

  for (const b of blocks) {
    switch (b.kind) {
      case 'user':
        out.push('## 用户', '', b.text ?? '', '');
        break;
      case 'assistant':
        out.push('## 助手', '', b.text ?? '', '');
        break;
      case 'thinking':
        out.push('<details><summary>思考过程</summary>', '', b.text ?? '', '', '</details>', '');
        break;
      case 'tool': {
        out.push(`### 工具 ${b.toolName ?? '未知'}（${statusOf(b)}）`, '');
        if (b.args !== undefined) out.push(fence(JSON.stringify(b.args, null, 2), 'json'), '');
        if (typeof b.elapsed === 'number') out.push(`> 耗时：${b.elapsed}ms`, '');
        const output = b.output ?? b.outputStream;
        if (output) out.push(fence(truncate(output, MAX_TOOL_OUTPUT)), '');
        break;
      }
      case 'permission': {
        const p = b.permission;
        if (!p) break;
        const verdict = meta.decisions?.[p.id];
        out.push(
          `> 审批：${p.toolName} — ${p.description}` +
            (verdict ? ` → ${DECISION_LABEL[verdict] ?? verdict}` : ' → 未答复'),
          '',
        );
        break;
      }
      case 'question': {
        const labels = (b.questions ?? []).map((q) => q.question).join(' / ');
        out.push(`> 追问：${labels || b.askId || ''}`, '');
        break;
      }
      case 'error':
        out.push(`> 错误：${b.text ?? ''}`, '');
        break;
      case 'compact':
        out.push(`> 上下文压缩：${b.text ?? ''}`, '');
        break;
      case 'retry':
        out.push(`> 重试：${b.retry?.reason ?? ''}（等待 ${b.retry?.waitMs ?? 0}ms）`, '');
        break;
      case 'system':
        if (b.text) out.push(`> ${b.text}`, '');
        break;
      default:
        break;
    }
  }

  let text = out.join('\n').replace(/\n{3,}/g, '\n\n');
  if (text.length > MAX_TOTAL_CHARS) {
    text = `${text.slice(0, MAX_TOTAL_CHARS)}\n\n…（导出已截断，超过 5 MB）`;
  }
  return `${text.trimEnd()}\n`;
}