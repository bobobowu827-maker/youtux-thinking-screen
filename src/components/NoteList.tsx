import { useState } from 'react';
import { formatSeconds, parseTimeString } from '../lib/time';
import type { Note } from '../types';

interface NoteListProps {
  notes: Note[];
  onSeek: (tSeconds: number) => void;
  onUpdate?: (id: string, text: string, tSeconds: number) => void;
  onDelete?: (id: string) => void;
  activeId?: string;
}

function getFirstLine(text: string): string {
  const trimmed = text.trim();
  const idx = trimmed.search(/\r?\n/);
  return idx === -1 ? trimmed : trimmed.slice(0, idx);
}

function hasMoreLines(text: string): boolean {
  return text.trim().search(/\r?\n/) !== -1;
}

export function NoteList({ notes, onSeek, onUpdate, onDelete }: NoteListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editTime, setEditTime] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  if (notes.length === 0) {
    return (
      <div
        style={{
          padding: 32,
          textAlign: 'center',
          color: 'var(--text, #6b6375)',
          fontSize: 14,
          lineHeight: 1.6,
        }}
      >
        你的自言自语会出现在这里，带时间码。
        <br />
        点击任意一条即可跳回视频对应位置。
      </div>
    );
  }

  const startEdit = (note: Note) => {
    setEditingId(note.id);
    setEditText(note.text);
    setEditTime(formatSeconds(note.tSeconds));
  };

  const saveEdit = (id: string) => {
    const tSeconds = parseTimeString(editTime);
    if (tSeconds === null) {
      setEditingId(null);
      return;
    }
    onUpdate?.(id, editText.trim(), tSeconds);
    setEditingId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <ul
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {notes.map((note) => {
        const isEditing = editingId === note.id;
        const isExpanded = expandedIds.has(note.id);
        const folded = !isEditing && !isExpanded && hasMoreLines(note.text);
        const displayText = folded ? getFirstLine(note.text) : note.text;

        return (
          <li key={note.id}>
            <div
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '8px 12px',
                borderRadius: 8,
                border: '1px solid var(--border, #e5e4e7)',
                background: '#fff',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                fontSize: 15,
                lineHeight: 1.4,
                transition: 'background 0.1s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--code-bg, #f4f3ec)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = '#fff';
              }}
            >
              {isEditing ? (
                <input
                  value={editTime}
                  onChange={(e) => setEditTime(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveEdit(note.id);
                    if (e.key === 'Escape') cancelEdit();
                  }}
                  onBlur={() => saveEdit(note.id)}
                  style={{
                    width: 72,
                    padding: '4px 6px',
                    borderRadius: 4,
                    border: '1px solid var(--border, #e5e4e7)',
                    fontFamily: 'ui-monospace, Consolas, monospace',
                    fontSize: 13,
                    flexShrink: 0,
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => onSeek(note.tSeconds)}
                  style={{
                    fontFamily: 'ui-monospace, Consolas, monospace',
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--accent, #aa3bff)',
                    background: 'var(--accent-bg, rgba(170, 59, 255, 0.1))',
                    padding: '2px 6px',
                    borderRadius: 4,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {formatSeconds(note.tSeconds)}
                </button>
              )}

              {isEditing ? (
                <textarea
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      saveEdit(note.id);
                    }
                    if (e.key === 'Escape') cancelEdit();
                  }}
                  onBlur={() => saveEdit(note.id)}
                  rows={2}
                  autoFocus
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 4,
                    border: '1px solid var(--border, #e5e4e7)',
                    fontSize: 15,
                    lineHeight: 1.4,
                    resize: 'vertical',
                    minHeight: 48,
                  }}
                />
              ) : (
                <div
                  onClick={() => folded && toggleExpand(note.id)}
                  onDoubleClick={() => startEdit(note)}
                  style={{
                    wordBreak: 'break-word',
                    flex: 1,
                    cursor: folded ? 'pointer' : 'text',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {displayText}
                  {folded && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(note.id);
                      }}
                      style={{
                        marginLeft: 6,
                        padding: '0 4px',
                        fontSize: 12,
                        color: 'var(--accent, #aa3bff)',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      …展开
                    </button>
                  )}
                </div>
              )}

              {!isEditing && (
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  {hasMoreLines(note.text) && (
                    <button
                      type="button"
                      onClick={() => toggleExpand(note.id)}
                      aria-label={isExpanded ? '折叠' : '展开'}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: 13,
                        color: 'var(--text, #6b6375)',
                        padding: '0 4px',
                      }}
                    >
                      {isExpanded ? '收起' : '展开'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => startEdit(note)}
                    aria-label="编辑"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 13,
                      color: 'var(--text, #6b6375)',
                      padding: '0 4px',
                    }}
                  >
                    ✎
                  </button>
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => onDelete(note.id)}
                      aria-label="删除"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: 14,
                        color: 'var(--text, #6b6375)',
                        padding: '0 4px',
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
