export function extractVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();

    if (hostname === 'youtu.be') {
      return normalizeVideoId(firstPathSegment(parsed.pathname));
    }

    const isYouTubeHost =
      hostname === 'youtube.com' ||
      hostname.endsWith('.youtube.com') ||
      hostname === 'youtube-nocookie.com' ||
      hostname.endsWith('.youtube-nocookie.com');

    if (!isYouTubeHost) return null;

    const segment = (index: number) => normalizeVideoId(parsed.pathname.split('/')[index]);

    if (
      parsed.pathname.startsWith('/embed/') ||
      parsed.pathname.startsWith('/shorts/') ||
      parsed.pathname.startsWith('/live/') ||
      parsed.pathname.startsWith('/v/')
    ) {
      return segment(2);
    }

    return normalizeVideoId(parsed.searchParams.get('v'));
  } catch {
    return null;
  }
}

function firstPathSegment(pathname: string): string | null {
  return pathname.split('/').filter(Boolean)[0] || null;
}

function normalizeVideoId(value: string | null | undefined): string | null {
  const id = value?.trim();
  if (!id) return null;
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function buildEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
}

export interface VideoMetadata {
  videoId: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
}

export async function fetchVideoMetadata(videoId: string): Promise<VideoMetadata> {
  const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`无法获取视频标题 (${res.status})`);
    }
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    if (typeof data.title !== 'string') {
      throw new Error('视频标题返回异常');
    }
    return {
      videoId,
      title: data.title,
      authorName: data.author_name || '',
      thumbnailUrl: data.thumbnail_url || '',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
