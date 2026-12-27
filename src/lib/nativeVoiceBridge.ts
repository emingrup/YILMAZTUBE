export type NativeVoiceEvent =
  | { type: 'state'; state: 'listening' | 'idle' }
  | { type: 'partial'; text: string }
  | { type: 'result'; text: string; alternatives?: string[] }
  | { type: 'error'; code?: number; message: string };

interface YilmazNativeVoiceBridge {
  isAvailable(): boolean;
  startListening(langTag: string): void;
  stopListening(): void;
  cancelListening(): void;
}

type BridgeWindow = Window & {
  YilmazNativeVoice?: YilmazNativeVoiceBridge;
  __yilmazNativeVoiceEvent?: (event: NativeVoiceEvent) => void;
  __yilmazTriggerRemoteVoice?: () => void;
};

const listeners = new Set<(ev: NativeVoiceEvent) => void>();

function getBridgeWindow(): BridgeWindow | null {
  if (typeof window === 'undefined') return null;
  return window as BridgeWindow;
}

export function hasNativeVoiceBridge(): boolean {
  const win = getBridgeWindow();
  if (!win?.YilmazNativeVoice) return false;
  try {
    return typeof win.YilmazNativeVoice.startListening === 'function';
  } catch {
    return false;
  }
}

export function isNativeVoiceAvailable(): boolean {
  const win = getBridgeWindow();
  if (!win?.YilmazNativeVoice) return false;
  try {
    return Boolean(win.YilmazNativeVoice.isAvailable());
  } catch {
    return false;
  }
}

export function startNativeVoice(lang = 'tr-TR'): boolean {
  const win = getBridgeWindow();
  if (!win?.YilmazNativeVoice) return false;
  try {
    win.YilmazNativeVoice.startListening(lang);
    return true;
  } catch {
    return false;
  }
}

export function stopNativeVoice(): void {
  const win = getBridgeWindow();
  try {
    win?.YilmazNativeVoice?.stopListening();
  } catch {
    // Ignore bridge stop errors
  }
}

export function cancelNativeVoice(): void {
  const win = getBridgeWindow();
  try {
    win?.YilmazNativeVoice?.cancelListening();
  } catch {
    // Ignore bridge cancel errors
  }
}

export function subscribeNativeVoiceEvents(
  handler: (ev: NativeVoiceEvent) => void
): () => void {
  const win = getBridgeWindow();
  if (!win) return () => {};

  listeners.add(handler);
  win.__yilmazNativeVoiceEvent = (event: NativeVoiceEvent) => {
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
    if (listeners.size === 0 && win.__yilmazNativeVoiceEvent) {
      delete win.__yilmazNativeVoiceEvent;
    }
  };
}

export function registerRemoteVoiceTrigger(handler: () => void): () => void {
  const win = getBridgeWindow();
  if (!win) return () => {};
  win.__yilmazTriggerRemoteVoice = handler;
  return () => {
    if (win.__yilmazTriggerRemoteVoice === handler) {
      delete win.__yilmazTriggerRemoteVoice;
    }
  };
}
