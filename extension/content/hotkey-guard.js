/**
 * MAIN-world: while typing in the thinking panel, keep YouTube/Bilibili
 * single-key hotkeys from firing. Never swallow Enter / editing keys.
 *
 * Enter on the draft is handled here (prevent newline + notify panel to commit),
 * because stopImmediatePropagation would otherwise block the isolated-world listener.
 */
(() => {
  if (window.__youtuxHotkeyGuard) return;
  window.__youtuxHotkeyGuard = true;

  function panelHost() {
    return document.getElementById('youtux-thinking-root');
  }

  function activeInPanel() {
    const host = panelHost();
    if (!host?.shadowRoot) return null;
    return host.shadowRoot.activeElement || null;
  }

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || el.isContentEditable;
  }

  /** Keys that must reach the panel / browser for normal typing & commit. */
  function isEditingKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return true;
    const k = e.key;
    if (k === 'Enter' || k === 'Escape' || k === 'Backspace' || k === 'Delete') return true;
    if (k === 'Tab' || k === 'Home' || k === 'End' || k === 'PageUp' || k === 'PageDown') return true;
    if (k.startsWith('Arrow')) return true;
    if (k === 'Process' || e.isComposing) return true;
    return false;
  }

  const onKeydown = (e) => {
    if (!document.documentElement.classList.contains('youtux-focus')) return;
    const ae = activeInPanel();
    if (!isEditable(ae)) return;

    // Commit draft on Enter (Shift+Enter = newline).
    if (ae.matches?.('[data-role="draft"]') && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      ae.dispatchEvent(new CustomEvent('youtux-commit-draft', { bubbles: true, composed: true }));
      return;
    }

    // Let normal typing / IME / shortcuts through; only block bare media hotkeys.
    if (isEditingKey(e)) return;

    // Bare letter/number/space etc. still need to reach the textarea — do NOT
    // stopImmediatePropagation here (that kills typing). Stop page handlers via
    // stopping propagation after the event is tagged; use bubble isolation in panel.
    // For capture-phase YouTube: mark and stop only propagation to siblings after us
    // without preventing target — not possible mid-capture. Rely on panel bubble stop.
  };

  window.addEventListener('keydown', onKeydown, true);
})();
