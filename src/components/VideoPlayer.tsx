import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { YouTubePlayer, type YouTubePlayerRef } from './YouTubePlayer';
import { buildBilibiliEmbedUrl } from '../lib/bilibili';

export interface VideoPlayerRef {
  getCurrentTime: () => number;
  seekTo: (seconds: number) => void;
}

interface VideoPlayerProps {
  source: 'youtube' | 'bilibili';
  videoId: string;
  page?: number;
  aid?: number;
  cid?: number;
  streamUrl?: string;
  streamAudioUrl?: string;
  streamQuality?: number;
  onError?: (message: string) => void;
}

function formatQuality(qn: number): string {
  const map: Record<number, string> = {
    16: '360P',
    32: '480P',
    64: '720P',
    74: '720P60',
    80: '1080P',
    112: '1080P+',
    116: '1080P60',
    120: '4K',
    125: 'HDR',
    126: '杜比视界',
    127: '8K',
  };
  return map[qn] || `${qn}`;
}

export const VideoPlayer = forwardRef<VideoPlayerRef, VideoPlayerProps>(
  ({ source, videoId, page, aid, cid, streamUrl, streamAudioUrl, streamQuality, onError }, ref) => {
    const youtubeRef = useRef<YouTubePlayerRef | null>(null);
    const bilibiliIframeRef = useRef<HTMLIFrameElement | null>(null);
    const bilibiliVideoRef = useRef<HTMLVideoElement | null>(null);
    const bilibiliAudioRef = useRef<HTMLAudioElement | null>(null);
    const bilibiliTimeRef = useRef<number>(0);
    const [aspectRatio, setAspectRatio] = useState('16 / 9');

    useImperativeHandle(ref, () => ({
      getCurrentTime: () => {
        if (source === 'youtube') {
          return youtubeRef.current?.getCurrentTime() ?? 0;
        }
        if (bilibiliVideoRef.current) {
          return bilibiliVideoRef.current.currentTime;
        }
        return bilibiliTimeRef.current;
      },
      seekTo: (seconds: number) => {
        if (source === 'youtube') {
          youtubeRef.current?.seekTo(seconds);
          return;
        }
        if (bilibiliVideoRef.current) {
          bilibiliVideoRef.current.currentTime = seconds;
          return;
        }
        bilibiliIframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: 'seekTo', args: [seconds] }),
          '*',
        );
      },
    }));

    // Keep a local time estimate for the iframe fallback.
    useEffect(() => {
      if (source !== 'bilibili' || streamUrl) return;
      const handler = (e: MessageEvent) => {
        try {
          const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
          if (data?.currentTime) {
            bilibiliTimeRef.current = Number(data.currentTime);
          }
        } catch {
          // ignore
        }
      };
      window.addEventListener('message', handler);
      return () => window.removeEventListener('message', handler);
    }, [source, streamUrl, videoId, page]);

    // Adapt the container to the actual video aspect ratio and sync separate DASH audio.
    useEffect(() => {
      if (source !== 'bilibili' || !streamUrl || !bilibiliVideoRef.current) return;
      const video = bilibiliVideoRef.current;
      const audio = bilibiliAudioRef.current;

      const updateAspect = () => {
        if (video.videoWidth && video.videoHeight) {
          setAspectRatio(`${video.videoWidth} / ${video.videoHeight}`);
        }
      };
      video.addEventListener('loadedmetadata', updateAspect);
      updateAspect();

      if (!audio || !streamAudioUrl) {
        return () => video.removeEventListener('loadedmetadata', updateAspect);
      }

      const syncAudio = () => {
        if (Math.abs(audio.currentTime - video.currentTime) > 0.15) {
          audio.currentTime = video.currentTime;
        }
      };
      const onPlay = () => audio.play().catch(() => {});
      const onPause = () => audio.pause();
      const onSeeking = () => {
        audio.pause();
        audio.currentTime = video.currentTime;
      };
      const onSeeked = () => {
        if (!video.paused) audio.play().catch(() => {});
      };
      const onRateChange = () => {
        audio.playbackRate = video.playbackRate;
      };
      const onVolumeChange = () => {
        audio.volume = video.volume;
        audio.muted = video.muted;
      };

      video.addEventListener('play', onPlay);
      video.addEventListener('pause', onPause);
      video.addEventListener('seeking', onSeeking);
      video.addEventListener('seeked', onSeeked);
      video.addEventListener('ratechange', onRateChange);
      video.addEventListener('volumechange', onVolumeChange);
      video.addEventListener('timeupdate', syncAudio);

      return () => {
        video.removeEventListener('loadedmetadata', updateAspect);
        video.removeEventListener('play', onPlay);
        video.removeEventListener('pause', onPause);
        video.removeEventListener('seeking', onSeeking);
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('ratechange', onRateChange);
        video.removeEventListener('volumechange', onVolumeChange);
        video.removeEventListener('timeupdate', syncAudio);
      };
    }, [source, streamUrl, streamAudioUrl, videoId, page]);

    if (source === 'youtube') {
      return <YouTubePlayer ref={youtubeRef} videoId={videoId} onError={onError} />;
    }

    if (streamUrl) {
      return (
        <div
          style={{
            width: '100%',
            maxHeight: '100%',
            aspectRatio,
            background: '#000',
            borderRadius: 8,
            overflow: 'hidden',
            position: 'relative',
            flexShrink: 0,
          }}
        >
          <video
            ref={bilibiliVideoRef}
            src={streamUrl}
            controls
            playsInline
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            onTimeUpdate={(e) => {
              bilibiliTimeRef.current = e.currentTarget.currentTime;
            }}
            onError={() => onError?.('Bilibili 视频流加载失败，请尝试刷新')}
          />
          {streamAudioUrl && (
            <audio
              ref={bilibiliAudioRef}
              src={streamAudioUrl}
              preload="auto"
              style={{ display: 'none' }}
            />
          )}
          {streamQuality ? (
            <div
              style={{
                position: 'absolute',
                top: 8,
                right: 8,
                padding: '2px 6px',
                borderRadius: 4,
                background: 'rgba(0,0,0,0.6)',
                color: '#fff',
                fontSize: 12,
                pointerEvents: 'none',
              }}
            >
              {formatQuality(streamQuality)}
            </div>
          ) : null}
        </div>
      );
    }

    return (
      <div
        style={{
          width: '100%',
          maxHeight: '100%',
          aspectRatio: '16 / 9',
          background: '#000',
          borderRadius: 8,
          overflow: 'hidden',
          position: 'relative',
          flexShrink: 0,
        }}
      >
        <iframe
          ref={bilibiliIframeRef}
          width="100%"
          height="100%"
          src={buildBilibiliEmbedUrl(videoId, { page: page || 1, aid, cid })}
          title="Bilibili video player"
          frameBorder="0"
          allow="autoplay; fullscreen; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        />
      </div>
    );
  },
);

VideoPlayer.displayName = 'VideoPlayer';
