/**
 * 跨会话搜索面板（spec Task 9）：输入停顿 300ms 后调后端 /search，结果按会话分组，
 * 点击某条命中把「会话 + 消息锚点」交给装配层（App 负责切会话并滚动）。
 *
 * 网络动作默认走 `api.search`；测试 / 装配层可注入 `search` 覆盖，避免真实请求。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Group, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { createApi } from '../lib/api';
import { readToken } from '../lib/token';
import type { SearchHit, SearchMatch } from '../types/protocol';

export type SearchFn = (query: string, limit?: number) => Promise<SearchHit[]>;

export interface SearchPanelProps {
  /** 命中某条结果：装配层切会话并滚动到该消息。 */
  onOpen: (hit: SearchHit, match: SearchMatch) => void;
  /** 搜索请求注入；缺省用 api.search（App 会传入共享的 api 客户端）。 */
  search?: SearchFn;
}

/** 输入防抖：停顿这么久才发请求，避免每个按键都打一次 /search。 */
const DEBOUNCE_MS = 300;

/**
 * 默认搜索实现：懒建一个带本地令牌的 api 客户端。
 * App 正常会显式注入 `api.search`（统一鉴权与测试可替换）；这里兜底让组件可独立工作。
 */
const defaultSearch: SearchFn = (() => {
  let client: ReturnType<typeof createApi> | null = null;
  return (query, limit) => {
    client ??= createApi(readToken(''));
    return client.search(query, limit);
  };
})();

/** 把 snippet 里所有出现的关键词包成 <mark>；不用正则，避免用户输入里的特殊字符。 */
function highlight(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle) return text;
  const haystack = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  let at = haystack.indexOf(lowerNeedle);
  let key = 0;
  while (at >= 0) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={key++}>{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
    at = haystack.indexOf(lowerNeedle, from);
  }
  if (parts.length === 0) return text;
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

export function SearchPanel({ onOpen, search = defaultSearch }: SearchPanelProps) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** 已应用结果的查询：用于区分「还在防抖/请求中」与「确实没有匹配」。 */
  const [shownQuery, setShownQuery] = useState('');
  /** 请求序号：只有最新一次请求的结果能落屏，防止慢响应覆盖新结果。 */
  const seqRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    seqRef.current += 1;
    const seq = seqRef.current;

    if (!q) {
      // 空关键词不请求；清空旧结果与错误。
      setHits([]);
      setError(null);
      setShownQuery('');
      return;
    }

    setError(null);
    const timer = window.setTimeout(() => {
      search(q)
        .then((results) => {
          if (seq !== seqRef.current) return;
          setHits(results);
          setShownQuery(q);
        })
        .catch((e: unknown) => {
          if (seq !== seqRef.current) return;
          // 失败只显示错误，不清空已有结果（用户还能点之前搜到的消息）。
          setError(e instanceof Error ? e.message : String(e));
          setShownQuery(q);
        });
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [query, search]);

  const trimmed = query.trim();
  const pending = trimmed !== '' && shownQuery !== trimmed;
  const empty = trimmed !== '' && shownQuery === trimmed && !error && hits.length === 0;

  return (
    <Box data-testid="search-panel" mb="xs">
      <TextInput
        size="xs"
        placeholder="搜索历史消息"
        aria-label="搜索历史消息"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      {error && (
        <Text size="xs" c="red" mt={4} data-testid="search-error">
          搜索失败：{error}
        </Text>
      )}
      {pending && !error && (
        <Text size="xs" c="dimmed" mt={4}>
          搜索中…
        </Text>
      )}
      {empty && (
        <Text size="xs" c="dimmed" mt={4}>
          没有匹配的消息
        </Text>
      )}
      {hits.length > 0 && (
        <Box mt="xs" mah={320} style={{ overflowY: 'auto' }}>
          <Stack gap="sm">
            {hits.map((hit) => (
              <Box key={hit.sessionId} data-testid="search-hit">
                <Group gap="xs" wrap="nowrap" justify="space-between">
                  <Text size="xs" fw={600} truncate>
                    {hit.title || '新会话'}
                  </Text>
                  <Text size="xs" c="dimmed" ff="monospace" title={hit.sessionId}>
                    {hit.sessionId.slice(0, 8)}
                  </Text>
                </Group>
                <Stack gap={2} mt={4}>
                  {hit.matches.map((match, index) => (
                    <UnstyledButton
                      key={`${hit.sessionId}-${index}`}
                      data-testid="search-match"
                      onClick={() => onOpen(hit, match)}
                      style={{ textAlign: 'left', borderRadius: 4, padding: '2px 4px' }}
                    >
                      <Text size="xs" c="dimmed" component="span">
                        {match.role === 'user' ? '你：' : '助手：'}
                      </Text>
                      <Text size="xs" component="span" style={{ whiteSpace: 'pre-wrap' }}>
                        {highlight(match.snippet, shownQuery)}
                      </Text>
                    </UnstyledButton>
                  ))}
                </Stack>
              </Box>
            ))}
          </Stack>
        </Box>
      )}
    </Box>
  );
}