export function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  const wholeSecs = Math.floor(secs);
  const tenths = Math.floor((secs - wholeSecs) * 10);
  return `${mins.toString().padStart(2, '0')}:${wholeSecs.toString().padStart(2, '0')}.${tenths}`;
}

export function parseTimeString(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  // Supports "SS.s", "SS", "M:SS.s", "MM:SS.s"
  const match = trimmed.match(/^(?:(\d+):)?(\d{1,2}(?:\.\d+)?)$/);
  if (!match) return null;
  const mins = Number(match[1] || 0);
  const secs = Number(match[2]);
  if (Number.isNaN(secs) || secs >= 60) return null;
  return mins * 60 + secs;
}

export function parseTimestampParam(url: string): number | null {
  try {
    const parsed = new URL(url);
    const t = parsed.searchParams.get('t');
    if (!t) return null;
    // Handles "123" or "1m23s"
    const numeric = Number(t);
    if (!Number.isNaN(numeric)) return numeric;
    const match = t.match(/^(?:(\d+)m)?(?:(\d+)s)?$/);
    if (match) {
      const m = Number(match[1] || 0);
      const s = Number(match[2] || 0);
      return m * 60 + s;
    }
    return null;
  } catch {
    return null;
  }
}
