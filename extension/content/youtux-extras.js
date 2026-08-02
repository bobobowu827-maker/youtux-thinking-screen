/**
 * Shared helpers: IndexedDB audio + Obsidian Canvas JSON.
 * Loaded before thinking-panel.js
 */
(() => {
  if (window.__youtuxExtras) return;

  const DB_NAME = 'youtux-audio';
  const STORE = 'clips';
  const DB_VERSION = 1;

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    });
  }

  async function putAudio(noteId, blob) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(blob, noteId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getAudio(noteId) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(noteId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteAudio(noteId) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(noteId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /**
   * Obsidian Canvas 1.0-ish JSON: video hub + note cards along a timeline.
   */
  function buildCanvasFile({ title, sourceUrl, notes, formatSeconds }) {
    const sorted = [...(notes || [])].sort((a, b) => a.tSeconds - b.tSeconds);
    const nodes = [];
    const edges = [];
    const hubId = uid();
    nodes.push({
      id: hubId,
      type: 'text',
      text: `## ${title || '视频'}\n\n[打开视频](${sourceUrl || ''})`,
      x: 0,
      y: 0,
      width: 320,
      height: 140,
      color: '4',
    });

    const colW = 280;
    const gapX = 40;
    const gapY = 24;
    let y = 200;
    sorted.forEach((n, i) => {
      const id = uid();
      const stamp = formatSeconds ? formatSeconds(n.tSeconds) : String(n.tSeconds);
      const body = String(n.text || '').slice(0, 1200);
      nodes.push({
        id,
        type: 'text',
        text: `**${stamp}**\n\n${body}`,
        x: (i % 3) * (colW + gapX),
        y,
        width: colW,
        height: Math.min(220, 80 + Math.ceil(body.length / 40) * 18),
        color: '6',
      });
      edges.push({
        id: uid(),
        fromNode: hubId,
        fromSide: 'bottom',
        toNode: id,
        toSide: 'top',
      });
      if (i % 3 === 2) y += 260 + gapY;
    });

    return JSON.stringify({ nodes, edges }, null, 2);
  }

  window.__youtuxExtras = {
    putAudio,
    getAudio,
    deleteAudio,
    buildCanvasFile,
  };
})();
