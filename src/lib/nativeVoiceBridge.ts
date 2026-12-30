import type {
  ChromeExtensionStatus,
  ChromeStoreExtensionStatus,
} from './desktopExtensions';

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
  openYoutubeWeb(url: string): boolean;
  getYoutubeTvExtensionStatus(): string;
  installYoutubeTvExtension(): boolean;
  setYoutubeTvExtensionEnabled(enabled: boolean): string;
  removeYoutubeTvExtension(): string;
  getInjectedChromeExtensionsStatus(): string;
  installInjectedChromeExtension(extensionId: string): boolean;
  setInjectedChromeExtensionEnabled(extensionId: string, enabled: boolean): string;
  removeInjectedChromeExtension(extensionId: string): string;
  exitApp(): boolean;
  setOverlayOpen(open: boolean): void;
  setSplashDuration(ms: number): void;
  getSplashDuration(): number;
}

type BridgeWindow = Window & {
  NovaNativeVoice?: NovaNativeVoiceBridge;
  NovaNative?: NovaNativeBridge;
  __novaNativeVoiceEvent?: (event: NativeVoiceEvent) => void;
  __novaYoutubeTvExtensionUpdate?: (status: ChromeExtensionStatus) => void;
  __novaInjectedChromeExtensionsUpdate?: (statuses: ChromeStoreExtensionStatus[]) => void;
  __novaInjectedChromeExtensionsStatusUpdate?: (
    statuses: ChromeStoreExtensionStatus[]
  ) => void;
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

export function openNativeYoutubeWeb(url: string): boolean {
  const win = getBridgeWindow();
  if (!win?.NovaNative) return false;
  try {
    return Boolean(win.NovaNative.openYoutubeWeb(url));
  } catch {
    return false;
  }
}

export function hasNativeYoutubeTvExtensionBridge(): boolean {
  const win = getBridgeWindow();
  return Boolean(
    win?.NovaNative &&
      typeof win.NovaNative.getYoutubeTvExtensionStatus === 'function' &&
      typeof win.NovaNative.installYoutubeTvExtension === 'function'
  );
}

export function getNativeYoutubeTvExtensionStatus(): ChromeExtensionStatus {
  const win = getBridgeWindow();
  if (!win?.NovaNative) throw new Error('Android uzantı köprüsü kullanılamıyor.');
  return JSON.parse(win.NovaNative.getYoutubeTvExtensionStatus()) as ChromeExtensionStatus;
}

export function installNativeYoutubeTvExtension(): Promise<ChromeExtensionStatus> {
  const win = getBridgeWindow();
  const nativeBridge = win?.NovaNative;
  if (!nativeBridge) return Promise.reject(new Error('Android uzantı köprüsü kullanılamıyor.'));

  return new Promise((resolve, reject) => {
    let timeoutId = 0;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      if (win.__novaYoutubeTvExtensionUpdate === handleUpdate) {
        delete win.__novaYoutubeTvExtensionUpdate;
      }
    };
    const handleUpdate = (status: ChromeExtensionStatus) => {
      cleanup();
      resolve(status);
    };
    win.__novaYoutubeTvExtensionUpdate = handleUpdate;
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('Uzantı yüklemesi zaman aşımına uğradı.'));
    }, 90000);

    try {
      if (!nativeBridge.installYoutubeTvExtension()) {
        cleanup();
        reject(new Error('Uzantı zaten yüklü veya yükleme işlemi devam ediyor.'));
      }
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function setNativeYoutubeTvExtensionEnabled(enabled: boolean): ChromeExtensionStatus {
  const win = getBridgeWindow();
  if (!win?.NovaNative) throw new Error('Android uzantı köprüsü kullanılamıyor.');
  return JSON.parse(
    win.NovaNative.setYoutubeTvExtensionEnabled(enabled)
  ) as ChromeExtensionStatus;
}

export function removeNativeYoutubeTvExtension(): ChromeExtensionStatus {
  const win = getBridgeWindow();
  if (!win?.NovaNative) throw new Error('Android uzantı köprüsü kullanılamıyor.');
  return JSON.parse(win.NovaNative.removeYoutubeTvExtension()) as ChromeExtensionStatus;
}

export function hasNativeInjectedChromeExtensionsBridge(): boolean {
  const win = getBridgeWindow();
  return Boolean(
    win?.NovaNative &&
      typeof win.NovaNative.getInjectedChromeExtensionsStatus === 'function' &&
      typeof win.NovaNative.installInjectedChromeExtension === 'function'
  );
}

export function getNativeInjectedChromeExtensionsStatus(): ChromeStoreExtensionStatus[] {
  const win = getBridgeWindow();
  if (!win?.NovaNative) throw new Error('Android uzantı köprüsü kullanılamıyor.');
  return JSON.parse(
    win.NovaNative.getInjectedChromeExtensionsStatus()
  ) as ChromeStoreExtensionStatus[];
}

export function subscribeToNativeInjectedChromeExtensionsStatus(
  listener: (statuses: ChromeStoreExtensionStatus[]) => void
): () => void {
  const win = getBridgeWindow();
  if (!win) return () => {};
  win.__novaInjectedChromeExtensionsStatusUpdate = listener;
  return () => {
    if (win.__novaInjectedChromeExtensionsStatusUpdate === listener) {
      delete win.__novaInjectedChromeExtensionsStatusUpdate;
    }
  };
}

export function installNativeInjectedChromeExtension(
  extensionId: string
): Promise<ChromeStoreExtensionStatus[]> {
  const win = getBridgeWindow();
  const nativeBridge = win?.NovaNative;
  if (!nativeBridge) return Promise.reject(new Error('Android uzantı köprüsü kullanılamıyor.'));

  return new Promise((resolve, reject) => {
    let timeoutId = 0;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      if (win.__novaInjectedChromeExtensionsUpdate === handleUpdate) {
        delete win.__novaInjectedChromeExtensionsUpdate;
      }
    };
    const handleUpdate = (statuses: ChromeStoreExtensionStatus[]) => {
      cleanup();
      resolve(statuses);
    };
    win.__novaInjectedChromeExtensionsUpdate = handleUpdate;
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('Uzantı yüklemesi zaman aşımına uğradı.'));
    }, 90000);

    try {
      if (!nativeBridge.installInjectedChromeExtension(extensionId)) {
        cleanup();
        reject(new Error('Uzantı zaten yüklü veya yükleme işlemi devam ediyor.'));
      }
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function setNativeInjectedChromeExtensionEnabled(
  extensionId: string,
  enabled: boolean
): ChromeStoreExtensionStatus[] {
  const win = getBridgeWindow();
  if (!win?.NovaNative) throw new Error('Android uzantı köprüsü kullanılamıyor.');
  return JSON.parse(
    win.NovaNative.setInjectedChromeExtensionEnabled(extensionId, enabled)
  ) as ChromeStoreExtensionStatus[];
}

export function removeNativeInjectedChromeExtension(
  extensionId: string
): ChromeStoreExtensionStatus[] {
  const win = getBridgeWindow();
  if (!win?.NovaNative) throw new Error('Android uzantı köprüsü kullanılamıyor.');
  return JSON.parse(
    win.NovaNative.removeInjectedChromeExtension(extensionId)
  ) as ChromeStoreExtensionStatus[];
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
