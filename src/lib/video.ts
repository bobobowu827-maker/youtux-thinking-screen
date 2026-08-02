import { extractVideoId as extractYouTubeVideoId, fetchVideoMetadata as fetchYouTubeMetadata } from './youtube';
import { extractBvid, fetchBilibiliVideoInfo, buildBilibiliEmbedUrl } from './bilibili';

export type VideoSource = 'youtube' | 'bilibili';

export interface CommonVideoMetadata {
  source: VideoSource;
  videoId: string;
  title: string;
  authorName: string;
  duration: number;
  coverUrl: string;
  page: number;
  /** Bilibili-only ids used by the embed player. */
  aid?: number;
  cid?: number;
}

export function detectVideoSource(url: string): { source: VideoSource; videoId: string; page: number } | null {
  const bvid = extractBvid(url);
  if (bvid) {
    return { source: 'bilibili', videoId: bvid.bvid, page: bvid.page };
  }
  const youtubeId = extractYouTubeVideoId(url);
  if (youtubeId) {
    return { source: 'youtube', videoId: youtubeId, page: 1 };
  }
  return null;
}

export async function fetchCommonVideoMetadata(source: VideoSource, videoId: string, page = 1): Promise<CommonVideoMetadata> {
  if (source === 'bilibili') {
    const info = await fetchBilibiliVideoInfo(videoId);
    return {
      source,
      videoId: info.bvid,
      title: info.title,
      authorName: info.authorName,
      duration: info.duration,
      coverUrl: info.coverUrl,
      page,
      aid: info.aid,
      cid: info.cid,
    };
  }
  const info = await fetchYouTubeMetadata(videoId);
  return {
    source,
    videoId: info.videoId,
    title: info.title,
    authorName: info.authorName,
    duration: 0,
    coverUrl: info.thumbnailUrl,
    page: 1,
  };
}

export { buildBilibiliEmbedUrl };
