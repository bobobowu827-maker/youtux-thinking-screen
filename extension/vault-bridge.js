import {
  saveDirectoryHandle,
  loadDirectoryHandle,
  ensureReadWritePermission,
  writeFilesToVault,
  clearDirectoryHandle,
} from './vault-idb.js';

const params = new URLSearchParams(location.search);
const action = params.get('action') || 'pick';
const requestId = params.get('requestId') || '';

const desc = document.getElementById('desc');
const primary = document.getElementById('primary');
const closeBtn = document.getElementById('closeBtn');
const statusEl = document.getElementById('status');

/** Keep files in memory so retry click still works after a failed auto-write. */
let pendingFiles = null;
let writing = false;

function setStatus(text, isErr = false) {
  statusEl.textContent = text || '';
  statusEl.classList.toggle('err', !!isErr);
}

function notify(type, payload) {
  chrome.runtime.sendMessage({ type, requestId, ...payload });
}

async function pickFolder() {
  setStatus('请在系统对话框里选择 Obsidian 库文件夹…');
  const handle = await showDirectoryPicker({ mode: 'readwrite' });
  const ok = await ensureReadWritePermission(handle);
  if (!ok) throw new Error('未获得写入权限');
  await saveDirectoryHandle(handle);
  await chrome.storage.local.set({ youtuxVaultFolderName: handle.name });
  setStatus(`已绑定「${handle.name}」。之后写入都会放进该目录下的 Youtux/`);
  notify('VAULT_PICK_RESULT', { data: { name: handle.name } });
  setTimeout(() => window.close(), 900);
}

async function loadPendingFiles() {
  if (pendingFiles?.length) return pendingFiles;
  const { youtuxPendingVaultWrite } = await chrome.storage.session.get('youtuxPendingVaultWrite');
  pendingFiles = youtuxPendingVaultWrite?.files || null;
  return pendingFiles;
}

/**
 * @param {{ allowRequestPermission: boolean }} opts
 * allowRequestPermission must be true only inside a click handler.
 */
async function writePending({ allowRequestPermission }) {
  if (writing) return;
  writing = true;
  primary.disabled = true;
  try {
    const files = await loadPendingFiles();
    if (!files?.length) throw new Error('没有待写入内容');

    const handle = await loadDirectoryHandle();
    if (!handle) throw new Error('尚未选择文件夹，请先点「选择 Obsidian 文件夹」');

    let perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      if (!allowRequestPermission) {
        const err = new Error('NEED_USER_GESTURE');
        err.code = 'NEED_USER_GESTURE';
        throw err;
      }
      setStatus('请在提示中允许访问该文件夹…');
      perm = await handle.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') throw new Error('文件夹权限被拒绝，请重新选择文件夹');

    setStatus('正在写入…');
    const written = await writeFilesToVault(handle, files, 'Youtux');
    await chrome.storage.session.remove('youtuxPendingVaultWrite');
    pendingFiles = null;
    setStatus(`已写入：${written.join('、')}`);
    notify('VAULT_WRITE_RESULT', { data: { written } });
    setTimeout(() => window.close(), 900);
  } finally {
    writing = false;
    primary.disabled = false;
  }
}

closeBtn.addEventListener('click', () => {
  if (action === 'write') {
    notify('VAULT_WRITE_RESULT', { error: '已取消写入' });
  }
  window.close();
});

if (action === 'write') {
  desc.textContent = '将写入已绑定库下的 Youtux/ 文件夹。若浏览器要求授权，请点下方按钮。';
  primary.textContent = '开始写入';
  primary.addEventListener('click', () => {
    writePending({ allowRequestPermission: true }).catch((err) => {
      setStatus(err.message || '写入失败', true);
      notify('VAULT_WRITE_RESULT', { error: err.message || '写入失败' });
    });
  });

  // Auto-write only when permission is already granted (no requestPermission).
  loadPendingFiles()
    .then(async (files) => {
      if (!files?.length) {
        setStatus('没有待写入内容', true);
        return;
      }
      const handle = await loadDirectoryHandle();
      if (!handle) {
        setStatus('尚未选择文件夹，请先在思考屏点「选择 Obsidian 文件夹」', true);
        return;
      }
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        setStatus('权限有效，正在写入…');
        await writePending({ allowRequestPermission: false });
      } else {
        setStatus('请点击「开始写入」（浏览器要求用点击来确认文件夹权限）');
      }
    })
    .catch((err) => {
      if (err?.code === 'NEED_USER_GESTURE') {
        setStatus('请点击「开始写入」（浏览器要求用点击来确认文件夹权限）');
        return;
      }
      setStatus(err.message || '准备写入失败', true);
    });
} else if (action === 'clear') {
  desc.textContent = '清除已绑定的文件夹记录。';
  primary.textContent = '清除绑定';
  primary.addEventListener('click', async () => {
    await clearDirectoryHandle();
    await chrome.storage.local.remove('youtuxVaultFolderName');
    setStatus('已清除');
    notify('VAULT_PICK_RESULT', { data: { name: '', cleared: true } });
    setTimeout(() => window.close(), 600);
  });
} else {
  primary.addEventListener('click', () => {
    pickFolder().catch((err) => {
      const msg = err?.name === 'AbortError' ? '已取消选择' : err.message || '选择失败';
      setStatus(msg, true);
      notify('VAULT_PICK_RESULT', { error: msg });
    });
  });
}
