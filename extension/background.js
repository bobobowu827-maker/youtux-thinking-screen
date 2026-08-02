/**
 * Service worker: toggle thinking-screen on YouTube / Bilibili,
 * plus Bilibili API bridge (Cookie + WBI) for subtitles / metadata.
 */

import { hexMd5 } from './md5.js';
import { DEFAULT_SYSTEM_PROMPT, summarizeWithDeepSeek } from './deepseek.js';

const VIDEO_HOST =
  /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be|bilibili\.com|b23\.tv)\//i;

const API_BASE = 'https://api.bilibili.com/x/web-interface/view';
const PLAYER_API = 'https://api.bilibili.com/x/player/wbi/v2';
const PLAYURL_API = 'https://api.bilibili.com/x/player/playurl';
const NAV_API = 'https://api.bilibili.com/x/web-interface/nav';

function normalizeUrl(url) {
  if (typeof url === 'string' && url.startsWith('//')) return `https:${url}`;
  return url;
}

function fetchJson(url, options = {}) {
  return fetch(normalizeUrl(url), {
    credentials: 'include',
    headers: {
      Referer: 'https://www.bilibili.com/',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      ...options.headers,
    },
    ...options,
  }).then((r) => r.json());
}

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14,
  39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56,
  59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

function getMixinKey(orig) {
  return MIXIN_KEY_ENC_TAB.map((n) => orig[n]).join('').slice(0, 32);
}

let wbiKeysCache = null;
let wbiKeysFetchedAt = 0;

async function getWbiKeys() {
  const now = Date.now();
  if (wbiKeysCache && now - wbiKeysFetchedAt < 1000 * 60 * 60 * 12) return wbiKeysCache;
  const res = await fetchJson(NAV_API);
  const imgUrl = res.data?.wbi_img?.img_url || '';
  const subUrl = res.data?.wbi_img?.sub_url || '';
  const imgKey = imgUrl.slice(imgUrl.lastIndexOf('/') + 1, imgUrl.lastIndexOf('.'));
  const subKey = subUrl.slice(subUrl.lastIndexOf('/') + 1, subUrl.lastIndexOf('.'));
  wbiKeysCache = { imgKey, subKey };
  wbiKeysFetchedAt = now;
  return wbiKeysCache;
}

