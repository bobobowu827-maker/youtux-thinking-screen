import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

export interface YouTubePlayerRef {
  getCurrentTime: () => number;
  seekTo: (seconds: number) => void;
}

interface YouTubePlayerProps {
  videoId: string;
  onError?: (message: string) => void;
}

interface YouTubeIframeApi {
  Player: new (element: HTMLElement, options: YouTubePlayerOptions) => YouTubePlayerInstance;
}

interface YouTubePlayerOptions {
  videoId: string;
  host?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: () => void;
    onError?: (event: { data?: number }) => void;
  };
}

interface YouTubePlayerInstance {
  destroy: () => void;
  getCurrentTime: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
}

declare global {
  interface Window {
    YT?: YouTubeIframeApi;
    onYouTubeIframeAPIReady?: () => void;
    __YOUTUBE_IFRAME_API_WIDGET_URL__?: string;
  }
}

const YOUTUBE_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
const PLAYER_READY_TIMEOUT_MS = 20000;
const API_LOAD_TIMEOUT_MS = 25000;
const YOUTUBE_HOSTS = ['https://www.youtube.com', 'https://www.youtube-nocookie.com'];

let youtubeApiPromise: Promise<YouTubeIframeApi> | null = null;

function isExtensionContext(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.runtime?.id;
}

function getYouTubeApiSrc(): string {
  if (isExtensionContext() && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL('youtube_iframe_api_loader.js');
  }
  return YOUTUBE_IFRAME_API_SRC;
}

function loadYouTubeIframeApi(): Promise<YouTubeIframeApi> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (youtubeApiPromise) {
    return youtubeApiPromise;
  }

  const apiSrc = getYouTubeApiSrc();

  if (isExtensionContext() && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    window.__YOUTUBE_IFRAME_API_WIDGET_URL__ = chrome.runtime.getURL('youtube_iframe_api.js');
  }

  youtubeApiPromise = new Promise((resolve, reject) => {
    let settled = false;
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      if (settled) return;
      if (window.YT?.Player) {
        settled = true;
        resolve(window.YT);
      } else {
        settled = true;
        youtubeApiPromise = null;
        reject(new Error('YouTube IFrame API 初始化失败'));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${apiSrc}"]`);
    if (!existing) {
      const script = document.createElement('script');
      script.src = apiSrc;
      script.async = true;
      script.onload = () => {
        if (settled) return;
        if (window.YT?.Player) {
          settled = true;
          resolve(window.YT);
        }
      };
      script.onerror = () => {
        if (settled) return;
        settled = true;
        youtubeApiPromise = null;
        reject(new Error('YouTube IFrame API 加载失败'));
      };
      document.head.appendChild(script);
    }

    window.setTimeout(() => {
      if (!settled) {
        settled = true;
        youtubeApiPromise = null;
        reject(new Error('YouTube IFrame API 加载超时'));
      }
    }, API_LOAD_TIMEOUT_MS);
  });

  return youtubeApiPromise;
}

function getYouTubeErrorMessage(code: number): string {
  if (code === 2) return '视频参数错误';
  if (code === 5) return 'HTML5 播放器错误';
  if (code === 100) return '视频不存在或已被删除';
  if (code === 101 || code === 150 || code === 153) {
    return `该视频禁止嵌入，请换一条链接 (错误码: ${code})`;
  }
  return `视频加载失败 (错误码: ${code})`;
}

