export const TRANSCRIPT_LANGUAGES = [
  { code: 'auto', label: '自动' },
  { code: 'zh', label: '中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
];

export interface TranscriptSegment {
  startSeconds: number;
  text: string;
}

export async function fetchYouTubeTranscript(videoId: string, lang = 'zh'): Promise<TranscriptSegment[]> {
  const languages = lang === 'auto' ? ['zh', 'en', 'ja', 'ko'] : [lang];
  let lastError: Error | null = null;

  for (const tryLang of languages) {
    const url = `https://youtube-transcript.ai/transcript/${encodeURIComponent(videoId)}.txt?lang=${encodeURIComponent(tryLang)}`;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        lastError = new Error(`字幕获取失败 (${res.status})`);
        continue;
      }
      const markdown = await res.text();
      const segments = parseTranscriptMarkdown(markdown);
      if (segments.length > 0) return segments;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('字幕获取失败');
    }
  }

  throw lastError || new Error('未找到该语言的字幕');
}

function parseTranscriptMarkdown(markdown: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  const lines = markdown.split('\n');
  const timestampPattern = /^\[(\d+):(\d{2}(?:\.\d+)?)\]\s*(.*)$/;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('Source') || trimmed.startsWith('Language')) {
      continue;
    }
    const match = trimmed.match(timestampPattern);
    if (match) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const text = match[3].trim();
      if (text) {
        segments.push({
          startSeconds: mins * 60 + secs,
          text,
        });
      }
    } else if (segments.length > 0) {
      // Append to previous segment if line has no timestamp
      segments[segments.length - 1].text += ' ' + trimmed;
    }
  }

  return segments;
}