async function signWbi(params) {
  const { imgKey, subKey } = await getWbiKeys();
  const mixinKey = getMixinKey(imgKey + subKey);
  const wts = Math.round(Date.now() / 1000);
  const chrFilter = /[!'()*]/g;
  const queryParams = { ...params, wts };
  const query = Object.keys(queryParams)
    .sort()
    .map((key) => {
      const value = String(queryParams[key]).replace(chrFilter, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');
  const wRid = hexMd5(query + mixinKey);
  return `${query}&w_rid=${wRid}`;
}

async function fetchVideoInfo(bvid) {
  const res = await fetchJson(`${API_BASE}?bvid=${encodeURIComponent(bvid)}`);
  if (res.code !== 0 || !res.data) throw new Error(res.message || '无法获取视频信息');
  return res;
}

async function fetchSubtitleList(bvid, page = 1) {
  const info = await fetchVideoInfo(bvid);
  const pages = info.data.pages || [];
  const pageInfo = pages[Math.max(0, page - 1)] || pages[0];
  const cid = pageInfo?.cid || info.data.cid;
  const aid = info.data.aid;
  const query = await signWbi({ aid, cid, bvid });
  const player = await fetchJson(`${PLAYER_API}?${query}`);
  if (player.code !== 0) throw new Error(player.message || '无法获取字幕列表（可能未登录）');
  const list = player.data?.subtitle?.subtitles || player.data?.subtitle?.list || [];
  return list;
}

async function fetchSubtitle(url) {
  const res = await fetch(normalizeUrl(url), {
    credentials: 'include',
    headers: { Referer: 'https://www.bilibili.com/' },
  });
  if (!res.ok) throw new Error(`字幕下载失败 (${res.status})`);
  return res.json();
}

async function fetchStream(bvid, cid, qn = 80) {
  const query = await signWbi({ bvid, cid, qn, fnval: 16, fourk: 1 });
  const res = await fetchJson(`${PLAYURL_API}?${query}`);
  if (res.code !== 0) throw new Error(res.message || '无法获取播放地址');
  const data = res.data;
  const durl = data.durl?.[0]?.url;
  const dashVideo = data.dash?.video?.[0]?.baseUrl;
  const dashAudio = data.dash?.audio?.[0]?.baseUrl;
  const url = durl || dashVideo;
  if (!url) throw new Error('未找到可用清晰度');
  return {
    url,
    quality: data.quality || qn,
    format: durl ? 'mp4' : 'dash',
    acceptQuality: data.accept_quality || [],
    audioUrl: dashAudio,
  };
}

async function handleRequest(request) {
  // Ignore focus-toggle / unknown non-API messages (those go to content scripts).
  if (!request || typeof request.action !== 'string') {
    return { ignored: true };
  }
  if (request.action === 'FETCH_VIDEO_INFO') {
    return { data: await fetchVideoInfo(request.bvid) };
  }
  if (request.action === 'FETCH_SUBTITLE_LIST') {
    return { data: await fetchSubtitleList(request.bvid, request.page || 1) };
  }
  if (request.action === 'FETCH_SUBTITLE') {
    return { data: await fetchSubtitle(request.url) };
  }
  if (request.action === 'FETCH_BILIBILI_STREAM') {
    return {
      data: await fetchStream(request.bvid, request.cid, request.qn || 80),
    };
  }
  if (request.action === 'DEEPSEEK_DEFAULT_PROMPT') {
    return { data: { prompt: DEFAULT_SYSTEM_PROMPT } };
  }
  if (request.action === 'DEEPSEEK_SUMMARIZE') {
    const markdown = await summarizeWithDeepSeek(request.apiKey, request.input || {});
    return { data: { markdown } };
  }
  if (request.action === 'OBSIDIAN_VAULT_STATUS') {
    const { youtuxVaultFolderName } = await chrome.storage.local.get('youtuxVaultFolderName');
    return {
      data: {
        bound: Boolean(youtuxVaultFolderName),
        name: youtuxVaultFolderName || '',
      },
    };
  }
  if (request.action === 'OBSIDIAN_PICK_FOLDER') {
    return { data: await openVaultBridgeAndWait('pick') };
  }
  if (request.action === 'OBSIDIAN_CLEAR_FOLDER') {
    return { data: await openVaultBridgeAndWait('clear') };
  }
  if (request.action === 'OBSIDIAN_WRITE_FOLDER') {
    return { data: await writeVaultFiles(request.files || []) };
  }
  throw new Error(`Unknown action: ${request.action}`);
}

function openVaultPopup(query) {
  const url = chrome.runtime.getURL(`vault-bridge.html${query}`);
  return chrome.windows.create({
    url,
    type: 'popup',
    width: 460,
    height: 340,
    focused: true,
  });
}

function waitForVaultMessage(type, requestId, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.runtime.onMessage.removeListener(onMsg);
      reject(new Error('操作超时或窗口已关闭'));
    }, timeoutMs);
    function onMsg(msg) {
      if (msg?.type !== type) return false;
      if (requestId && msg.requestId && msg.requestId !== requestId) return false;
      clearTimeout(timer);
      chrome.runtime.onMessage.removeListener(onMsg);
      if (msg.error) reject(new Error(msg.error));
      else resolve(msg.data || {});
      return false;
    }
    chrome.runtime.onMessage.addListener(onMsg);
  });
}

async function openVaultBridgeAndWait(action) {
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const resultType = 'VAULT_PICK_RESULT';
  const pending = waitForVaultMessage(resultType, requestId);
  await openVaultPopup(`?action=${encodeURIComponent(action)}&requestId=${encodeURIComponent(requestId)}`);
  return pending;
}