export const YouTubePlayer = forwardRef<YouTubePlayerRef, YouTubePlayerProps>(
  ({ videoId, onError }, ref) => {
    const playerMountRef = useRef<HTMLDivElement | null>(null);
    const apiPlayerRef = useRef<YouTubePlayerInstance | null>(null);
    const currentTimeRef = useRef<number>(0);
    const readyRef = useRef(false);
    const hasErrorRef = useRef(false);
    const hostIndexRef = useRef(0);
    const [isReady, setIsReady] = useState(false);
    const [hasError, setHasError] = useState(false);
    const [timedOut, setTimedOut] = useState(false);
    const [retryKey, setRetryKey] = useState(0);

    readyRef.current = isReady;
    hasErrorRef.current = hasError;

    useImperativeHandle(ref, () => ({
      getCurrentTime: () => currentTimeRef.current,
      seekTo: (seconds: number) => {
        currentTimeRef.current = seconds;
        apiPlayerRef.current?.seekTo(seconds, true);
      },
    }), []);

    useEffect(() => {
      setIsReady(false);
      readyRef.current = false;
      setHasError(false);
      hasErrorRef.current = false;
      setTimedOut(false);
      currentTimeRef.current = 0;
      hostIndexRef.current = 0;

      let cancelled = false;
      let pollTimer: number | null = null;
      const mount = playerMountRef.current;

      const markError = (message: string) => {
        if (cancelled || hasErrorRef.current) return;
        hasErrorRef.current = true;
        setHasError(true);
        onError?.(message);
      };

      const syncCurrentTime = () => {
        try {
          const time = apiPlayerRef.current?.getCurrentTime();
          if (typeof time === 'number' && Number.isFinite(time)) {
            currentTimeRef.current = time;
          }
        } catch {
          // The player can briefly throw while YouTube swaps internal iframes.
        }
      };

      const timeoutTimer = window.setTimeout(() => {
        if (!readyRef.current && !hasErrorRef.current) {
          setTimedOut(true);
        }
      }, PLAYER_READY_TIMEOUT_MS);

      if (!mount) {
        markError('YouTube 播放器容器初始化失败');
        return () => window.clearTimeout(timeoutTimer);
      }

      mount.textContent = '';

      const createPlayer = (YT: YouTubeIframeApi) => {
        if (cancelled) return;
        apiPlayerRef.current?.destroy();
        apiPlayerRef.current = new YT.Player(mount, {
          host: YOUTUBE_HOSTS[hostIndexRef.current],
          videoId,
          playerVars: {
            playsinline: 1,
            rel: 0,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              readyRef.current = true;
              setIsReady(true);
              syncCurrentTime();
              pollTimer = window.setInterval(syncCurrentTime, 250);
            },
            onError: (event) => {
              const code = event.data ?? -1;
              if ((code === 150 || code === 153) && hostIndexRef.current + 1 < YOUTUBE_HOSTS.length) {
                hostIndexRef.current += 1;
                createPlayer(YT);
                return;
              }
              markError(getYouTubeErrorMessage(code));
            },
          },
        });
      };

      loadYouTubeIframeApi()
        .then((YT) => {
          if (cancelled) return;
          createPlayer(YT);
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : 'YouTube 播放器加载失败';
          markError(message);
        });

      return () => {
        cancelled = true;
        window.clearTimeout(timeoutTimer);
        if (pollTimer !== null) window.clearInterval(pollTimer);
        apiPlayerRef.current?.destroy();
        apiPlayerRef.current = null;
        mount.textContent = '';
      };
    }, [videoId, onError, retryKey]);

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
        <div
          key={`direct-${retryKey}`}
          ref={playerMountRef}
          style={{ width: '100%', height: '100%' }}
        />
        {!isReady && !hasError && !timedOut && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              background: 'rgba(0,0,0,0.6)',
              fontSize: 14,
              pointerEvents: 'none',
            }}
          >
            加载视频中…
          </div>
        )}
        {(timedOut || hasError) && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              background: 'rgba(0,0,0,0.7)',
              fontSize: 14,
              padding: 16,
              textAlign: 'center',
            }}
          >
            <div>{hasError ? '该视频禁止嵌入或加载失败' : '该视频可能禁止嵌入或加载超时'}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <a
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
                target="_blank"
                rel="noreferrer"
                style={{ color: '#fff', textDecoration: 'underline' }}
              >
                在 YouTube 打开
              </a>
              <button
                type="button"
                onClick={() => {
                  setRetryKey((k) => k + 1);
                  readyRef.current = false;
                  hasErrorRef.current = false;
                  setTimedOut(false);
                  setHasError(false);
                  setIsReady(false);
                }}
                style={{
                  background: 'transparent',
                  border: '1px solid #fff',
                  color: '#fff',
                  borderRadius: 4,
                  padding: '2px 8px',
                  cursor: 'pointer',
                }}
              >
                重试
              </button>
            </div>
          </div>
        )}
      </div>
    );
  },
);

YouTubePlayer.displayName = 'YouTubePlayer';
