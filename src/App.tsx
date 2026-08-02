import { useCallback, useEffect, useRef, useState } from 'react';
import { MarkdownRenderer } from './components/MarkdownRenderer';
import { NoteList } from './components/NoteList';
import { VideoPlayer, type VideoPlayerRef } from './components/VideoPlayer';
import { detectVideoSource, fetchCommonVideoMetadata, type CommonVideoMetadata } from './lib/video';
import {
  loadNotesForVideo,
  saveNotesForVideo,
  loadDeepSeekKey,
  saveDeepSeekKey,
  loadTranscriptLang,
  saveTranscriptLang,
  loadNoteSort,
  saveNoteSort,
  loadBilibiliCorsProxy,
  saveBilibiliCorsProxy,
  type NoteSortMode,
} from './lib/storage';
import { fetchYouTubeTranscript, TRANSCRIPT_LANGUAGES, type TranscriptSegment } from './lib/transcript';
import {
  fetchBilibiliSubtitles,
  fetchBilibiliSubtitleJson,
  parseBilibiliSubtitleJson,
  resolveBilibiliUrl,
  type BilibiliSubtitle,
} from './lib/bilibili';
import {
  createBilibiliExtensionClient,
  type BilibiliExtensionClient,
} from './lib/bilibiliExtension';
import { summarizeWithDeepSeek } from './lib/deepseek';
import { formatSeconds } from './lib/time';
import type { Note } from './types';

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const MOBILE_BREAKPOINT = 768;

