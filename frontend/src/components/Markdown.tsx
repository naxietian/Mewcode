import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** 助手正文的 Markdown 渲染（D5：增量批渲染由 store 侧保证，这里只负责语法）。 */
export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: (props) => <p style={{ margin: '0 0 8px' }} {...props} />,
        pre: (props) => (
          <pre
            style={{
              background: 'var(--mantine-color-dark-8)',
              padding: 8,
              borderRadius: 6,
              overflowX: 'auto',
              fontSize: 'var(--mantine-font-size-xs)',
            }}
            {...props}
          />
        ),
        code: (props) => <code style={{ fontSize: 'var(--mantine-font-size-xs)' }} {...props} />,
      }}
    >
      {text}
    </ReactMarkdown>
  );
}