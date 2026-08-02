/**
 * Bilibili thinking-screen host: focus CSS + shared panel + SW subtitle bridge.
 */
(() => {
  if (window.__youtuxBilibiliHost) return;
  window.__youtuxBilibiliHost = true;

  function extractBvid() {
    try {
      const u = new URL(location.href);
      const m = u.pathname.match(/\/video\/(BV[\w]+)/i);
      if (m) {
        const id = m[1];
        return id.slice(0, 2).toUpperCase() === 'BV' ? `BV${id.slice(2)}` : id;
      }
      return '';
    } catch {
      return '';
    }
  }

  function getPage() {
    try {
      return Number(new URL(location.href).searchParams.get('p')) || 1;
    } catch {
      return 1;
    }
  }

  function getVideoEl() {
    return (
      document.querySelector('.bpx-player-video-wrap video') ||
      document.querySelector('.bilibili-player video') ||
      document.querySelector('video')
    );
  }

  function sendAction(action, payload = {}) {
    return new Promise((resolve, reject) => {
      try {
        if (!chrome?.runtime?.id) {
          reject(new Error('扩展已重新加载，请刷新本页面后再用思考屏'));
          return;
        }
        chrome.runtime.sendMessage({ action, ...payload }, (response) => {
          const errMsg = chrome.runtime.lastError?.message;
          if (errMsg) {
            reject(
              new Error(
                /context invalidated|receiving end does not exist/i.test(errMsg)
                  ? '扩展已重新加载，请刷新本页面后再用思考屏'
                  : errMsg,
              ),
            );
            return;
          }
          if (response?.error) {
            reject(new Error(response.error));
            return;
          }
          resolve(response?.data);
        });
      } catch {
        reject(new Error('扩展已重新加载，请刷新本页面后再用思考屏'));
      }
    });
  }

  async function listSubtitleTracks() {
    const bvid = extractBvid();
    if (!bvid) throw new Error('请打开 /video/BVxxxx 页面');
    const list = await sendAction('FETCH_SUBTITLE_LIST', { bvid, page: getPage() });
    const arr = Array.isArray(list) ? list : [];
    return arr
      .filter((s) => s.subtitle_url || s.subtitleUrl)
      .map((s) => {
        const raw = s.subtitle_url || s.subtitleUrl;
        const url = raw.startsWith('//') ? `https:${raw}` : raw;
        const label = s.lan_doc || s.lanDoc || s.lan || '字幕';
        return {
          id: url,
          label,
          async load() {
            const data = await sendAction('FETCH_SUBTITLE', { url });
            if (!Array.isArray(data?.body)) throw new Error('字幕格式异常');
            return data.body.map((item) => ({
              startSeconds: item.from,
              text: String(item.content || '').trim(),
            }));
          },
        };
      });
  }

  function nudgePlayerLayout() {
    window.dispatchEvent(new Event('resize'));
    // Bilibili player listens to custom / window resizes; fire a few times.
    [50, 200, 500].forEach((ms) => setTimeout(() => window.dispatchEvent(new Event('resize')), ms));
    const video = getVideoEl();
    if (video) {
      video.style.objectFit = 'contain';
    }
  }

  const panel = window.__youtuxPanelFactory.createPanel({
    platform: 'bilibili',
    getVideoId: () => {
      const bvid = extractBvid();
      return bvid ? `${bvid}:p${getPage()}` : '';
    },
    getVideoEl,
    loadTranscript: async () => {
      const tracks = await listSubtitleTracks();
      if (!tracks.length) throw new Error('无字幕轨（请登录 B 站或粘贴字幕 JSON）');
      return tracks[0].load();
    },
    listSubtitleTracks,
    onFocusChange(on) {
      document.documentElement.classList.toggle('youtux-bili-stage', on);
      if (on) nudgePlayerLayout();
      else nudgePlayerLayout();
    },
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'YOUTUX_TOGGLE_FOCUS') {
      panel.toggle();
      sendResponse({ ok: true, focusOn: panel.focusOn });
      return true;
    }
    if (msg?.type === 'YOUTUX_GET_STATE') {
      sendResponse({ focusOn: panel.focusOn, videoId: extractBvid() });
      return true;
    }
    return false;
  });

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !panel.focusOn) return;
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
