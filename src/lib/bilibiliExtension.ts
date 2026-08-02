import type { BilibiliSubtitle, TranscriptSegment } from './bilibili';

// Stable extension ID derived from the public key in manifest.json.
// When the app is packaged inside the extension itself, internal messaging is used
// and this ID is only a fallback for external pages (e.g. localhost dev).
const EXTENSION_ID = '1930a3fc33651122f6d98fef4b597b8a';

export interface BilibiliVideoInfoPayload {
  code: number;
  message?: string;
  data?: {
    bvid: string;
    aid: number;
    cid: number;
    title: string;
    owner?: { name: string };
    duration: number;
    pic: string;
    subtitle?: { list?: Array<{ lan: string; lan_doc: string; subtitle_url: string }> };
  };
}

export interface BilibiliStreamPayload {
  url: string;
  quality: number;
  format: string;
  acceptQuality: number[];
  audioUrl?: string;
}

export interface BilibiliExtensionClient {
  isAvailable: () => boolean;
  requestVideoInfo: (bvid: string) => Promise<BilibiliVideoInfoPayload>;
  requestSubtitleList: (bvid: string, page?: number) => Promise<BilibiliSubtitle[]>;
  requestSubtitle: (url: string) => Promise<TranscriptSegment[]>;
  requestBilibiliStream: (bvid: string, cid: number, qn?: number) => Promise<BilibiliStreamPayload>;
}

function sendMessage<T>(request: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      reject(new Error('Chrome extension API not available'));
      return;
    }

    function handleResponse(response: unknown) {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      const res = response as { error?: string; data?: unknown } | undefined;
      if (res?.error) {
        reject(new Error(res.error));
        return;
      }
      resolve(res?.data as T);
    }

    // If the page is running inside the extension itself (e.g. the packaged plugin),
    // use internal messaging (no extension ID needed).
    if (chrome.runtime.id) {
      chrome.runtime.sendMessage(request, handleResponse);
      return;
    }

    // Otherwise we're on an external page (localhost dev) and must target the extension ID.
    chrome.runtime.sendMessage(EXTENSION_ID, request, handleResponse);
  });
}

export function createBilibiliExtensionClient(): BilibiliExtensionClient {
  return {
    isAvailable: () => typeof chrome !== 'undefined' && !!chrome.runtime?.sendMessage,
    requestVideoInfo: (bvid: string) => sendMessage<BilibiliVideoInfoPayload>({ action: 'FETCH_VIDEO_INFO', bvid }),
    requestSubtitleList: (bvid: string, page?: number) =>
      sendMessage<Array<{ lan: string; lan_doc: string; subtitle_url: string }>>({ action: 'FETCH_SUBTITLE_LIST', bvid, page }).then(
        (rawList) =>
          rawList
            .filter((s) => s.subtitle_url)
            .map((s) => ({
              lan: s.lan,
              lanDoc: s.lan_doc,
              url: s.subtitle_url.startsWith('//') ? `https:${s.subtitle_url}` : s.subtitle_url,
            })),
      ),
    requestSubtitle: (url: string) =>
      sendMessage<{ body?: Array<{ from: number; to: number; content: string }> }>({ action: 'FETCH_SUBTITLE', url }).then(
        (data) => {
          if (!Array.isArray(data.body)) {
            throw new Error('字幕格式异常');
          }
          return data.body.map((item) => ({ startSeconds: item.from, text: item.content.trim() }));
        },
      ),
    requestBilibiliStream: (bvid: string, cid: number, qn = 80) =>
      sendMessage<BilibiliStreamPayload>({ action: 'FETCH_BILIBILI_STREAM', bvid, cid, qn }),
  };
}
