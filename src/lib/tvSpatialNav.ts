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
// Exclude 84 because browsers also report it as the legacy keyCode for the T character.
const MIC_KEY_CODES = new Set([113, 115, 130, 132, 134, 219, 231]);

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

  if (scopeSelector?.includes('nv-sidebar') && (direction === 'up' || direction === 'down')) {
    const focusSidebarElement = (el: HTMLElement) => {
      el.focus();
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      return true;
    };

    if (current.matches('.nv-subbtn')) {
      const submenu = current.closest('.nv-submenu');
      const siblings = submenu
        ? Array.from(submenu.querySelectorAll<HTMLElement>('.nv-subbtn')).filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          })
        : [];
      const index = siblings.indexOf(current);
      const adjacent = siblings[index + (direction === 'down' ? 1 : -1)];
      if (adjacent) return focusSidebarElement(adjacent);

      if (direction === 'down') {
        const menuCards = candidates.filter((el) => el.matches('.nv-menu-card'));
        const nextCard = menuCards
          .map((el) => ({
            el,
            rect: el.getBoundingClientRect(),
          }))
          .filter(({ rect }) => rect.top > curRect.bottom - 2)
          .sort((a, b) => a.rect.top - b.rect.top)[0]?.el;
        if (nextCard) return focusSidebarElement(nextCard);
      } else {
        const container = current.closest('.nv-submenu')?.previousElementSibling;
        if (container instanceof HTMLElement) {
          const card = container.matches('.nv-menu-card')
            ? container
            : container.querySelector<HTMLElement>('.nv-menu-card');
          if (card) return focusSidebarElement(card);
        }
      }
      return false;
    }

    if (current.matches('.nv-menu-card')) {
      if (direction === 'down') {
        const submenu = current.parentElement?.querySelector<HTMLElement>('.nv-submenu.open');
        const firstSubButton = submenu?.querySelector<HTMLElement>('.nv-subbtn');
        if (firstSubButton) return focusSidebarElement(firstSubButton);
      }

      const menuCards = candidates.filter((el) => el.matches('.nv-menu-card'));
      const columnCandidates = menuCards
        .filter((el) => el !== current)
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            el,
            dy: rect.top + rect.height / 2 - cy,
            horizontalDistance: Math.abs(rect.left + rect.width / 2 - cx),
          };
        })
        .filter(({ dy }) => direction === 'down' ? dy > 8 : dy < -8)
        .sort((a, b) => Math.abs(a.dy) - Math.abs(b.dy) || a.horizontalDistance - b.horizontalDistance);

      if (columnCandidates[0]) return focusSidebarElement(columnCandidates[0].el);
    }
    return false;
  }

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
