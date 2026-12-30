export type NativeVoiceEvent =
  | { type: 'state'; state: 'listening' | 'idle' }
  | { type: 'partial'; text: string }
  | { type: 'result'; text: string; alternatives?: string[] }
  | { type: 'error'; code?: number; message: string };

interface NovaNativeVoiceBridge {
  isAvailable(): boolean;
  startListening(langTag: string): void;
  stopListening(): void;
  cancelListening(): void;
}

interface NovaNativeBridge {
  openYoutube(): boolean;
  openYoutubeTv(url: string): boolean;
  openChromeWebStoreSearch(query: string): boolean;
  exitApp(): boolean;
  setOverlayOpen(open: boolean): void;
  setSplashDuration(ms: number): void;
  getSplashDuration(): number;
}

type BridgeWindow = Window & {
  NovaNativeVoice?: NovaNativeVoiceBridge;
  NovaNative?: NovaNativeBridge;
  __novaNativeVoiceEvent?: (event: NativeVoiceEvent) => void;
  __novaTriggerRemoteVoice?: () => void;
  __novaBack?: () => boolean;
};

const listeners = new Set<(ev: NativeVoiceEvent) => void>();

function getBridgeWindow(): BridgeWindow | null {
  if (typeof window === 'undefined') return null;
  return window as BridgeWindow;
}

export function hasNativeVoiceBridge(): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNativeVoice) return false;
  try {
    return typeof win.NovaNativeVoice.startListening === 'function';
  } catch {
    return false;
  }
}

export function isNativeVoiceAvailable(): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNativeVoice) return false;
  try {
    return Boolean(win.NovaNativeVoice.isAvailable());
  } catch {
    return false;
  }
}

export function startNativeVoice(lang = 'tr-TR'): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNativeVoice) return false;
  try {
    win.NovaNativeVoice.startListening(lang);
    return true;
  } catch {
    return false;
  }
}

export function stopNativeVoice(): void {
  const win = getBridgeWindow();
  try {
    win?.NovaNativeVoice?.stopListening();
  } catch {
    // Ignore bridge stop errors
  }
}

export function cancelNativeVoice(): void {
  const win = getBridgeWindow();
  try {
    win?.NovaNativeVoice?.cancelListening();
  } catch {
    // Ignore bridge cancel errors
  }
}

/** Opens the Android TV Box YouTube app through the native bridge. Returns false outside the APK. */
export function openNativeYoutube(): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return false;
  try {
    return Boolean(win.NovaNative.openYoutube());
  } catch {
    return false;
  }
}

export function openNativeYoutubeTv(url: string): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return false;
  try {
    return Boolean(win.NovaNative.openYoutubeTv(url));
  } catch {
    return false;
  }
}

export function openNativeChromeWebStoreSearch(query: string): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return false;
  try {
    return Boolean(win.NovaNative.openChromeWebStoreSearch(query));
  } catch {
    return false;
  }
}

export function exitNativeApp(): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return false;
  try {
    return Boolean(win.NovaNative.exitApp());
  } catch {
    return false;
  }
}

export function setNativeSplashDuration(ms: number): void {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return;
  try {
    win.NovaNative.setSplashDuration(ms);
  } catch {
    // Ignore bridge errors
  }
}

export function getNativeSplashDuration(): number | null {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return null;
  try {
    const value = win.NovaNative.getSplashDuration();
    return typeof value === 'number' ? value : null;
  } catch {
    return null;
  }
}

export function setNativeOverlayOpen(open: boolean): void {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return;
  try {
    win.NovaNative.setOverlayOpen(open);
  } catch {
    // Ignore bridge errors
  }
}

/** Registers the handler Android invokes for app-level hardware Back presses. */
export function registerOverlayBackHandler(handler: () => boolean): () => void {
  const win = getBridgeWindow();
  if (!win) return () => {};
  win.__novaBack = handler;
  return () => {
    if (win.__novaBack === handler) {
      delete win.__novaBack;
    }
  };
}

export function subscribeNativeVoiceEvents(
  handler: (ev: NativeVoiceEvent) => void
): () => void {
  const win = getBridgeWindow();
  if (!win) return () => {};

  listeners.add(handler);
  win.__novaNativeVoiceEvent = (event: NativeVoiceEvent) => {
    if (!event || typeof event !== 'object') return;
    listeners.forEach((fn) => {
      try {
        fn(event);
      } catch {
        // Isolate subscriber errors
      }
    });
  };

  return () => {
    listeners.delete(handler);
    if (listeners.size === 0 && win.__novaNativeVoiceEvent) {
      delete win.__novaNativeVoiceEvent;
    }
  };
}

export function registerRemoteVoiceTrigger(handler: () => void): () => void {
  const win = getBridgeWindow();
  if (!win) return () => {};
  win.__novaTriggerRemoteVoice = handler;
  return () => {
    if (win.__novaTriggerRemoteVoice === handler) {
      delete win.__novaTriggerRemoteVoice;
    }
  };
}
