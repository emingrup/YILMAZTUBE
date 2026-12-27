export type NavDirection = 'up' | 'down' | 'left' | 'right';

const MIC_KEY_NAMES = new Set([
  'Microphone',
  'VoiceCommand',
  'LaunchAssistant',
  'Assistant',
  'AudioRecord',
  'BrowserSearch',
  'Search',
  'F2',
  'F4',
  'MediaRecord',
]);

// Android TV / Smart TV remote hardware keyCodes for Voice / Search / Assistant / Record
const MIC_KEY_CODES = new Set([84, 113, 115, 130, 132, 134, 219, 231]);

export function isRemoteMicrophoneEvent(e: KeyboardEvent, isTyping: boolean): boolean {
  if (MIC_KEY_NAMES.has(e.key) || MIC_KEY_CODES.has(e.keyCode)) {
    return true;
  }
  if (!isTyping && (e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    return true;
  }
  return false;
}

function getFocusableElements(scopeSelector?: string): HTMLElement[] {
  const root: ParentNode =
    (scopeSelector ? document.querySelector(scopeSelector) : null) || document;
  const nodes = Array.from(
    root.querySelectorAll<HTMLElement>('[data-tv-focusable="true"]')
  );
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  });
}

export function moveSpatialFocus(direction: NavDirection, scopeSelector?: string): boolean {
  const candidates = getFocusableElements(scopeSelector);
  if (candidates.length === 0) return false;

  const active = document.activeElement as HTMLElement | null;
  const current = active && candidates.includes(active) ? active : null;

  if (!current) {
    candidates[0].focus();
    candidates[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }

  const curRect = current.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  let bestEl: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;

    const dx = tx - cx;
    const dy = ty - cy;

    let valid = false;
    let primary = 0;
    let secondary = 0;

    if (direction === 'right') {
      valid = dx > 8;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (direction === 'left') {
      valid = dx < -8;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (direction === 'down') {
      valid = dy > 8;
      primary = dy;
      secondary = Math.abs(dx);
    } else if (direction === 'up') {
      valid = dy < -8;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    if (!valid) continue;

    // Penalize cross-axis misalignment so rows/columns feel natural on a TV D-pad
    const score = primary + secondary * 2.6;
    if (score < bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }

  if (bestEl) {
    bestEl.focus();
    bestEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    return true;
  }

  return false;
}