async function writeVaultFiles(files) {
  if (!Array.isArray(files) || !files.length) {
    throw new Error('没有可写入的文件');
  }
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await chrome.storage.session.set({
    youtuxPendingVaultWrite: { requestId, files },
  });
  const pending = waitForVaultMessage('VAULT_WRITE_RESULT', requestId);
  await openVaultPopup(`?action=write&requestId=${encodeURIComponent(requestId)}`);
  return pending;
}

function listen(event) {
  event.addListener((request, _sender, sendResponse) => {
    handleRequest(request)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ error: err.message || String(err) }));
    return true;
  });
}

listen(chrome.runtime.onMessage);
listen(chrome.runtime.onMessageExternal);

chrome.runtime.onInstalled.addListener(() => {
  chrome.declarativeNetRequest?.updateDynamicRules?.({
    removeRuleIds: [100],
    addRules: [],
  }).catch(() => {});
});

async function resolveRedirectUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      credentials: 'omit',
      signal: controller.signal,
    });
    return res.url || url;
  } finally {
    clearTimeout(timer);
  }
}

function waitTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      reject(new Error('页面加载超时'));
    }, timeoutMs);
    function onUpdated(id, info) {
      if (id !== tabId || info.status !== 'complete') return;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function expandB23ThenFocus(tab) {
  const original = tab.url || '';
  let finalUrl = original;
  try {
    finalUrl = await resolveRedirectUrl(original);
  } catch (err) {
    console.warn('[youtux] b23 fetch 解析失败，改用标签页跳转', err);
  }
  if (!/bilibili\.com\/video\//i.test(finalUrl)) {
    try {
      await chrome.tabs.update(tab.id, { url: original });
      await waitTabComplete(tab.id);
      const refreshed = await chrome.tabs.get(tab.id);
      finalUrl = refreshed.url || '';
    } catch (err) {
      console.warn('[youtux] b23 标签页展开失败', err);
      return;
    }
  }
  if (!/bilibili\.com\/video\//i.test(finalUrl)) {
    console.warn('[youtux] b23.tv 未能展开成视频页:', finalUrl);
    return;
  }
  if (finalUrl.split('#')[0] !== (tab.url || '').split('#')[0]) {
    await chrome.tabs.update(tab.id, { url: finalUrl });
    try {
      await waitTabComplete(tab.id);
    } catch (err) {
      console.warn('[youtux] 等待 b23 展开超时', err);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  await toggleFocusOnTab({ id: tab.id, url: finalUrl });
}

async function injectAndToggle(tab, isBili) {
    const files = isBili
      ? ['content/youtux-extras.js', 'content/thinking-panel.js', 'content/bilibili-focus.js']
      : ['content/youtux-extras.js', 'content/thinking-panel.js', 'content/youtube-focus.js'];
  const css = isBili ? ['content/bilibili-focus.css'] : ['content/youtube-focus.css'];
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['content/hotkey-guard.js'],
    world: 'MAIN',
  });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files });
  await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: css });
  await chrome.tabs.sendMessage(tab.id, { type: 'YOUTUX_TOGGLE_FOCUS' });
}

async function toggleFocusOnTab(tab) {
  if (!tab?.id) return;
  const url = tab.url || '';
  if (/b23\.tv/i.test(url)) {
    await expandB23ThenFocus(tab);
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'YOUTUX_TOGGLE_FOCUS' });
  } catch {
    const isBili = /bilibili\.com/i.test(url);
    const isYt = /youtube\.com|youtu\.be/i.test(url);
    if (!isBili && !isYt) return;
    try {
      await injectAndToggle(tab, isBili);
    } catch (err) {
      console.error('[youtux] toggle failed', err);
    }
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  const url = tab?.url || '';
  if (!VIDEO_HOST.test(url)) {
    chrome.tabs.create({ url: 'https://www.youtube.com' });
    return;
  }
  await toggleFocusOnTab(tab);
});
