/**
 * Parse "M+I" time controls (minutes + increment seconds), e.g. 10+0, 3+2, 15+10.
 * @param {unknown} raw
 * @returns {{ initialMs: number; incrementMs: number; label: string } | null}
 */
export function parseTimeControl(raw) {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(\d+)\s*\+\s*(\d+)$/);
  if (!m) return null;
  const minutes = parseInt(m[1], 10);
  const incSec = parseInt(m[2], 10);
  if (minutes < 1 || minutes > 180 || incSec < 0 || incSec > 180) return null;
  return {
    initialMs: minutes * 60 * 1000,
    incrementMs: incSec * 1000,
    label: `${minutes}+${incSec}`,
  };
}

export const DEFAULT_TIME_CONTROL = { initialMs: 10 * 60 * 1000, incrementMs: 0, label: '10+0' };
