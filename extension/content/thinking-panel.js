/**
 * Shared thinking-panel UI (Shadow DOM).
 * Platform hosts call window.__youtuxPanelFactory.createPanel(adapter).
 *
 * adapter: {
 *   platform: 'youtube' | 'bilibili',
 *   getVideoId: () => string,
 *   getVideoEl: () => HTMLVideoElement | null,
 *   loadTranscript: (lang?) => Promise<Array<{startSeconds,text}>>,
 *   listSubtitleTracks?: () => Promise<Array<{id,label,load:()=>Promise<segments>}>>,
 *   onFocusChange?: (on: boolean) => void,
 * }
 */
(() => {
  if (window.__youtuxPanelFactory) return;

  const PANEL_WIDTH = 400;
  const STORAGE_PREFIX = 'youtux-notes:';
  const ROOT_ID = 'youtux-thinking-root';
  const DEEPSEEK_KEY = 'youtux-deepseek-key';
  const DEEPSEEK_PROMPT_KEY = 'youtux-deepseek-prompt';

  /** False after chrome://extensions reload while this tab still has old content script. */
  function extensionAlive() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  function contextDeadMessage() {
    return '扩展已重新加载，请刷新本页面后再用思考屏';
  }

  function safeStorageGet(keys, cb) {
    if (!extensionAlive()) {
      cb({});
      return;
    }
    try {
      chrome.storage.local.get(keys, (result) => {
        if (chrome.runtime.lastError) {
          cb({});
          return;
        }
        cb(result || {});
      });
    } catch {
      cb({});
    }
  }

  function safeStorageSet(obj) {
    if (!extensionAlive()) return false;
    try {
      chrome.storage.local.set(obj);
      return true;
    } catch {
      return false;
    }
  }

  function formatSeconds(totalSeconds) {
    const s = Math.max(0, Number(totalSeconds) || 0);
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    const whole = Math.floor(secs);
    const tenths = Math.floor((secs - whole) * 10);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
  }

  function storageKey(platform, id) {
    return `${STORAGE_PREFIX}${platform}:${id}`;
  }

  function readLocalBackup(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalBackup(key, list) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  /** Prefer richer list; if both have notes, merge by id (keep newer updatedAt / longer text). */
  function mergeNoteLists(a, b) {
    const map = new Map();
    for (const n of [...(a || []), ...(b || [])]) {
      if (!n || typeof n !== 'object') continue;
      const id = n.id || `${n.tSeconds}|${n.text}|${n.createdAt || ''}`;
      const prev = map.get(id);
      if (!prev) {
        map.set(id, n);
        continue;
      }
      const prevT = Number(prev.updatedAt || prev.createdAt || 0);
      const nextT = Number(n.updatedAt || n.createdAt || 0);
      if (nextT >= prevT) map.set(id, n);
    }
    return [...map.values()].sort((x, y) => (x.tSeconds || 0) - (y.tSeconds || 0));
  }

  function loadNotes(platform, id) {
    return new Promise((resolve) => {
      if (!id) return resolve([]);
      const key = storageKey(platform, id);
      const local = readLocalBackup(key);
      safeStorageGet([key], (result) => {
        const remote = Array.isArray(result[key]) ? result[key] : [];
        const merged = mergeNoteLists(remote, local);
        // Heal chrome.storage from page backup after extension reload wipe / failed writes.
        if (merged.length && merged.length !== remote.length) {
          safeStorageSet({ [key]: merged });
        }
        if (merged.length) writeLocalBackup(key, merged);
        resolve(merged);
      });
    });
  }

  /** @returns {{ ok: boolean, via: 'chrome'|'local'|'none' }} */
  function saveNotes(platform, id, list) {
    if (!id) return { ok: false, via: 'none' };
    const key = storageKey(platform, id);
    const localOk = writeLocalBackup(key, list);
    const chromeOk = safeStorageSet({ [key]: list });
    if (chromeOk) return { ok: true, via: 'chrome' };
    if (localOk) return { ok: true, via: 'local' };
    return { ok: false, via: 'none' };
  }

  function pageTitle() {
    return (document.title || '')
      .replace(/\s*-\s*YouTube\s*$/i, '')
      .replace(/\s*_\s*哔哩哔哩.*$/i, '')
      .replace(/\s*-\s*bilibili.*$/i, '')
      .trim();
  }

  const PANEL_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .panel {
    height: 100vh;
    display: flex;
    flex-direction: column;
    font-family: "SF Pro Text", "Segoe UI", system-ui, -apple-system, sans-serif;
    background: #121212;
    color: #f2f2f2;
    border-left: 1px solid #2a2a2a;
  }
  header {
    padding: 12px 14px 8px;
    border-bottom: 1px solid #2a2a2a;
    display: flex;
    gap: 8px;
    align-items: flex-start;
    justify-content: space-between;
  }
  header h1 { margin: 0; font-size: 15px; font-weight: 650; }
  header p { margin: 4px 0 0; font-size: 11px; color: #9a9a9a; line-height: 1.35; }
  .exit, .ghost, .mini {
    border: 0; background: #222; color: #ddd; border-radius: 8px;
    padding: 6px 10px; font-size: 12px; cursor: pointer; flex-shrink: 0;
  }
  .exit:hover, .ghost:hover, .mini:hover { background: #333; }
  .mini {
    padding: 2px 7px; font-size: 11px; border-radius: 6px;
    font-variant-numeric: tabular-nums; line-height: 1.4;
  }
  .tabs {
    display: flex; gap: 4px; padding: 8px 12px 0; border-bottom: 1px solid #2a2a2a;
  }
  .tab {
    border: 0; background: transparent; color: #888; padding: 8px 10px;
    font-size: 12px; cursor: pointer; border-bottom: 2px solid transparent;
  }
  .tab.active { color: #eee; border-bottom-color: #3d6ef5; }
  .pane { display: none; flex: 1; min-height: 0; flex-direction: column; }
  .pane.active { display: flex; }
  .composer { padding: 10px 14px; border-bottom: 1px solid #2a2a2a; display: flex; flex-direction: column; gap: 8px; }
  textarea, select, input[type="text"] {
    width: 100%; border-radius: 10px; border: 1px solid #333; background: #1a1a1a;
    color: #f5f5f5; padding: 10px 12px; font-size: 13px; font-family: inherit;
  }
  textarea { min-height: 64px; resize: vertical; line-height: 1.4; }
  textarea:focus, select:focus, input[type="text"]:focus { outline: none; border-color: #5b8cff; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .time-badge { font-variant-numeric: tabular-nums; font-size: 12px; color: #8eb6ff; min-width: 58px; }
  button.primary {
    margin-left: auto; border: 0; background: #3d6ef5; color: white;
    border-radius: 8px; padding: 8px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
  }
  button.primary:hover { background: #2f5be0; }
  button.primary:disabled { opacity: 0.45; cursor: not-allowed; }
  .hint { padding: 0 14px 8px; font-size: 11px; color: #777; line-height: 1.4; }
  .tools {
    display: flex; gap: 6px; padding: 0 14px 8px; flex-wrap: wrap; align-items: center;
  }
  .tools .ghost { padding: 5px 8px; font-size: 11px; }
  .toast {
    display: none; margin: 0 10px 8px; padding: 8px 10px; border-radius: 8px;
    background: #1e2430; border: 1px solid #2e3a52; font-size: 12px; color: #c5d4f5;
    align-items: center; justify-content: space-between; gap: 8px;
  }
  .toast.show { display: flex; }
  .toast button {
    border: 0; background: #3d6ef5; color: #fff; border-radius: 6px;
    padding: 4px 10px; font-size: 11px; cursor: pointer;
  }
  .list { flex: 1; overflow: auto; padding: 8px 10px 16px; }
  .empty { padding: 20px 10px; text-align: center; color: #777; font-size: 13px; line-height: 1.5; }
  .note, .seg {
    display: grid; grid-template-columns: auto 1fr auto; gap: 8px; align-items: start;
    padding: 9px; border-radius: 10px; margin-bottom: 6px; background: #1a1a1a; border: 1px solid #262626;
  }
  .note.editing { border-color: #3d6ef5; }
  .note:hover, .seg:hover { border-color: #3a3a3a; }
  .note.editing:hover { border-color: #3d6ef5; }
  .time-col { display: flex; flex-direction: column; gap: 4px; align-items: stretch; min-width: 72px; }
  .nudge-row { display: flex; gap: 3px; }
  .stamp {
    border: 0; background: transparent; color: #8eb6ff; font-variant-numeric: tabular-nums;
    font-size: 12px; font-weight: 600; cursor: pointer; padding: 0; text-align: left;
  }
  .stamp:hover { text-decoration: underline; }
  .body { font-size: 13px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; cursor: text; }
  .body:hover { color: #fff; }
  .actions { display: flex; flex-direction: column; gap: 2px; }
  .icon-btn {
    border: 0; background: transparent; color: #777; cursor: pointer;
    font-size: 13px; padding: 2px 4px; line-height: 1;
  }
  .icon-btn:hover { color: #ddd; }
  .icon-btn.danger:hover { color: #f07178; }
  .icon-btn.play { color: #8eb6ff; }
  .icon-btn.play:hover { color: #b7d0ff; }
  .rec-on { background: #5a1d1d !important; color: #ffb4b4 !important; }
  .edit-box { display: flex; flex-direction: column; gap: 8px; grid-column: 1 / -1; }
  .edit-box textarea { min-height: 72px; }
  .edit-time {
    width: 88px; padding: 6px 8px; font-variant-numeric: tabular-nums; font-size: 12px;
  }
  .sub-toolbar { padding: 10px 14px; border-bottom: 1px solid #2a2a2a; display: flex; flex-direction: column; gap: 8px; }
  .status { font-size: 11px; color: #8a8a8a; min-height: 14px; }
  .status.err { color: #f07178; }
  .status.ok { color: #7dcea0; }
  footer { padding: 8px 14px 12px; border-top: 1px solid #2a2a2a; font-size: 11px; color: #666; }
  .export-box {
    margin: 0 10px 8px; padding: 10px; border-radius: 10px;
    background: #171717; border: 1px solid #2a2a2a;
    display: flex; flex-direction: column; gap: 8px;
  }
  .export-box label {
    font-size: 11px; color: #888; display: flex; flex-direction: column; gap: 4px;
  }
  .export-box input[type="password"],
  .export-box input[type="text"],
  .export-box textarea {
    padding: 8px 10px; font-size: 12px;
  }
  .export-box textarea[data-role="deepseek-prompt"] {
    min-height: 88px; max-height: 180px; resize: vertical; line-height: 1.45;
    font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 11px;
  }
  .prompt-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .modal {
    display: none; position: fixed; inset: 0; z-index: 20;
    background: rgba(0,0,0,0.55); padding: 16px; flex-direction: column;
  }
  .modal.show { display: flex; }
  .modal-card {
    flex: 1; min-height: 0; display: flex; flex-direction: column;
    background: #151515; border: 1px solid #333; border-radius: 12px; overflow: hidden;
  }
  .modal-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 10px 12px; border-bottom: 1px solid #2a2a2a;
  }
  .modal-head h2 { margin: 0; font-size: 13px; font-weight: 650; }
  .modal-body {
    flex: 1; min-height: 0; padding: 10px 12px; overflow: auto;
  }
  .modal-body textarea {
    min-height: 100%; height: 100%; font-size: 12px; line-height: 1.5;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .modal-foot {
    display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid #2a2a2a; flex-wrap: wrap;
  }
  `;

  function createPanel(adapter) {
    document.documentElement.style.setProperty('--youtux-panel-width', `${PANEL_WIDTH}px`);

    let rootHost = document.getElementById(ROOT_ID);
    if (!rootHost) {
      rootHost = document.createElement('div');
      rootHost.id = ROOT_ID;
      document.documentElement.appendChild(rootHost);
    }
    const shadow = rootHost.shadowRoot || rootHost.attachShadow({ mode: 'open' });

    let notes = [];
    let segments = [];
    let videoKey = '';
    let activeTab = 'notes';
    let focusOn = false;
    let editingId = null;
    let lastDeleted = null;
    let undoTimer = null;
    let noteStatusTimer = null;

    shadow.innerHTML = `
<style>${PANEL_CSS}</style>
<div class="panel">
  <header>
    <div>
      <h1>思考屏</h1>
      <p>i人的自言自语 · Typeless · 点时间码跳转</p>
    </div>
    <button class="exit" type="button" data-action="exit">退出</button>
  </header>
  <div class="tabs">
    <button class="tab active" type="button" data-tab="notes">碎念</button>
    <button class="tab" type="button" data-tab="subs">字幕</button>
  </div>
  <div class="pane active" data-pane="notes">
    <div class="composer">
      <textarea data-role="draft" placeholder="写下碎念…（Enter 记下，Shift+Enter 换行）&#10;Typeless 请先点进此框再说"></textarea>
      <div class="row">
        <span class="time-badge" data-role="live-time">00:00.0</span>
        <button class="ghost" type="button" data-action="toggle-rec" title="录下这段碎念的原声（双通道）">录音</button>
        <button class="ghost" type="button" data-action="paste-note" title="粘贴剪贴板并记下">粘贴记下</button>
        <button class="primary" type="button" data-action="add">记下此刻</button>
      </div>
    </div>
    <div class="hint">点进碎念框输入或用 Typeless（光标在框内不会自动暂停视频）。Enter 记下。Obsidian 选一次文件夹即可写入。</div>
    <div class="export-box">
      <label>
        DeepSeek API Key
        <input type="password" data-role="deepseek-key" placeholder="sk-…" autocomplete="off" />
      </label>
      <label>
        整理 Prompt（可改；空则用内置默认。可用 &#123;&#123;platform&#125;&#125;）
        <textarea data-role="deepseek-prompt" spellcheck="false" placeholder="加载默认 prompt…"></textarea>
      </label>
      <div class="prompt-actions">
        <button class="ghost" type="button" data-action="save-prompt" title="保存到本机">保存 Prompt</button>
        <button class="ghost" type="button" data-action="reset-prompt" title="恢复内置默认">恢复默认</button>
      </div>
      <div class="status" data-role="vault-status" style="min-height:16px">Obsidian 库：未选择</div>
      <div class="tools" style="padding:0">
        <button class="ghost" type="button" data-action="pick-vault" title="只选一次，之后都写入该文件夹下的 Youtux/">选择 Obsidian 文件夹</button>
        <button class="ghost" type="button" data-action="clear-vault" title="清除绑定">清除绑定</button>
        <button class="ghost" type="button" data-action="copy-md" title="复制原始碎念 Markdown">复制碎念</button>
        <button class="ghost" type="button" data-action="download-md" title="下载原始碎念 .md">下载碎念</button>
        <button class="ghost" type="button" data-action="download-canvas" title="下载 Obsidian Canvas">下载 Canvas</button>
        <button class="ghost" type="button" data-action="write-obsidian" title="写入碎念.md + 整理.md（有整理稿时）">写入 Obsidian</button>
        <button class="primary" type="button" data-action="deepseek" style="margin-left:0" title="用 DeepSeek 生成结构化 Obsidian 笔记">DeepSeek 整理</button>
      </div>
    </div>
    <div class="toast" data-role="undo-toast">
      <span>已删除一条碎念</span>
      <button type="button" data-action="undo-del">撤销</button>
    </div>
    <div class="status" data-role="note-status" style="padding:0 14px 6px"></div>
    <div class="list" data-role="notes-list"></div>
  </div>
  <div class="pane" data-pane="subs">
    <div class="sub-toolbar">
      <div class="row">
        <select data-role="lang" style="flex:1">
          <option value="auto">自动</option>
          <option value="zh">中文</option>
          <option value="en">English</option>
          <option value="ja">日本語</option>
          <option value="ko">한국어</option>
        </select>
        <button class="primary" type="button" data-action="load-subs">加载字幕</button>
      </div>
      <div class="row" data-role="bili-track-row" style="display:none">
        <select data-role="bili-track" style="flex:1"></select>
      </div>
      <textarea data-role="manual-sub" placeholder="也可粘贴字幕文本 / Bilibili 字幕 JSON" style="min-height:56px"></textarea>
      <button class="ghost" type="button" data-action="parse-manual">解析粘贴内容</button>
      <div class="status" data-role="sub-status"></div>
    </div>
    <div class="list" data-role="subs-list"></div>
  </div>
  <footer data-role="footer">平台：${adapter.platform}</footer>
  <div class="modal" data-role="summary-modal">
    <div class="modal-card">
      <div class="modal-head">
        <h2>Obsidian 笔记预览</h2>
        <button class="ghost" type="button" data-action="close-summary">关闭</button>
      </div>
      <div class="modal-body">
        <textarea data-role="summary-md" readonly></textarea>
      </div>
      <div class="modal-foot">
        <button class="ghost" type="button" data-action="copy-summary">复制整理稿</button>
        <button class="ghost" type="button" data-action="download-summary">下载整理稿</button>
        <button class="ghost" type="button" data-action="write-summary-obsidian">写入 Obsidian</button>
        <button class="primary" type="button" data-action="close-summary-2">完成</button>
      </div>
    </div>
  </div>
</div>`;

    const draft = shadow.querySelector('[data-role="draft"]');
    const notesList = shadow.querySelector('[data-role="notes-list"]');
    const subsList = shadow.querySelector('[data-role="subs-list"]');
    const subStatus = shadow.querySelector('[data-role="sub-status"]');
    const noteStatus = shadow.querySelector('[data-role="note-status"]');
    const undoToast = shadow.querySelector('[data-role="undo-toast"]');
    const langSelect = shadow.querySelector('[data-role="lang"]');
    const biliTrackRow = shadow.querySelector('[data-role="bili-track-row"]');
    const biliTrack = shadow.querySelector('[data-role="bili-track"]');
    const manualSub = shadow.querySelector('[data-role="manual-sub"]');
    const deepseekKeyInput = shadow.querySelector('[data-role="deepseek-key"]');
    const deepseekPromptInput = shadow.querySelector('[data-role="deepseek-prompt"]');
    const vaultStatusEl = shadow.querySelector('[data-role="vault-status"]');
    const summaryModal = shadow.querySelector('[data-role="summary-modal"]');
    const summaryMd = shadow.querySelector('[data-role="summary-md"]');
    const deepseekBtn = shadow.querySelector('[data-action="deepseek"]');
    const recBtn = shadow.querySelector('[data-action="toggle-rec"]');

    let summaryMarkdown = '';
    let summarizing = false;
    let pendingAudioBlob = null;
    let mediaRecorder = null;
    let recChunks = [];
    let playingAudio = null;

    safeStorageGet([DEEPSEEK_KEY], (result) => {
      if (deepseekKeyInput && typeof result[DEEPSEEK_KEY] === 'string') {
        deepseekKeyInput.value = result[DEEPSEEK_KEY];
      }
    });
    function persistField(input, key) {
      const save = () => safeStorageSet({ [key]: input.value.trim() });
      input?.addEventListener('change', save);
      input?.addEventListener('blur', save);
    }
    persistField(deepseekKeyInput, DEEPSEEK_KEY);

    function friendlyChromeError(err) {
      const msg = err?.message || String(err || '');
      if (/Extension context invalidated|context invalidated|receiving end does not exist/i.test(msg)) {
        return contextDeadMessage();
      }
      return msg || '操作失败';
    }

    function sendRuntime(message) {
      return new Promise((resolve, reject) => {
        if (!extensionAlive()) {
          reject(new Error(contextDeadMessage()));
          return;
        }
        try {
          // Some Chrome builds still return a Promise even with a callback; swallow it
          // so "Extension context invalidated" does not show as Uncaught (in promise).
          const maybePromise = chrome.runtime.sendMessage(message, (response) => {
            if (chrome.runtime.lastError) {
              reject(new Error(friendlyChromeError(chrome.runtime.lastError)));
              return;
            }
            if (response?.error) {
              reject(new Error(response.error));
              return;
            }
            resolve(response?.data);
          });
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.catch(() => {});
          }
        } catch (err) {
          reject(new Error(friendlyChromeError(err)));
        }
      });
    }

    async function refreshVaultStatus() {
      try {
        const data = await sendRuntime({ action: 'OBSIDIAN_VAULT_STATUS' });
        if (!vaultStatusEl) return;
        vaultStatusEl.textContent = data?.bound
          ? `Obsidian 库：已绑定「${data.name}」→ 写入 Youtux/`
          : 'Obsidian 库：未选择（先点「选择 Obsidian 文件夹」）';
        vaultStatusEl.classList.toggle('err', !data?.bound);
      } catch (err) {
        if (vaultStatusEl) {
          vaultStatusEl.textContent = extensionAlive()
            ? 'Obsidian 库：状态未知'
            : contextDeadMessage();
          vaultStatusEl.classList.toggle('err', true);
        }
      }
    }
    refreshVaultStatus();
    try {
      if (extensionAlive()) {
        chrome.storage.onChanged.addListener((changes, area) => {
          if (!extensionAlive()) return;
          if (area === 'local' && changes.youtuxVaultFolderName) refreshVaultStatus();
        });
      }
    } catch {
      /* context already dead */
    }

    let defaultSystemPrompt = '';

    async function fetchDefaultPrompt() {
      if (defaultSystemPrompt) return defaultSystemPrompt;
      try {
        const data = await sendRuntime({ action: 'DEEPSEEK_DEFAULT_PROMPT' });
        defaultSystemPrompt = typeof data?.prompt === 'string' ? data.prompt : '';
      } catch {
        defaultSystemPrompt = '';
      }
      return defaultSystemPrompt;
    }

    async function loadPromptEditor() {
      if (!deepseekPromptInput) return;
      const fallback = await fetchDefaultPrompt();
      safeStorageGet([DEEPSEEK_PROMPT_KEY], (result) => {
        const saved = result[DEEPSEEK_PROMPT_KEY];
        deepseekPromptInput.value =
          typeof saved === 'string' && saved.trim() ? saved : fallback;
      });
    }

    function savePromptEditor() {
      if (!extensionAlive()) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }
      const text = (deepseekPromptInput?.value || '').trim();
      if (!text || text === defaultSystemPrompt) {
        try {
          chrome.storage.local.remove(DEEPSEEK_PROMPT_KEY);
        } catch {
          /* ignore */
        }
        if (deepseekPromptInput && defaultSystemPrompt) {
          deepseekPromptInput.value = defaultSystemPrompt;
        }
        setNoteStatus(text ? '已用默认 Prompt' : '已清除自定义，将用内置默认');
        return;
      }
      if (!safeStorageSet({ [DEEPSEEK_PROMPT_KEY]: text })) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }
      setNoteStatus('Prompt 已保存到本机');
    }

    async function resetPromptEditor() {
      if (!extensionAlive()) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }
      const fallback = await fetchDefaultPrompt();
      if (deepseekPromptInput) deepseekPromptInput.value = fallback;
      try {
        chrome.storage.local.remove(DEEPSEEK_PROMPT_KEY);
      } catch {
        /* ignore */
      }
      setNoteStatus('已恢复内置默认 Prompt');
    }

    loadPromptEditor();

    if (adapter.platform === 'bilibili') {
      langSelect.style.display = 'none';
      biliTrackRow.style.display = 'flex';
    }

    /** Optional: only set when panel「录音」pauses video — never on input focus. */
    let pausedForCompose = false;

    function currentTime() {
      const v = adapter.getVideoEl();
      return v && Number.isFinite(v.currentTime) ? v.currentTime : 0;
    }

    function pauseForCompose() {
      if (!focusOn) return;
      const v = adapter.getVideoEl();
      if (!v) return;
      if (!v.paused) v.pause();
      pausedForCompose = true;
    }

    function resumeAfterCompose() {
      if (!pausedForCompose) return;
      pausedForCompose = false;
      const v = adapter.getVideoEl();
      v?.play?.().catch(() => {});
    }

    function seekTo(seconds) {
      const v = adapter.getVideoEl();
      if (!v) return;
      v.currentTime = Math.max(0, seconds);
      v.play?.().catch(() => {});
      pausedForCompose = false;
    }

    function persist() {
      const result = saveNotes(adapter.platform, videoKey, notes);
      if (!result.ok) {
        setNoteStatus('碎念未能保存！扩展可能已失效，请先复制 Markdown 再刷新页面', true);
        return;
      }
      if (result.via === 'local') {
        setNoteStatus('扩展存储不可用，已暂存到本页（请尽快复制 Markdown）', true);
      }
    }

    function setSubStatus(text, isErr = false) {
      if (!subStatus) return;
      subStatus.textContent = text || '';
      subStatus.classList.toggle('err', !!isErr);
      subStatus.classList.toggle('ok', !!text && !isErr);
    }

    function setNoteStatus(text, isErr = false) {
      if (!noteStatus) return;
      noteStatus.textContent = text || '';
      noteStatus.classList.toggle('err', !!isErr);
      noteStatus.classList.toggle('ok', !!text && !isErr);
      clearTimeout(noteStatusTimer);
      if (text) {
        noteStatusTimer = setTimeout(() => {
          noteStatus.textContent = '';
          noteStatus.classList.remove('err', 'ok');
        }, 2800);
      }
    }

    function showUndoToast(show) {
      undoToast.classList.toggle('show', !!show);
    }

    function noteDeepLink(tSeconds) {
      const t = Math.max(0, Math.floor(Number(tSeconds) || 0));
      if (adapter.platform === 'youtube' && videoKey) {
        return `https://www.youtube.com/watch?v=${encodeURIComponent(videoKey)}&t=${t}s`;
      }
      if (adapter.platform === 'bilibili' && videoKey) {
        const page = (() => {
          try {
            return Number(new URL(location.href).searchParams.get('p')) || 1;
          } catch {
            return 1;
          }
        })();
        const p = page > 1 ? `?p=${page}&t=${t}` : `?t=${t}`;
        return `https://www.bilibili.com/video/${encodeURIComponent(videoKey)}${p}`;
      }
      return location.href;
    }

    function buildMarkdown() {
      const title = pageTitle() || videoKey || '未命名视频';
      const sorted = [...notes].sort((a, b) => a.tSeconds - b.tSeconds);
      const lines = [
        `# ${title}`,
        '',
        `- 来源：${location.href}`,
        `- 平台：${adapter.platform}`,
        `- 导出：${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
        '',
        '## 碎念',
        '',
      ];
      if (!sorted.length) {
        lines.push('（暂无碎念）', '');
      } else {
        for (const n of sorted) {
          const stamp = formatSeconds(n.tSeconds);
          const link = noteDeepLink(n.tSeconds);
          const text = String(n.text || '').replace(/\n+/g, ' ').trim();
          lines.push(`- [${stamp}](${link}) ${text}`);
        }
        lines.push('');
      }
      return lines.join('\n');
    }

    function safeFilename(name) {
      return (name || 'youtux-notes')
        .replace(/[\\/:*?"<>|]+/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    }

    async function copyMarkdown() {
      const md = buildMarkdown();
      try {
        await navigator.clipboard.writeText(md);
        setNoteStatus(`已复制 ${notes.length} 条 Markdown`);
      } catch {
        setNoteStatus('复制失败：请检查剪贴板权限', true);
      }
    }

    function downloadMarkdown() {
      const md = buildMarkdown();
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeFilename(pageTitle() || videoKey || 'youtux')}.md`;
      a.click();
      URL.revokeObjectURL(url);
      setNoteStatus('已开始下载 .md');
    }

    function downloadCanvas() {
      const extras = window.__youtuxExtras;
      if (!extras?.buildCanvasFile) {
        setNoteStatus('Canvas 模块未加载', true);
        return;
      }
      const json = extras.buildCanvasFile({
        title: pageTitle() || videoKey || '未命名视频',
        sourceUrl: location.href,
        notes,
        formatSeconds,
      });
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeFilename(pageTitle() || videoKey || 'youtux')}.canvas`;
      a.click();
      URL.revokeObjectURL(url);
      setNoteStatus('已下载 .canvas（拖进 Obsidian）');
    }

    function contentForObsidian() {
      if (summaryMarkdown?.trim()) return summaryMarkdown;
      return buildMarkdown();
    }

    async function pickVaultFolder() {
      if (!extensionAlive()) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }
      setNoteStatus('请在弹出窗口里选择文件夹…');
      try {
        const data = await sendRuntime({ action: 'OBSIDIAN_PICK_FOLDER' });
        await refreshVaultStatus();
        setNoteStatus(data?.cleared ? '已清除绑定' : `已绑定「${data?.name || ''}」`);
      } catch (err) {
        setNoteStatus(friendlyChromeError(err) || '选择文件夹失败', true);
      }
    }

    async function clearVaultFolder() {
      if (!extensionAlive()) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }
      try {
        await sendRuntime({ action: 'OBSIDIAN_CLEAR_FOLDER' });
        await refreshVaultStatus();
        setNoteStatus('已清除 Obsidian 文件夹绑定');
      } catch (err) {
        setNoteStatus(friendlyChromeError(err) || '清除失败', true);
      }
    }

    async function writeObsidian() {
      if (!extensionAlive()) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }
      const base = safeFilename(pageTitle() || videoKey || 'youtux');
      const files = [
        {
          name: `${base}-碎念.md`,
          content: buildMarkdown(),
        },
      ];
      if (summaryMarkdown?.trim()) {
        files.push({
          name: `${base}-整理.md`,
          content: summaryMarkdown,
        });
      }
      setNoteStatus(
        summaryMarkdown?.trim()
          ? '正在写入碎念 + 整理稿…'
          : '正在写入碎念（尚无 DeepSeek 整理稿）…',
      );
      try {
        const data = await sendRuntime({ action: 'OBSIDIAN_WRITE_FOLDER', files });
        const list = (data?.written || []).join('、');
        setNoteStatus(list ? `已写入：${list}` : '写入完成');
        if (!summaryMarkdown?.trim()) {
          setTimeout(() => setNoteStatus('提示：先「DeepSeek 整理」再写入，会多一个整理.md'), 2800);
        }
      } catch (err) {
        setNoteStatus(friendlyChromeError(err) || '写入失败（先选择 Obsidian 文件夹）', true);
      }
    }

    async function toggleRecording() {
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.stop();
        return;
      }
      try {
        pauseForCompose();
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recChunks = [];
        const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
        mediaRecorder = new MediaRecorder(stream, { mimeType: mime });
        mediaRecorder.ondataavailable = (e) => {
          if (e.data?.size) recChunks.push(e.data);
        };
        mediaRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          pendingAudioBlob = new Blob(recChunks, { type: mime });
          mediaRecorder = null;
          if (recBtn) {
            recBtn.textContent = '已录·待记下';
            recBtn.classList.add('rec-on');
          }
          setNoteStatus('原声已录，Enter / 记下后会绑到这条碎念');
        };
        mediaRecorder.start();
        if (recBtn) {
          recBtn.textContent = '停止录音';
          recBtn.classList.add('rec-on');
        }
        setNoteStatus('录音中…再点一次停止');
      } catch (err) {
        setNoteStatus(err.message || '无法使用麦克风', true);
      }
    }

    async function playNoteAudio(id) {
      try {
        playingAudio?.pause?.();
        const blob = await window.__youtuxExtras?.getAudio?.(id);
        if (!blob) {
          setNoteStatus('没有找到原声', true);
          return;
        }
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        playingAudio = audio;
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
        const note = notes.find((n) => n.id === id);
        if (note) seekTo(note.tSeconds);
      } catch (err) {
        setNoteStatus(err.message || '播放失败', true);
      }
    }

    function openSummary(md) {
      summaryMarkdown = md || '';
      if (summaryMd) summaryMd.value = summaryMarkdown;
      summaryModal?.classList.add('show');
    }

    function closeSummary() {
      summaryModal?.classList.remove('show');
    }

    function sendDeepSeek(apiKey, input) {
      return sendRuntime({ action: 'DEEPSEEK_SUMMARIZE', apiKey, input }).then(
        (data) => data?.markdown || '',
      );
    }

    async function runDeepSeek() {
      if (summarizing) return;
      if (!extensionAlive()) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }
      const apiKey = (deepseekKeyInput?.value || '').trim();
      if (!apiKey) {
        setNoteStatus('请先填写 DeepSeek API key', true);
        deepseekKeyInput?.focus();
        return;
      }
      if (!safeStorageSet({ [DEEPSEEK_KEY]: apiKey })) {
        setNoteStatus(contextDeadMessage(), true);
        return;
      }

      const sorted = [...notes].sort((a, b) => a.tSeconds - b.tSeconds);
      const notesText = sorted.length
        ? sorted.map((n) => `[${formatSeconds(n.tSeconds)}] ${n.text}`).join('\n')
        : '（没有记录笔记）';
      const transcriptText = segments.length
        ? segments.map((s) => `[${formatSeconds(s.startSeconds)}] ${s.text}`).join('\n')
        : '（未获取到字幕原文）';

      summarizing = true;
      if (deepseekBtn) {
        deepseekBtn.disabled = true;
        deepseekBtn.textContent = '整理中…';
      }
      setNoteStatus('DeepSeek 整理中，请稍候…');

      try {
        const customPrompt = (deepseekPromptInput?.value || '').trim();
        // Persist latest prompt when summarizing so users don't forget「保存」.
        if (customPrompt && customPrompt !== defaultSystemPrompt) {
          safeStorageSet({ [DEEPSEEK_PROMPT_KEY]: customPrompt });
        }
        const markdown = await sendDeepSeek(apiKey, {
          videoId: videoKey || 'unknown',
          title: pageTitle() || videoKey || '未命名视频',
          platform: adapter.platform,
          sourceUrl: location.href,
          transcript: transcriptText,
          notes: notesText,
          systemPrompt: customPrompt || undefined,
        });
        openSummary(markdown);
        setNoteStatus('整理完成');
      } catch (err) {
        setNoteStatus(friendlyChromeError(err) || 'DeepSeek 整理失败', true);
      } finally {
        summarizing = false;
        if (deepseekBtn) {
          deepseekBtn.disabled = false;
          deepseekBtn.textContent = 'DeepSeek 整理';
        }
      }
    }

    async function copySummary() {
      if (!summaryMarkdown) return;
      try {
        await navigator.clipboard.writeText(summaryMarkdown);
        setNoteStatus('已复制整理稿');
      } catch {
        setNoteStatus('复制失败', true);
      }
    }

    function downloadSummary() {
      if (!summaryMarkdown) return;
      const blob = new Blob([summaryMarkdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeFilename(videoKey || pageTitle() || 'youtux')}-obsidian.md`;
      a.click();
      URL.revokeObjectURL(url);
      setNoteStatus('已下载整理稿');
    }

    function renderNotes() {
      if (!notes.length) {
        notesList.innerHTML =
          '<div class="empty">还没有碎念。<br/>Typeless 转写后点「粘贴记下」，或直接打字。</div>';
        return;
      }
      const sorted = [...notes].sort((a, b) => a.tSeconds - b.tSeconds);
      notesList.innerHTML = sorted
        .map((n) => {
          if (n.id === editingId) {
            return `
        <div class="note editing" data-id="${n.id}">
          <div class="edit-box">
            <div class="row">
              <button class="mini" type="button" data-edit-nudge="-5" title="-5 秒">−5</button>
              <button class="mini" type="button" data-edit-nudge="-1" title="-1 秒">−1</button>
              <input class="edit-time" type="text" data-role="edit-time" value="${formatSeconds(n.tSeconds)}" title="mm:ss 或 mm:ss.t" />
              <button class="mini" type="button" data-edit-nudge="1" title="+1 秒">+1</button>
              <button class="mini" type="button" data-edit-nudge="5" title="+5 秒">+5</button>
              <button class="ghost" type="button" data-edit-now title="设为当前播放进度">此刻</button>
            </div>
            <textarea data-role="edit-text"></textarea>
            <div class="row">
              <button class="ghost" type="button" data-edit-cancel>取消</button>
              <button class="primary" type="button" data-edit-save>保存</button>
            </div>
          </div>
        </div>`;
          }
          return `
        <div class="note" data-id="${n.id}">
          <div class="time-col">
            <button class="stamp" type="button" data-seek="${n.tSeconds}" title="跳转到此时刻">${formatSeconds(n.tSeconds)}</button>
            <div class="nudge-row">
              <button class="mini" type="button" data-nudge="${n.id}" data-delta="-5" title="-5 秒">−</button>
              <button class="mini" type="button" data-nudge="${n.id}" data-delta="5" title="+5 秒">+</button>
            </div>
          </div>
          <div class="body" data-edit="${n.id}" title="点击编辑"></div>
          <div class="actions">
            ${n.hasAudio ? `<button class="icon-btn play" type="button" data-play="${n.id}" title="播放碎念原声">▶</button>` : ''}
            <button class="icon-btn" type="button" data-edit="${n.id}" title="编辑">✎</button>
            <button class="icon-btn danger" type="button" data-del="${n.id}" title="删除">×</button>
          </div>
        </div>`;
        })
        .join('');

      [...notesList.querySelectorAll('.note')].forEach((el) => {
        const id = el.dataset.id;
        const note = notes.find((n) => n.id === id);
        if (!note) return;
        if (id === editingId) {
          const ta = el.querySelector('[data-role="edit-text"]');
          if (ta) {
            ta.value = note.text;
            ta.focus();
            ta.setSelectionRange(ta.value.length, ta.value.length);
          }
        } else {
          const body = el.querySelector('.body');
          if (body) body.textContent = note.text;
        }
      });
    }

    function renderSubs() {
      if (!segments.length) {
        subsList.innerHTML =
          '<div class="empty">尚未加载字幕。<br/>点「加载字幕」，或粘贴字幕文本 / JSON。</div>';
        return;
      }
      subsList.innerHTML = segments
        .map(
          (s, i) => `
        <div class="seg">
          <button class="stamp" type="button" data-seek="${s.startSeconds}">${formatSeconds(s.startSeconds)}</button>
          <div class="body" data-i="${i}"></div>
          <span></span>
        </div>`,
        )
        .join('');
      [...subsList.querySelectorAll('.seg .body')].forEach((el) => {
        el.textContent = segments[Number(el.dataset.i)].text;
      });
    }

    async function addNote(text) {
      const trimmed = (text || '').trim();
      if (!trimmed) return;
      const note = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        text: trimmed,
        tSeconds: currentTime(),
        createdAt: Date.now(),
        hasAudio: false,
      };
      if (pendingAudioBlob && window.__youtuxExtras?.putAudio) {
        try {
          await window.__youtuxExtras.putAudio(note.id, pendingAudioBlob);
          note.hasAudio = true;
        } catch (err) {
          setNoteStatus(err.message || '音频保存失败', true);
        }
        pendingAudioBlob = null;
        if (recBtn) {
          recBtn.textContent = '录音';
          recBtn.classList.remove('rec-on');
        }
      }
      notes = [note, ...notes];
      persist();
      renderNotes();
    }

    function updateNote(id, patch) {
      const idx = notes.findIndex((n) => n.id === id);
      if (idx < 0) return;
      notes[idx] = { ...notes[idx], ...patch };
      persist();
      renderNotes();
    }

    function nudgeNote(id, delta) {
      const note = notes.find((n) => n.id === id);
      if (!note) return;
      updateNote(id, { tSeconds: Math.max(0, note.tSeconds + delta) });
    }

    function parseTimeInput(raw) {
      const text = String(raw || '').trim();
      const m = text.match(/^(\d+):(\d{1,2})(?:\.(\d))?$/);
      if (!m) return null;
      const mins = Number(m[1]);
      const secs = Number(m[2]);
      const tenths = m[3] != null ? Number(m[3]) : 0;
      if (!Number.isFinite(mins) || secs >= 60) return null;
      return mins * 60 + secs + tenths / 10;
    }

    function deleteNote(id) {
      const note = notes.find((n) => n.id === id);
      if (!note) return;
      lastDeleted = { ...note };
      notes = notes.filter((n) => n.id !== id);
      if (editingId === id) editingId = null;
      persist();
      renderNotes();
      if (note.hasAudio) window.__youtuxExtras?.deleteAudio?.(id).catch(() => {});
      showUndoToast(true);
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => {
        lastDeleted = null;
        showUndoToast(false);
      }, 8000);
    }

    function undoDelete() {
      if (!lastDeleted) return;
      notes = [lastDeleted, ...notes.filter((n) => n.id !== lastDeleted.id)];
      lastDeleted = null;
      showUndoToast(false);
      clearTimeout(undoTimer);
      persist();
      renderNotes();
      setNoteStatus('已撤销删除（原声音频若已清需重录）');
    }

    function startEdit(id) {
      editingId = id;
      renderNotes();
    }

    function cancelEdit() {
      editingId = null;
      renderNotes();
    }

    function saveEdit(root) {
      if (!editingId || !root) return;
      const ta = root.querySelector('[data-role="edit-text"]');
      const timeInput = root.querySelector('[data-role="edit-time"]');
      const text = (ta?.value || '').trim();
      if (!text) {
        setNoteStatus('内容不能为空', true);
        return;
      }
      let tSeconds = notes.find((n) => n.id === editingId)?.tSeconds ?? 0;
      if (timeInput) {
        const parsed = parseTimeInput(timeInput.value);
        if (parsed == null) {
          setNoteStatus('时间格式用 mm:ss 或 mm:ss.t', true);
          return;
        }
        tSeconds = parsed;
      }
      updateNote(editingId, { text, tSeconds });
      editingId = null;
      renderNotes();
      setNoteStatus('已保存');
    }

    async function refreshContext() {
      videoKey = adapter.getVideoId() || '';
      editingId = null;
      notes = await loadNotes(adapter.platform, videoKey);
      renderNotes();
      renderSubs();
      if (adapter.platform === 'bilibili' && adapter.listSubtitleTracks) {
        try {
          const tracks = await adapter.listSubtitleTracks();
          biliTrack.innerHTML = tracks.length
            ? tracks.map((t, i) => `<option value="${i}">${t.label}</option>`).join('')
            : '<option value="">无字幕（可粘贴 JSON）</option>';
          biliTrack._tracks = tracks;
        } catch (err) {
          biliTrack.innerHTML = '<option value="">字幕列表失败</option>';
          setSubStatus(err.message || '字幕列表失败', true);
        }
      }
    }

    function parseManualTranscript(raw) {
      const text = (raw || '').trim();
      if (!text) throw new Error('内容为空');
      if (text.startsWith('{')) {
        const data = JSON.parse(text);
        if (!Array.isArray(data.body)) throw new Error('不是有效的 Bilibili 字幕 JSON');
        return data.body
          .map((item) => ({
            startSeconds: item.from,
            text: String(item.content || '').trim(),
          }))
          .filter((s) => s.text);
      }
      const segmentsOut = [];
      const re = /^\[(\d+):(\d{2}(?:\.\d+)?)\]\s*(.*)$/;
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (
          !trimmed ||
          trimmed.startsWith('#') ||
          trimmed.startsWith('Source') ||
          trimmed.startsWith('Language')
        ) {
          continue;
        }
        const m = trimmed.match(re);
        if (m) {
          segmentsOut.push({
            startSeconds: Number(m[1]) * 60 + Number(m[2]),
            text: m[3].trim(),
          });
        } else if (segmentsOut.length) {
          segmentsOut[segmentsOut.length - 1].text += ` ${trimmed}`;
        }
      }
      if (!segmentsOut.length) throw new Error('无法解析：请用 [分:秒] 文本或 B站字幕 JSON');
      return segmentsOut;
    }

    async function loadSubs() {
      setSubStatus('加载中…');
      try {
        if (adapter.platform === 'bilibili') {
          const tracks = biliTrack._tracks || [];
          const idx = Number(biliTrack.value);
          if (!tracks[idx]) throw new Error('没有可选字幕轨，请粘贴 JSON 或确认已登录 B 站');
          segments = await tracks[idx].load();
        } else {
          segments = await adapter.loadTranscript(langSelect.value || 'auto');
        }
        setSubStatus(`已加载 ${segments.length} 条字幕`);
        renderSubs();
        switchTab('subs');
      } catch (err) {
        setSubStatus(err.message || '加载失败', true);
      }
    }

    function switchTab(name) {
      activeTab = name;
      shadow.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
      shadow.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === name));
    }

    function commitDraft() {
      const text = draft.value;
      Promise.resolve(addNote(text)).then(() => {
        draft.value = '';
        resumeAfterCompose();
      });
    }

    function isEditableEl(el) {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || el.isContentEditable;
    }

    function syncBlockKeysFlag() {
      // Used by hotkey-guard / host marker: panel has an editable focused.
      if (focusOn && shadow.activeElement && isEditableEl(shadow.activeElement)) {
        rootHost.dataset.youtuxBlockKeys = '1';
      } else {
        delete rootHost.dataset.youtuxBlockKeys;
      }
    }
    shadow.addEventListener('focusin', syncBlockKeysFlag);
    shadow.addEventListener('focusout', () => {
      queueMicrotask(syncBlockKeysFlag);
    });

    // Block page hotkeys from bubbling out of the panel (after the input handled them).
    // Do NOT capture-stop on window — that broke Enter-to-commit.
    const stopBubbleToPage = (e) => {
      e.stopPropagation();
    };
    for (const type of ['keydown', 'keyup', 'keypress']) {
      shadow.addEventListener(type, stopBubbleToPage);
      rootHost.addEventListener(type, stopBubbleToPage);
    }

    // Enter commit: MAIN-world guard dispatches this (and local keydown as backup).
    draft.addEventListener('youtux-commit-draft', () => {
      commitDraft();
    });
    draft.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        commitDraft();
      }
    });

    shadow.querySelector('[data-action="exit"]').addEventListener('click', () => api.setFocus(false));
    shadow.querySelector('[data-action="add"]').addEventListener('click', () => commitDraft());
    shadow.querySelector('[data-action="paste-note"]').addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        await addNote(text);
        resumeAfterCompose();
      } catch {
        setSubStatus('无法读剪贴板，请手动粘贴到输入框', true);
        switchTab('notes');
      }
    });
    shadow.querySelector('[data-action="copy-md"]').addEventListener('click', () => copyMarkdown());
    shadow.querySelector('[data-action="download-md"]').addEventListener('click', () => downloadMarkdown());
    shadow.querySelector('[data-action="download-canvas"]').addEventListener('click', () => downloadCanvas());
    const swallow = (p) => {
      if (p && typeof p.then === 'function') p.catch(() => {});
    };
    shadow.querySelector('[data-action="pick-vault"]').addEventListener('click', () => swallow(pickVaultFolder()));
    shadow.querySelector('[data-action="clear-vault"]').addEventListener('click', () => swallow(clearVaultFolder()));
    shadow.querySelector('[data-action="write-obsidian"]').addEventListener('click', () => swallow(writeObsidian()));
    shadow.querySelector('[data-action="toggle-rec"]').addEventListener('click', () => swallow(toggleRecording()));
    shadow.querySelector('[data-action="deepseek"]').addEventListener('click', () => swallow(runDeepSeek()));
    shadow.querySelector('[data-action="save-prompt"]').addEventListener('click', () => savePromptEditor());
    shadow.querySelector('[data-action="reset-prompt"]').addEventListener('click', () => swallow(resetPromptEditor()));
    shadow.querySelector('[data-action="undo-del"]').addEventListener('click', () => undoDelete());
    shadow.querySelector('[data-action="copy-summary"]').addEventListener('click', () => swallow(copySummary()));
    shadow.querySelector('[data-action="download-summary"]').addEventListener('click', () => downloadSummary());
    shadow.querySelector('[data-action="write-summary-obsidian"]').addEventListener('click', () => swallow(writeObsidian()));
    shadow.querySelector('[data-action="close-summary"]').addEventListener('click', () => closeSummary());
    shadow.querySelector('[data-action="close-summary-2"]').addEventListener('click', () => closeSummary());
    shadow.querySelector('[data-action="load-subs"]').addEventListener('click', () => loadSubs());
    shadow.querySelector('[data-action="parse-manual"]').addEventListener('click', () => {
      try {
        segments = parseManualTranscript(manualSub.value);
        setSubStatus(`已解析 ${segments.length} 条`);
        renderSubs();
        switchTab('subs');
      } catch (err) {
        setSubStatus(err.message || '解析失败', true);
      }
    });

    draft.addEventListener('focus', () => {
      // Focusing the box alone must NOT pause — only Typeless ⌘M / 录音 does.
      syncBlockKeysFlag();
    });
    draft.addEventListener('blur', () => {
      queueMicrotask(syncBlockKeysFlag);
    });

    shadow.querySelectorAll('.tab').forEach((t) =>
      t.addEventListener('click', () => switchTab(t.dataset.tab)),
    );

    notesList.addEventListener('click', (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;

      if (t.dataset.seek != null) {
        seekTo(Number(t.dataset.seek));
        return;
      }
      if (t.dataset.nudge && t.dataset.delta != null) {
        nudgeNote(t.dataset.nudge, Number(t.dataset.delta));
        return;
      }
      if (t.dataset.del) {
        deleteNote(t.dataset.del);
        return;
      }
      if (t.dataset.play) {
        playNoteAudio(t.dataset.play);
        return;
      }
      if (t.dataset.edit) {
        startEdit(t.dataset.edit);
        return;
      }

      const editRoot = t.closest('.note.editing');
      if (editRoot) {
        if (t.dataset.editCancel != null) {
          cancelEdit();
          return;
        }
        if (t.dataset.editSave != null) {
          saveEdit(editRoot);
          return;
        }
        if (t.dataset.editNow != null) {
          const input = editRoot.querySelector('[data-role="edit-time"]');
          if (input) input.value = formatSeconds(currentTime());
          return;
        }
        if (t.dataset.editNudge != null) {
          const input = editRoot.querySelector('[data-role="edit-time"]');
          if (!input) return;
          const cur = parseTimeInput(input.value);
          if (cur == null) {
            setNoteStatus('时间格式用 mm:ss 或 mm:ss.t', true);
            return;
          }
          input.value = formatSeconds(Math.max(0, cur + Number(t.dataset.editNudge)));
        }
      }
    });

    notesList.addEventListener('keydown', (e) => {
      if (!(e.target instanceof HTMLTextAreaElement)) return;
      if (!e.target.matches('[data-role="edit-text"]')) return;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        saveEdit(e.target.closest('.note.editing'));
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelEdit();
      }
    });

    subsList.addEventListener('click', (e) => {
      const t = e.target;
      if (t instanceof HTMLElement && t.dataset.seek != null) seekTo(Number(t.dataset.seek));
    });

    setInterval(() => {
      if (!focusOn) return;
      const badge = shadow.querySelector('[data-role="live-time"]');
      if (badge) badge.textContent = formatSeconds(currentTime());
    }, 250);

    const api = {
      setFocus(on) {
        focusOn = on;
        document.documentElement.classList.toggle('youtux-focus', on);
        if (!on) {
          pausedForCompose = false;
          editingId = null;
          delete rootHost.dataset.youtuxBlockKeys;
        }
        if (on) refreshContext();
        syncBlockKeysFlag();
        adapter.onFocusChange?.(on);
      },
      toggle() {
        api.setFocus(!focusOn);
      },
      get focusOn() {
        return focusOn;
      },
      refreshContext,
    };

    return api;
  }

  window.__youtuxPanelFactory = { createPanel, PANEL_WIDTH };
})();
