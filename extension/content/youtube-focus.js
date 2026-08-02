/**
 * YouTube thinking-screen host: focus CSS + shared panel + transcript loader.
 * No default theater / widescreen — keep default player, pin it full-stage.
 */
(() => {
  if (window.__youtuxYoutubeHost) return;
  window.__youtuxYoutubeHost = true;

  function getVideoId() {
    try {
      const u = new URL(location.href);
      if (u.pathname === '/watch') return u.searchParams.get('v') || '';
      const shorts = u.pathname.match(/^\/shorts\/([^/?]+)/);
      return shorts ? shorts[1] : '';
    } catch {
      return '';
    }
  }

  function getVideoEl() {
    return (
      document.querySelector('video.html5-main-video') ||
      document.querySelector('#movie_player video') ||
      document.querySelector('video')
    );
  }

  function parseTranscriptMarkdown(markdown) {
    const segments = [];
    const timestampPattern = /^\[(\d+):(\d{2}(?:\.\d+)?)\]\s*(.*)$/;
    for (const line of markdown.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('Source') || trimmed.startsWith('Language')) {
        continue;
      }
      const match = trimmed.match(timestampPattern);
      if (match) {
        const text = match[3].trim();
        if (text) {
          segments.push({
            startSeconds: Number(match[1]) * 60 + Number(match[2]),
            text,
          });
        }
      } else if (segments.length) {
        segments[segments.length - 1].text += ` ${trimmed}`;
      }
    }
    return segments;
  }

  async function loadTranscript(lang = 'auto') {
    const videoId = getVideoId();
    if (!videoId) throw new Error('请先打开 /watch 视频页');
    const languages = lang === 'auto' ? ['zh', 'en', 'ja', 'ko'] : [lang];
    let lastError = null;
    for (const tryLang of languages) {
      const url = `https://youtube-transcript.ai/transcript/${encodeURIComponent(videoId)}.txt?lang=${encodeURIComponent(tryLang)}`;
      try {
        const res = await fetch(url);
        if (!res.ok) {
          lastError = new Error(`字幕获取失败 (${res.status})`);
          continue;
        }
        const segments = parseTranscriptMarkdown(await res.text());
        if (segments.length) return segments;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('字幕获取失败');
      }
    }
    throw lastError || new Error('未找到该语言的字幕');
  }

  /** @type {MutationObserver | null} */
  let domObserver = null;
  let reflowScheduled = false;

  /** Exit theater if active — we want default (non-wide) player in the stage. */
  function exitTheaterIfNeeded() {
    const flexy = document.querySelector('ytd-watch-flexy');
    if (flexy?.hasAttribute('theater')) {
      document.querySelector('button.ytp-size-button')?.click();
    }
  }

  function nudgeLayout() {
    window.dispatchEvent(new Event('resize'));
    const video = getVideoEl();
    if (video) video.style.objectFit = 'contain';
  }

  function scheduleReflow() {
    if (reflowScheduled) return;
    reflowScheduled = true;
    requestAnimationFrame(() => {
      reflowScheduled = false;
      if (!panel?.focusOn) return;
      exitTheaterIfNeeded();
      nudgeLayout();
    });
  }

  function startObserver() {
    stopObserver();
    domObserver = new MutationObserver(() => {
      if (panel?.focusOn) scheduleReflow();
    });
    domObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  function stopObserver() {
    domObserver?.disconnect();
    domObserver = null;
  }

  const panel = window.__youtuxPanelFactory.createPanel({
    platform: 'youtube',
    getVideoId,
    getVideoEl,
    loadTranscript,
    onFocusChange(on) {
      if (on) {
        startObserver();
        requestAnimationFrame(() => {
          exitTheaterIfNeeded();
          nudgeLayout();
          setTimeout(() => {
            exitTheaterIfNeeded();
            nudgeLayout();
          }, 300);
        });
      } else {
        stopObserver();
        nudgeLayout();
      }
    },
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'YOUTUX_TOGGLE_FOCUS') {
      panel.toggle();
      sendResponse({ ok: true, focusOn: panel.focusOn });
      return true;
    }
    if (msg?.type === 'YOUTUX_GET_STATE') {
      sendResponse({ focusOn: panel.focusOn, videoId: getVideoId() });
      return true;
    }
    return false;
  });

  const onNav = () => {
    if (!panel.focusOn) return;
    panel.refreshContext();
    scheduleReflow();
  };
  window.addEventListener('yt-navigate-finish', onNav);
  document.addEventListener('yt-navigate-finish', onNav);

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !panel.focusOn) return;
      // Don't exit while typing / editing in the panel (Esc cancels edit there).
      const path = e.composedPath();
      const inEditable = path.some((n) => {
        if (!(n instanceof HTMLElement)) return false;
        const tag = n.tagName;
        return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || n.isContentEditable;
      });
      if (inEditable) return;
      panel.setFocus(false);
    },
    true,
  );
})();
