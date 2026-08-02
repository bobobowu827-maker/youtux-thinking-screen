import type { Note } from '../types';

const NOTES_LEGACY_KEY = 'yt-typeless-notes';
const NOTES_V2_KEY = 'yt-typeless-notes-v2';
const DEEPSEEK_KEY_KEY = 'yt-typeless-deepseek-key';
const TRANSCRIPT_LANG_KEY = 'yt-typeless-transcript-lang';
const NOTE_SORT_KEY = 'yt-typeless-note-sort';
const BILIBILI_CORS_PROXY_KEY = 'yt-typeless-bilibili-cors-proxy';

interface NotesStoreV2 {
  version: 2;
  notes: Record<string, Note[]>;
}

function loadV2(): NotesStoreV2 | null {
  try {
    const raw = localStorage.getItem(NOTES_V2_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as NotesStoreV2).version === 2 &&
      typeof (parsed as NotesStoreV2).notes === 'object'
    ) {
      return parsed as NotesStoreV2;
    }
    return null;
  } catch {
    return null;
  }
}

function saveV2(store: NotesStoreV2): void {
  try {
    localStorage.setItem(NOTES_V2_KEY, JSON.stringify(store));
  } catch {
    // Storage full or private mode
  }
}

function loadLegacyNotes(): Note[] {
  try {
    const raw = localStorage.getItem(NOTES_LEGACY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n): n is Note =>
        n &&
        typeof n === 'object' &&
        typeof (n as Note).id === 'string' &&
        typeof (n as Note).text === 'string' &&
        typeof (n as Note).tSeconds === 'number' &&
        typeof (n as Note).createdAt === 'number',
    );
  } catch {
    return [];
  }
}

/**
 * Load notes for a specific video key (`source:videoId:p{page}`).
 * On first call, migrates any legacy global notes into the v2 store under
 * the same video key so existing notes are preserved.
 */
export function loadNotesForVideo(videoKey: string): Note[] {
  let store = loadV2();
  if (store) {
    return store.notes[videoKey] ?? [];
  }
  const legacy = loadLegacyNotes();
  if (legacy.length > 0) {
    store = { version: 2, notes: { [videoKey]: legacy } };
    saveV2(store);
  }
  return store?.notes[videoKey] ?? [];
}

/**
 * Save notes for a specific video key.
 */
export function saveNotesForVideo(videoKey: string, notes: Note[]): void {
  const store = loadV2() ?? { version: 2, notes: {} };
  store.notes[videoKey] = notes;
  saveV2(store);
}

export function loadDeepSeekKey(): string {
  try {
    return localStorage.getItem(DEEPSEEK_KEY_KEY) || '';
  } catch {
    return '';
  }
}

export function saveDeepSeekKey(key: string): void {
  try {
    localStorage.setItem(DEEPSEEK_KEY_KEY, key);
  } catch {
    // Ignore
  }
}

export function clearDeepSeekKey(): void {
  try {
    localStorage.removeItem(DEEPSEEK_KEY_KEY);
  } catch {
    // Ignore
  }
}

export function loadTranscriptLang(): string {
  try {
    return localStorage.getItem(TRANSCRIPT_LANG_KEY) || 'auto';
  } catch {
    return 'auto';
  }
}

export function saveTranscriptLang(lang: string): void {
  try {
    localStorage.setItem(TRANSCRIPT_LANG_KEY, lang);
  } catch {
    // Ignore
  }
}

export type NoteSortMode = 'recordTime' | 'videoTime';

export function loadNoteSort(): NoteSortMode {
  try {
    const value = localStorage.getItem(NOTE_SORT_KEY);
    return value === 'videoTime' ? 'videoTime' : 'recordTime';
  } catch {
    return 'recordTime';
  }
}

export function saveNoteSort(sort: NoteSortMode): void {
  try {
    localStorage.setItem(NOTE_SORT_KEY, sort);
  } catch {
    // Ignore
  }
}

export function loadBilibiliCorsProxy(): string {
  try {
    return localStorage.getItem(BILIBILI_CORS_PROXY_KEY) || '';
  } catch {
    return '';
  }
}

export function saveBilibiliCorsProxy(proxy: string): void {
  try {
    localStorage.setItem(BILIBILI_CORS_PROXY_KEY, proxy);
  } catch {
    // Ignore
  }
}
