export interface BilibiliVideoInfo {
  bvid: string;
  title: string;
  authorName: string;
  duration: number;
  coverUrl: string;
  page: number;
  aid: number;
  cid: number;
}

export interface BilibiliSubtitle {
  lan: string;
  lanDoc: string;
  url: string;
}

export interface TranscriptSegment {
  startSeconds: number;
  text: string;
}

const DEFAULT_PUBLIC_PROXY = 'https://api.allorigins.win/raw?url=';

export function extractBvid(url: string): { bvid: string; page: number } | null {
  try {
    const parsed = new URL(url);

    // Short link b23.tv — keep the code, but caller should expand it first if possible.
    if (parsed.hostname === 'b23.tv' || parsed.hostname.endsWith('.b23.tv')) {
      const path = parsed.pathname.slice(1);
      if (path) return { bvid: path, page: 1 };
      return null;
    }

    // Bangumi ep/ss (not supported for embed, skip)
    if (parsed.pathname.includes('/bangumi/play/')) return null;

    // /video/BVxxx or /video/avxxx
    const videoMatch = parsed.pathname.match(/\/video\/(BV[\w]+|av\d+)/i);
    if (videoMatch) {
      const id = videoMatch[1];
      const page = Number(parsed.searchParams.get('p')) || 1;
      return { bvid: normalizeBvid(id), page };
    }

    // /BVxxx (some short links)
    const rootMatch = parsed.pathname.match(/^\/(BV[\w]+)$/i);
    if (rootMatch) {
      return { bvid: normalizeBvid(rootMatch[1]), page: 1 };
    }

    return null;
  } catch {
    return null;
  }
}

function normalizeBvid(id: string): string {
  // Bilibili BV IDs are case-sensitive after the "BV" prefix.
  // Only normalize the prefix, preserving the rest exactly as in the URL.
  if (id.length >= 2 && id.slice(0, 2).toUpperCase() === 'BV') {
    return 'BV' + id.slice(2);
  }
  return id;
}

export interface BilibiliEmbedOptions {
  page?: number;
  aid?: number;
  cid?: number;
}

export function buildBilibiliEmbedUrl(bvid: string, options: BilibiliEmbedOptions = {}): string {
  const { page = 1, aid, cid } = options;
  const params = new URLSearchParams();
  params.set('bvid', bvid);
  params.set('page', String(page));
  params.set('as_wide', '1');
  params.set('high_quality', '1');
  params.set('danmaku', '0');
  params.set('autoplay', '0');
  params.set('hideCoverInfo', '1');
  if (aid) params.set('aid', String(aid));
  if (cid) params.set('cid', String(cid));
  // Use the clean mobile player: no "jump to bilibili.com" overlay and no end-cards.
  return `https://www.bilibili.com/blackboard/html5mobileplayer.html?${params.toString()}`;
}

export async function resolveBilibiliUrl(url: string): Promise<string | null> {
  if (!url.includes('b23.tv')) return url;

  if (import.meta.env.DEV) {
    const res = await fetch(`/api/resolve?url=${encodeURIComponent(url)}`);
    const data = (await res.json()) as { url?: string; error?: string };
    if (data.url) return data.url;
    throw new Error(data.error || '无法解析 b23.tv 短链接');
  }

  // Production: public CORS proxies usually don't follow redirects in a useful way.
  // Ask the user to paste the expanded link for now.
  throw new Error('b23.tv 短链接需要在本地开发环境（npm run dev）中自动展开，请粘贴展开后的 bilibili.com/video/BV... 链接');
}

function getProxyBase(): string | null {
  if (import.meta.env.DEV) {
    return '/api/proxy?url=';
  }
  // Production: use the user-configured public proxy if any.
  if (typeof localStorage !== 'undefined') {
    const configured = localStorage.getItem('yt-typeless-bilibili-cors-proxy');
    if (configured) return configured;
  }
  return DEFAULT_PUBLIC_PROXY;
}

async function fetchThroughProxy(url: string): Promise<Response> {
  const proxy = getProxyBase();
  if (!proxy) {
    return fetch(url);
  }
  const proxied = `${proxy}${encodeURIComponent(url)}`;
  return fetch(proxied);
}

async function bilibiliFetch(url: string): Promise<Response> {
  if (import.meta.env.DEV) {
    return fetchThroughProxy(url);
  }

  // In production, try direct first (e.g. with a CORS browser extension).
  try {
    const res = await fetch(url);
    if (res.ok) return res;
    // Non-ok direct responses still mean CORS was allowed; bubble up as an error.
    return res;
  } catch (directErr) {
    const message = directErr instanceof Error ? directErr.message : '';
    const isCors =
      message.toLowerCase().includes('cors') ||
      message.includes('Failed to fetch') ||
      message.includes('NetworkError');

    if (!isCors) throw directErr;

    const res = await fetchThroughProxy(url);
    if (!res.ok) {
      throw new Error(`CORS 代理请求失败 (${res.status})`);
    }
    return res;
  }
}

export async function fetchBilibiliVideoInfo(bvid: string): Promise<BilibiliVideoInfo> {
  const url = `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`;
  const res = await bilibiliFetch(url);
  if (!res.ok) {
    throw new Error(`Bilibili 视频信息获取失败 (${res.status})`);
  }
  const data = (await res.json()) as {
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
    };
  };
  if (data.code !== 0 || !data.data) {
    throw new Error(`Bilibili 错误：${data.message || '未知错误'}`);
  }
  return {
    bvid: data.data.bvid,
    aid: data.data.aid,
    cid: data.data.cid,
    title: data.data.title,
    authorName: data.data.owner?.name || '',
    duration: data.data.duration,
    coverUrl: data.data.pic,
    page: 1,
  };
}

export async function fetchBilibiliSubtitles(bvid: string): Promise<BilibiliSubtitle[]> {
  const url = `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`;
  const res = await bilibiliFetch(url);
  if (!res.ok) {
    throw new Error(`Bilibili 字幕列表获取失败 (${res.status})`);
  }
  const data = (await res.json()) as {
    code: number;
    message?: string;
    data?: {
      subtitle?: {
        list?: Array<{ lan: string; lan_doc: string; subtitle_url: string }>;
      };
    };
  };
  if (data.code !== 0) {
    throw new Error(`Bilibili 错误：${data.message || '无法获取字幕列表'}`);
  }
  const list = data.data?.subtitle?.list || [];
  return list
    .filter((s) => s.subtitle_url)
    .map((s) => ({
      lan: s.lan,
      lanDoc: s.lan_doc,
      url: s.subtitle_url.startsWith('//') ? `https:${s.subtitle_url}` : s.subtitle_url,
    }));
}

export async function fetchBilibiliSubtitleJson(url: string): Promise<TranscriptSegment[]> {
  const res = await bilibiliFetch(url);
  if (!res.ok) {
    throw new Error(`字幕下载失败 (${res.status})`);
  }
  const data = (await res.json()) as {
    body?: Array<{ from: number; to: number; content: string }>;
  };
  if (!Array.isArray(data.body)) {
    throw new Error('字幕格式异常');
  }
  return data.body.map((item) => ({
    startSeconds: item.from,
    text: item.content.trim(),
  }));
}

export function parseBilibiliSubtitleJson(text: string): TranscriptSegment[] {
  const data = JSON.parse(text) as { body?: Array<{ from: number; to: number; content: string }> };
  if (!Array.isArray(data.body)) {
    throw new Error('字幕 JSON 格式异常');
  }
  return data.body.map((item) => ({
    startSeconds: item.from,
    text: item.content.trim(),
  }));
}