export default function App() {
  const [urlInput, setUrlInput] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoMeta, setVideoMeta] = useState<CommonVideoMetadata | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [deepSeekKey, setDeepSeekKey] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [transcript, setTranscript] = useState<TranscriptSegment[]>([]);
  const [isLoadingTranscript, setIsLoadingTranscript] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [transcriptLang, setTranscriptLang] = useState('auto');

  const [summaryMarkdown, setSummaryMarkdown] = useState('');
  const [showSummary, setShowSummary] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);

  const [sortMode, setSortMode] = useState<NoteSortMode>('recordTime');
  const [bilibiliCorsProxy, setBilibiliCorsProxy] = useState('');
  const [recentlyDeleted, setRecentlyDeleted] = useState<Note | null>(null);
  const undoTimeoutRef = useRef<number | null>(null);

  const [isMobile, setIsMobile] = useState(false);
  const [activeMobileTab, setActiveMobileTab] = useState<'video' | 'notes'>('video');

  const [bilibiliSubtitleJson, setBilibiliSubtitleJson] = useState('');
  const [showBilibiliSubtitleInput, setShowBilibiliSubtitleInput] = useState(false);
  const [bilibiliSubtitleList, setBilibiliSubtitleList] = useState<BilibiliSubtitle[]>([]);
  const [selectedBilibiliSubtitleUrl, setSelectedBilibiliSubtitleUrl] = useState('');
  const [bilibiliStreamUrl, setBilibiliStreamUrl] = useState('');
  const [bilibiliStreamAudioUrl, setBilibiliStreamAudioUrl] = useState('');
  const [bilibiliStreamQuality, setBilibiliStreamQuality] = useState(0);
  const [manualMeta, setManualMeta] = useState({ title: '', authorName: '' });
  const [showManualMeta, setShowManualMeta] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const playerRef = useRef<VideoPlayerRef | null>(null);
  const biliClientRef = useRef<BilibiliExtensionClient | null>(null);

  useEffect(() => {
    setDeepSeekKey(loadDeepSeekKey());
    setTranscriptLang(loadTranscriptLang());
    setSortMode(loadNoteSort());
    setBilibiliCorsProxy(loadBilibiliCorsProxy());

    const checkMobile = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const handleDeepSeekKeyChange = useCallback((key: string) => {
    setDeepSeekKey(key);
    saveDeepSeekKey(key);
  }, []);

  const handleTranscriptLangChange = useCallback((lang: string) => {
    setTranscriptLang(lang);
    saveTranscriptLang(lang);
  }, []);

  const handleSortModeChange = useCallback((mode: NoteSortMode) => {
    setSortMode(mode);
    saveNoteSort(mode);
  }, []);

  const handleBilibiliCorsProxyChange = useCallback((proxy: string) => {
    setBilibiliCorsProxy(proxy);
    saveBilibiliCorsProxy(proxy);
  }, []);

  const handleSetVideo = useCallback(async (inputUrl?: string) => {
    let trimmed = (inputUrl ?? urlInput).trim();
    if (!trimmed) return;

    // Expand b23.tv short links when possible.
    if (trimmed.includes('b23.tv')) {
      try {
        const resolved = await resolveBilibiliUrl(trimmed);
        if (resolved) trimmed = resolved;
      } catch (err) {
        const message = err instanceof Error ? err.message : '短链接解析失败';
        setError(message);
        return;
      }
    }

    const detected = detectVideoSource(trimmed);
    if (!detected) {
      setError('无法识别该视频链接，目前支持 YouTube 和 Bilibili');
      return;
    }
    setError(null);
    setShowManualMeta(false);
    setManualMeta({ title: '', authorName: '' });
    setVideoUrl(trimmed);
    setTranscript([]);
    setSummaryMarkdown('');
    setShowSummary(false);
    setShowBilibiliSubtitleInput(false);
    setBilibiliSubtitleList([]);
    setSelectedBilibiliSubtitleUrl('');
    setVideoMeta(null);

    // For Bilibili, try the Chrome extension bridge first; it can use the user's cookies.
    if (detected.source === 'bilibili') {
      const client = createBilibiliExtensionClient();
      biliClientRef.current = client;
      if (client.isAvailable()) {
        try {
          const [info, list] = await Promise.all([
            client.requestVideoInfo(detected.videoId),
            client.requestSubtitleList(detected.videoId, detected.page),
          ]);
          if (info.code === 0 && info.data) {
            setVideoMeta({
              source: 'bilibili',
              videoId: info.data.bvid,
              title: info.data.title,
              authorName: info.data.owner?.name || '',
              duration: info.data.duration,
              coverUrl: info.data.pic,
              page: detected.page,
              aid: info.data.aid,
              cid: info.data.cid,
            });
          }
          setBilibiliSubtitleList(list);
          if (list.length > 0) {
            setSelectedBilibiliSubtitleUrl(list[0].url);
          }
          // If the extension succeeded, we are done.
          if (info.code === 0) return;
        } catch (extErr) {
          const message = extErr instanceof Error ? extErr.message : '扩展获取失败';
          console.warn('[App] extension fetch failed, falling back', message);
        }
      }
    }

    try {
      const meta = await fetchCommonVideoMetadata(detected.source, detected.videoId, detected.page);
      setVideoMeta(meta);
    } catch (err) {
      const message = err instanceof Error ? err.message : '无法获取视频标题';
      setError(`${message}。可手动填写下方标题和作者继续记录。`);
      setShowManualMeta(true);
    }

    // Also try to load Bilibili subtitle list via fallback (dev proxy / public CORS proxy).
    if (detected.source === 'bilibili') {
      fetchBilibiliSubtitles(detected.videoId)
        .then((list) => {
          setBilibiliSubtitleList((current) => current.length > 0 ? current : list);
          if (list.length > 0) {
            setSelectedBilibiliSubtitleUrl((current) => current || list[0].url);
          }
        })
        .catch(() => {/* ignore */});
    }
  }, [urlInput]);

  const handleLoadTranscript = useCallback(async () => {
    if (!videoMeta) return;
    setIsLoadingTranscript(true);
    setError(null);
    try {
      let segments: TranscriptSegment[] = [];
      if (videoMeta.source === 'bilibili') {
        // Prefer the Chrome extension bridge if available and a subtitle is selected.
        const extension = biliClientRef.current;
        if (extension?.isAvailable() && selectedBilibiliSubtitleUrl) {
          segments = await extension.requestSubtitle(selectedBilibiliSubtitleUrl);
        } else {
          const subs = await fetchBilibiliSubtitles(videoMeta.videoId);
          if (subs.length === 0) {
            setShowBilibiliSubtitleInput(true);
            throw new Error('该 Bilibili 视频没有开放字幕，或浏览器被 CORS 拦截。可手动粘贴字幕 JSON。');
          }
          segments = await fetchBilibiliSubtitleJson(subs[0].url);
        }
      } else {
        segments = await fetchYouTubeTranscript(videoMeta.videoId, transcriptLang);
      }
      setTranscript(segments);
      setShowTranscript(true);
      setShowBilibiliSubtitleInput(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : '字幕加载失败';
      setError(message);
      if (videoMeta.source === 'bilibili') {
        setShowBilibiliSubtitleInput(true);
      }
    } finally {
      setIsLoadingTranscript(false);
    }
  }, [videoMeta, transcriptLang, selectedBilibiliSubtitleUrl]);

  const handleLoadBilibiliSubtitleJson = useCallback(() => {
    try {
      const segments = parseBilibiliSubtitleJson(bilibiliSubtitleJson);
      setTranscript(segments);
      setShowTranscript(true);
      setShowBilibiliSubtitleInput(false);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : '字幕 JSON 解析失败';
      setError(message);
    }
  }, [bilibiliSubtitleJson]);

  const handleAddDraftNote = useCallback(() => {
    const text = noteDraft.trim();
    if (!text) return;
    const tSeconds = playerRef.current?.getCurrentTime() ?? 0;
    const note: Note = {
      id: generateId(),
      text,
      tSeconds,
      createdAt: Date.now(),
    };
    setNotes((prev) => [note, ...prev]);
    setNoteDraft('');
  }, [noteDraft]);

  const handleSeek = useCallback((seconds: number) => {
    playerRef.current?.seekTo(seconds);
  }, []);

  const handleDeleteNote = useCallback((id: string) => {
    setConfirmDeleteId(id);
  }, []);

  const confirmDelete = useCallback(() => {
    if (!confirmDeleteId) return;
    const id = confirmDeleteId;
    setConfirmDeleteId(null);
    setNotes((prev) => {
      const note = prev.find((n) => n.id === id);
      if (note) {
        setRecentlyDeleted(note);
        if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
        undoTimeoutRef.current = window.setTimeout(() => {
          setRecentlyDeleted(null);
          undoTimeoutRef.current = null;
        }, 5000);
      }
      return prev.filter((n) => n.id !== id);
    });
  }, [confirmDeleteId]);

  const cancelDelete = useCallback(() => {
    setConfirmDeleteId(null);
  }, []);

  const handleUndoDelete = useCallback(() => {
    if (recentlyDeleted) {
      if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
      setNotes((prev) => [recentlyDeleted, ...prev]);
      setRecentlyDeleted(null);
    }
  }, [recentlyDeleted]);

  const handleApplyManualMeta = useCallback(() => {
    if (!manualMeta.title.trim()) return;
    const detected = videoUrl ? detectVideoSource(videoUrl) : null;
    if (!detected) return;
    setVideoMeta({
      source: detected.source,
      videoId: detected.videoId,
      title: manualMeta.title.trim(),
      authorName: manualMeta.authorName.trim(),
      duration: 0,
      coverUrl: '',
      page: detected.page,
    });
    setShowManualMeta(false);
    setError(null);
  }, [manualMeta, videoUrl]);

  const handleClearNotes = useCallback(() => {
    if (confirm('确定清空当前视频的所有笔记吗？')) {
      setNotes([]);
    }
  }, []);

  const handleUpdateNote = useCallback((id: string, text: string, tSeconds: number) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, text, tSeconds } : n)));
  }, []);

  const sortedNotes = notes.slice().sort((a, b) => {
    if (sortMode === 'videoTime') {
      return a.tSeconds - b.tSeconds;
    }
    return b.createdAt - a.createdAt;
  });

  const handleSummarize = useCallback(async () => {
    if (!deepSeekKey.trim()) {
      setError('请先输入 DeepSeek API key');
      return;
    }
    if (!videoMeta) return;

    setIsSummarizing(true);
    setError(null);
    try {
      const transcriptText = transcript
        .map((s) => `[${formatSeconds(s.startSeconds)}] ${s.text}`)
        .join('\n');
      const notesText = sortedNotes
        .slice()
        .sort((a, b) => a.tSeconds - b.tSeconds)
        .map((n) => `[${formatSeconds(n.tSeconds)}] ${n.text}`)
        .join('\n');

      const markdown = await summarizeWithDeepSeek(deepSeekKey, {
        videoId: videoMeta.videoId,
        englishTitle: videoMeta.title,
        transcript: transcriptText || '（未获取到字幕原文）',
        notes: notesText || '（没有记录笔记）',
      });
      setSummaryMarkdown(markdown);
      setShowSummary(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : '总结失败';
      setError(message);
    } finally {
      setIsSummarizing(false);
    }
  }, [deepSeekKey, videoMeta, transcript, sortedNotes]);

  const handleCopySummary = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(summaryMarkdown);
      alert('已复制到剪贴板');
    } catch {
      setError('复制失败，请手动复制');
    }
  }, [summaryMarkdown]);

  const handleDownloadSummary = useCallback(() => {
    if (!videoMeta || !summaryMarkdown) return;
    const blob = new Blob([summaryMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${videoMeta.videoId}-notes.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [videoMeta, summaryMarkdown]);

  const detected = videoUrl ? detectVideoSource(videoUrl) : null;

  const videoKey = detected ? `${detected.source}:${detected.videoId}:p${detected.page}` : '';

  useEffect(() => {
    if (videoKey) {
      setNotes(loadNotesForVideo(videoKey));
    } else {
      setNotes([]);
    }
  }, [videoKey]);

  useEffect(() => {
    if (!videoKey) return;
    saveNotesForVideo(videoKey, notes);
  }, [notes, videoKey]);

  useEffect(() => {
    if (videoMeta?.source !== 'bilibili' || !videoMeta.cid) {
      setBilibiliStreamUrl('');
      setBilibiliStreamAudioUrl('');
      setBilibiliStreamQuality(0);
      return;
    }
    const client = biliClientRef.current || createBilibiliExtensionClient();
    if (!client.isAvailable()) {
      setBilibiliStreamUrl('');
      setBilibiliStreamAudioUrl('');
      setBilibiliStreamQuality(0);
      return;
    }
    let cancelled = false;
    client
      .requestBilibiliStream(videoMeta.videoId, videoMeta.cid, 120)
      .then((stream) => {
        if (cancelled) return;
        setBilibiliStreamUrl(stream.url);
        setBilibiliStreamAudioUrl(stream.audioUrl || '');
        setBilibiliStreamQuality(stream.quality);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[App] Bilibili stream fetch failed, fallback to iframe', err);
        setBilibiliStreamUrl('');
        setBilibiliStreamAudioUrl('');
        setBilibiliStreamQuality(0);
      });
    return () => {
      cancelled = true;
    };
  }, [videoMeta]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const startUrl = params.get('url');
    if (startUrl) {
      setUrlInput(startUrl);
      handleSetVideo(startUrl);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [handleSetVideo]);

  const renderSettings = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        style={{
          padding: 12,
          borderRadius: 8,
          border: '1px solid var(--border, #e5e4e7)',
          background: '#fff',
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>DeepSeek API Key</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="password"
            value={deepSeekKey}
            onChange={(e) => handleDeepSeekKeyChange(e.target.value)}
            placeholder="sk-..."
            style={{
              flex: 1,
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              fontSize: 14,
            }}
          />
          {deepSeekKey && (
            <button
              type="button"
              onClick={() => handleDeepSeekKeyChange('')}
              style={{
                padding: '8px 12px',
                borderRadius: 6,
                border: '1px solid var(--border, #e5e4e7)',
                background: '#fff',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              清除
            </button>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text, #6b6375)', marginTop: 6 }}>
          Key 会保存在浏览器本地，不会上传到任何服务器。
        </div>
      </div>

      {!import.meta.env.DEV && (
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            border: '1px solid var(--border, #e5e4e7)',
            background: '#fff',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Bilibili CORS 代理（生产环境）</div>
          <input
            type="url"
            value={bilibiliCorsProxy}
            onChange={(e) => handleBilibiliCorsProxyChange(e.target.value)}
            placeholder="https://api.allorigins.win/raw?url="
            style={{
              width: '100%',
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              fontSize: 14,
              boxSizing: 'border-box',
            }}
          />
          <div style={{ fontSize: 12, color: 'var(--text, #6b6375)', marginTop: 6 }}>
            开发环境已内置代理；生产环境或浏览器被 CORS 拦截时，可填写公共代理地址（以 URL 结尾）。
          </div>
        </div>
      )}
    </div>
  );

  const renderControls = () => (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {videoMeta?.source === 'bilibili' && bilibiliSubtitleList.length > 0 ? (
          <select
            value={selectedBilibiliSubtitleUrl}
            onChange={(e) => setSelectedBilibiliSubtitleUrl(e.target.value)}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              fontSize: 14,
              background: '#fff',
            }}
          >
            {bilibiliSubtitleList.map((s) => (
              <option key={s.url} value={s.url}>
                字幕：{s.lanDoc}
              </option>
            ))}
          </select>
        ) : (
          <select
            value={transcriptLang}
            onChange={(e) => handleTranscriptLangChange(e.target.value)}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              fontSize: 14,
              background: '#fff',
            }}
          >
            {TRANSCRIPT_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                字幕：{l.label}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={handleLoadTranscript}
          disabled={isLoadingTranscript}
          style={{ ...smallButtonStyle, flex: 1, minWidth: 100 }}
        >
          {isLoadingTranscript ? '加载字幕中…' : '加载字幕'}
        </button>
        {transcript.length > 0 && (
          <button
            type="button"
            onClick={() => setShowTranscript((s) => !s)}
            style={{
              padding: '8px 12px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              background: '#fff',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            {showTranscript ? '隐藏' : '显示'}
          </button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select
          value={sortMode}
          onChange={(e) => handleSortModeChange(e.target.value as NoteSortMode)}
          style={{
            padding: '8px 10px',
            borderRadius: 6,
            border: '1px solid var(--border, #e5e4e7)',
            fontSize: 14,
            background: '#fff',
          }}
        >
          <option value="recordTime">按记录时间</option>
          <option value="videoTime">按视频时间</option>
        </select>
        <button
          type="button"
          onClick={handleSummarize}
          disabled={isSummarizing || !deepSeekKey.trim()}
          style={{ ...smallButtonStyle, flex: 1, minWidth: 120, opacity: deepSeekKey.trim() ? 1 : 0.5 }}
        >
          {isSummarizing ? '总结中…' : '生成 Obsidian 笔记'}
        </button>
        {notes.length > 0 && (
          <button
            type="button"
            onClick={handleClearNotes}
            style={{
              padding: '8px 12px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              background: '#fff',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            清空笔记
          </button>
        )}
      </div>
    </>
  );

  const renderTranscriptPanel = () => (
    <>
      {showTranscript && transcript.length > 0 && (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: 12,
            borderRadius: 8,
            border: '1px solid var(--border, #e5e4e7)',
            background: '#fff',
            fontSize: 14,
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>字幕原文</div>
          {transcript.map((segment, idx) => (
            <div
              key={idx}
              onClick={() => handleSeek(segment.startSeconds)}
              style={{
                marginBottom: 6,
                cursor: 'pointer',
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--code-bg, #f4f3ec)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >
              <span
                style={{
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  fontSize: 12,
                  color: 'var(--accent, #aa3bff)',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {formatSeconds(segment.startSeconds)}
              </span>
              <span>{segment.text}</span>
            </div>
          ))}
        </div>
      )}

      {showBilibiliSubtitleInput && (
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            border: '1px solid var(--border, #e5e4e7)',
            background: '#fff',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>手动粘贴 Bilibili 字幕 JSON</div>
          <div style={{ fontSize: 12, color: 'var(--text, #6b6375)', marginBottom: 8 }}>
            Bilibili 字幕在浏览器端常被 CORS 拦截。可先用浏览器插件导出字幕 JSON，粘贴到此处。
          </div>
          <textarea
            value={bilibiliSubtitleJson}
            onChange={(e) => setBilibiliSubtitleJson(e.target.value)}
            placeholder={`{ "body": [{"from": 0, "to": 5, "content": "..."}, ...] }`}
            rows={4}
            style={{
              width: '100%',
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              fontSize: 13,
              boxSizing: 'border-box',
              marginBottom: 8,
            }}
          />
          <button type="button" onClick={handleLoadBilibiliSubtitleJson} style={smallButtonStyle}>
            解析字幕
          </button>
        </div>
      )}
    </>
  );

  const renderNotesInput = () => (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
      <textarea
        value={noteDraft}
        onChange={(e) => setNoteDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleAddDraftNote();
          }
        }}
        placeholder={`从 Typeless 复制转写结果，回车记录当前时间戳…\nShift+Enter 换行`}
        rows={2}
        style={{
          flex: 1,
          padding: '10px 12px',
          borderRadius: 8,
          border: '1px solid var(--border, #e5e4e7)',
          fontSize: 14,
          resize: 'vertical',
          minHeight: 48,
        }}
      />
      <button
        type="button"
        onClick={handleAddDraftNote}
        disabled={!noteDraft.trim()}
        style={{
          padding: '10px 16px',
          borderRadius: 8,
          border: 'none',
          background: 'var(--accent, #aa3bff)',
          color: '#fff',
          fontSize: 14,
          cursor: 'pointer',
          opacity: noteDraft.trim() ? 1 : 0.5,
        }}
      >
        记录
      </button>
    </div>
  );

  if (!videoUrl || !detected) {
    return (
      <div style={containerStyle}>
        <div style={{ maxWidth: 560, width: '100%', textAlign: 'center' }}>
          <h1 style={{ marginBottom: 8 }}>YouTube / Bilibili × Typeless × Obsidian</h1>
          <p style={{ marginBottom: 24, opacity: 0.8 }}>
            粘贴 YouTube 或 Bilibili 链接，加载字幕后边看边记。
            <br />
            笔记会自动带时间戳，最后用 DeepSeek 生成 Obsidian 结构化笔记。
          </p>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSetVideo();
              }}
              placeholder="https://www.youtube.com/watch?v=... 或 https://www.bilibili.com/video/BV..."
              style={{
                flex: 1,
                padding: '12px 14px',
                borderRadius: 8,
                border: '1px solid var(--border, #e5e4e7)',
                fontSize: 15,
              }}
            />
            <button
              type="button"
              onClick={() => handleSetVideo()}
              style={{
                padding: '12px 20px',
                borderRadius: 8,
                border: 'none',
                background: 'var(--accent, #aa3bff)',
                color: '#fff',
                fontSize: 15,
                cursor: 'pointer',
              }}
            >
              开始
            </button>
          </div>
          <div style={{ textAlign: 'left' }}>{renderSettings()}</div>
          {error && <ErrorBanner message={error} onClose={() => setError(null)} />}
        </div>
      </div>
    );
  }

  const leftColumn = (
    <div style={{ flex: 1, minWidth: 0, height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ width: '100%', height: '100%', maxHeight: '55%', overflow: 'hidden', flexShrink: 0 }}>
        <VideoPlayer
          ref={playerRef}
          source={detected.source}
          videoId={detected.videoId}
          page={detected.page}
          aid={videoMeta?.aid}
          cid={videoMeta?.cid}
          streamUrl={bilibiliStreamUrl}
          streamAudioUrl={bilibiliStreamAudioUrl}
          streamQuality={bilibiliStreamQuality}
          onError={setError}
        />
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSetVideo();
          }}
          placeholder="换一条 YouTube / Bilibili 链接…"
          style={{
            flex: 1,
            padding: '10px 12px',
            borderRadius: 6,
            border: '1px solid var(--border, #e5e4e7)',
            fontSize: 14,
          }}
        />
        <button type="button" onClick={() => handleSetVideo()} style={smallButtonStyle}>
          切换
        </button>
      </div>
      {videoMeta && (
        <div style={{ fontSize: 14, lineHeight: 1.5 }}>
          <strong>{videoMeta.title}</strong>
          <div style={{ fontSize: 12, color: 'var(--text, #6b6375)' }}>
            {videoMeta.authorName} · {videoMeta.source === 'bilibili' ? 'Bilibili' : 'YouTube'} · {videoMeta.videoId}
          </div>
        </div>
      )}
      {renderTranscriptPanel()}
    </div>
  );

  const rightColumn = (
    <div
      style={{
        width: isMobile ? '100%' : 380,
        minWidth: isMobile ? undefined : 320,
        height: '100%',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        borderLeft: isMobile ? undefined : '1px solid var(--border, #e5e4e7)',
        paddingLeft: isMobile ? undefined : 16,
      }}
    >
      {renderSettings()}
      {renderControls()}
      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}
      {showManualMeta && (
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            border: '1px solid var(--border, #e5e4e7)',
            background: '#fff',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600 }}>手动填写视频信息</div>
          <input
            type="text"
            value={manualMeta.title}
            onChange={(e) => setManualMeta((m) => ({ ...m, title: e.target.value }))}
            placeholder="视频标题"
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              fontSize: 14,
            }}
          />
          <input
            type="text"
            value={manualMeta.authorName}
            onChange={(e) => setManualMeta((m) => ({ ...m, authorName: e.target.value }))}
            placeholder="UP 主 / 作者（可选）"
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #e5e4e7)',
              fontSize: 14,
            }}
          />
          <button
            type="button"
            onClick={handleApplyManualMeta}
            disabled={!manualMeta.title.trim()}
            style={{
              padding: '8px 12px',
              borderRadius: 6,
              border: 'none',
              background: 'var(--accent, #aa3bff)',
              color: '#fff',
              fontSize: 14,
              cursor: 'pointer',
              opacity: manualMeta.title.trim() ? 1 : 0.5,
            }}
          >
            确认并继续
          </button>
        </div>
      )}
      {recentlyDeleted && (
        <UndoBanner
          message={`已删除「${recentlyDeleted.text.slice(0, 20)}${recentlyDeleted.text.length > 20 ? '…' : ''}」`}
          onUndo={handleUndoDelete}
        />
      )}
      <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
        <NoteList notes={sortedNotes} onSeek={handleSeek} onUpdate={handleUpdateNote} onDelete={handleDeleteNote} />
      </div>
      {renderNotesInput()}
    </div>
  );

  return (
    <div style={containerStyle}>
      {isMobile ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid var(--border, #e5e4e7)', paddingBottom: 8 }}>
            <button
              type="button"
              onClick={() => setActiveMobileTab('video')}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: 6,
                border: 'none',
                background: activeMobileTab === 'video' ? 'var(--accent, #aa3bff)' : '#fff',
                color: activeMobileTab === 'video' ? '#fff' : 'var(--text, #6b6375)',
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              视频
            </button>
            <button
              type="button"
              onClick={() => setActiveMobileTab('notes')}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: 6,
                border: 'none',
                background: activeMobileTab === 'notes' ? 'var(--accent, #aa3bff)' : '#fff',
                color: activeMobileTab === 'notes' ? '#fff' : 'var(--text, #6b6375)',
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              笔记
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            {activeMobileTab === 'video' ? leftColumn : rightColumn}
          </div>
        </div>
      ) : (
        <div style={layoutStyle}>
          {leftColumn}
          {rightColumn}
        </div>
      )}

      {showSummary && summaryMarkdown && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.5)',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
          onClick={() => setShowSummary(false)}
        >
          <div
            style={{
              background: '#fff',
              borderRadius: 12,
              width: '100%',
              maxWidth: 900,
              maxHeight: '80vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '14px 18px',
                borderBottom: '1px solid var(--border, #e5e4e7)',
              }}
            >
              <h2 style={{ margin: 0, fontSize: 18 }}>Obsidian 笔记预览</h2>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="button" onClick={handleCopySummary} style={smallButtonStyle}>
                  复制
                </button>
                <button type="button" onClick={handleDownloadSummary} style={smallButtonStyle}>
                  下载 .md
                </button>
                <button
                  type="button"
                  onClick={() => setShowSummary(false)}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border, #e5e4e7)',
                    background: '#fff',
                    fontSize: 14,
                    cursor: 'pointer',
                    marginLeft: 8,
                  }}
                >
                  关闭
                </button>
              </div>
            </div>
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: 18,
                fontSize: 14,
                lineHeight: 1.6,
                background: 'var(--code-bg, #f4f3ec)',
              }}
            >
              <MarkdownRenderer markdown={summaryMarkdown} />
            </div>
          </div>
        </div>
      )}

      {confirmDeleteId && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.5)',
            zIndex: 101,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
          onClick={cancelDelete}
        >
          <div
            style={{
              background: '#fff',
              borderRadius: 12,
              width: '100%',
              maxWidth: 420,
              padding: 24,
              boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 12px', fontSize: 18 }}>删除笔记</h3>
            <p style={{ margin: '0 0 24px', fontSize: 14, color: 'var(--text, #6b6375)' }}>
              确定要删除这条笔记吗？删除后可在 5 秒内撤销。
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <button
                type="button"
                onClick={cancelDelete}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  border: '1px solid var(--border, #e5e4e7)',
                  background: '#fff',
                  fontSize: 14,
                  cursor: 'pointer',
                }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  border: 'none',
                  background: '#c62828',
                  color: '#fff',
                  fontSize: 14,
                  cursor: 'pointer',
                }}
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ErrorBanner({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 8,
        background: '#fff0f0',
        border: '1px solid #ffcdd2',
        color: '#c62828',
        fontSize: 13,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
      }}
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭"
        style={{
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          fontSize: 16,
          color: '#c62828',
        }}
      >
        ×
      </button>
    </div>
  );
}

function UndoBanner({ message, onUndo }: { message: string; onUndo: () => void }) {
  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 8,
        background: '#fff8e1',
        border: '1px solid #ffe082',
        color: '#7a5c00',
        fontSize: 13,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
      }}
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onUndo}
        style={{
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          fontSize: 13,
          color: '#7a5c00',
          fontWeight: 600,
          textDecoration: 'underline',
        }}
      >
        撤销
      </button>
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: 1200,
  margin: '0 auto',
  padding: 16,
  height: '100svh',
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const layoutStyle: React.CSSProperties = {
  display: 'flex',
  gap: 16,
  alignItems: 'stretch',
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
};

const smallButtonStyle: React.CSSProperties = {
  padding: '10px 16px',
  borderRadius: 6,
  border: 'none',
  background: 'var(--accent, #aa3bff)',
  color: '#fff',
  fontSize: 14,
  cursor: 'pointer',
};
