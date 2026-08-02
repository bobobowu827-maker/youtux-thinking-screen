interface MarkdownRendererProps {
  markdown: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderInline(text: string): string {
  let html = escapeHtml(text);
  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  // Italic
  html = html.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');
  // Inline code
  html = html.replace(/`(.+?)`/g, '<code style="font-family:ui-monospace, Consolas, monospace; background:rgba(0,0,0,0.06); padding:1px 4px; border-radius:3px;">$1</code>');
  return html;
}

function classifyBlock(text: string): 'source' | 'thought' | null {
  if (text.includes('原文要点')) return 'source';
  if (text.includes('我的想法')) return 'thought';
  return null;
}

export function MarkdownRenderer({ markdown }: MarkdownRendererProps) {
  const lines = markdown.split('\n');
  const elements: React.ReactNode[] = [];
  let key = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(---|___|\*\*\*)$/.test(trimmed)) {
      elements.push(<hr key={key++} style={{ border: 'none', borderTop: '1px solid var(--border, #e5e4e7)', margin: '12px 0' }} />);
      i++;
      continue;
    }

    // Headers
    if (trimmed.startsWith('# ')) {
      elements.push(
        <h1 key={key++} style={{ fontSize: 22, margin: '16px 0 8px' }} dangerouslySetInnerHTML={{ __html: renderInline(trimmed.slice(2)) }} />,
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      elements.push(
        <h2 key={key++} style={{ fontSize: 18, margin: '14px 0 8px' }} dangerouslySetInnerHTML={{ __html: renderInline(trimmed.slice(3)) }} />,
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('### ')) {
      elements.push(
        <h3 key={key++} style={{ fontSize: 15, margin: '10px 0 6px', color: 'var(--accent, #aa3bff)' }} dangerouslySetInnerHTML={{ __html: renderInline(trimmed.slice(4)) }} />,
      );
      i++;
      continue;
    }

    // YAML frontmatter block
    if (trimmed === '---') {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '---') {
        j++;
      }
      const content = lines.slice(i, j + 1).join('\n');
      elements.push(
        <pre
          key={key++}
          style={{
            background: 'rgba(0,0,0,0.04)',
            padding: 10,
            borderRadius: 6,
            fontSize: 12,
            lineHeight: 1.5,
            margin: '8px 0',
          }}
        >
          {content}
        </pre>,
      );
      i = j + 1;
      continue;
    }

    // List items
    if (/^[-*]\s/.test(trimmed) || /^[-*]\s\[([ x])\]\s/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s/.test(lines[i].trim())) {
        items.push(lines[i].trim());
        i++;
      }
      elements.push(
        <ul key={key++} style={{ margin: '6px 0', paddingLeft: 20 }}>
          {items.map((item, idx) => {
            const checkboxMatch = item.match(/^[-*]\s\[([ x])\]\s(.*)$/);
            const plain = checkboxMatch ? checkboxMatch[2] : item.slice(2);
            const kind = classifyBlock(plain);
            return (
              <li
                key={idx}
                style={{
                  margin: '4px 0',
                  ...(kind === 'source'
                    ? { background: 'rgba(59, 130, 246, 0.08)', padding: '4px 8px', borderRadius: 4, borderLeft: '3px solid #3b82f6' }
                    : kind === 'thought'
                      ? { background: 'rgba(245, 158, 11, 0.08)', padding: '4px 8px', borderRadius: 4, borderLeft: '3px solid #f59e0b' }
                      : {}),
                }}
              >
                {checkboxMatch && (
                  <input
                    type="checkbox"
                    checked={checkboxMatch[1] === 'x'}
                    readOnly
                    style={{ marginRight: 6, verticalAlign: 'middle' }}
                  />
                )}
                <span dangerouslySetInnerHTML={{ __html: renderInline(plain) }} />
              </li>
            );
          })}
        </ul>,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      elements.push(
        <div
          key={key++}
          style={{
            margin: '6px 0',
            padding: '8px 12px',
            borderRadius: 6,
            borderLeft: '4px solid var(--border, #e5e4e7)',
            background: 'rgba(0,0,0,0.03)',
          }}
        >
          {quoteLines.map((line, idx) => {
            const kind = classifyBlock(line);
            return (
              <div
                key={idx}
                style={{
                  margin: '4px 0',
                  padding: '2px 6px',
                  borderRadius: 4,
                  ...(kind === 'source'
                    ? { background: 'rgba(59, 130, 246, 0.12)', borderLeft: '3px solid #3b82f6' }
                    : kind === 'thought'
                      ? { background: 'rgba(245, 158, 11, 0.12)', borderLeft: '3px solid #f59e0b' }
                      : {}),
                }}
                dangerouslySetInnerHTML={{ __html: renderInline(line) }}
              />
            );
          })}
        </div>,
      );
      continue;
    }

    // Paragraph (collect consecutive non-empty lines)
    const paraLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== '') {
      paraLines.push(lines[i]);
      i++;
    }
    const content = paraLines.join(' ').trim();
    const kind = classifyBlock(content);
    const style: React.CSSProperties = {
      margin: '6px 0',
      lineHeight: 1.6,
      padding: kind ? '6px 10px' : 0,
      borderRadius: 6,
      ...(kind === 'source'
        ? { background: 'rgba(59, 130, 246, 0.08)', borderLeft: '3px solid #3b82f6' }
        : kind === 'thought'
          ? { background: 'rgba(245, 158, 11, 0.08)', borderLeft: '3px solid #f59e0b' }
          : {}),
    };
    elements.push(
      <p key={key++} style={style} dangerouslySetInnerHTML={{ __html: renderInline(content) }} />,
    );
  }

  return <div>{elements}</div>;
}
