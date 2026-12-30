export interface ChromeExtensionStatus {
  supported: boolean;
  enabled: boolean;
  installed: boolean;
  name: string | null;
  version: string | null;
  error: string | null;
}

export interface DesktopExtensionBridge {
  getChromeExtensionStatus(): Promise<ChromeExtensionStatus>;
  installYoutubeTvExtension(): Promise<ChromeExtensionStatus>;
  chooseChromeExtension(): Promise<ChromeExtensionStatus>;
  setChromeExtensionEnabled(enabled: boolean): Promise<ChromeExtensionStatus>;
  removeChromeExtension(): Promise<ChromeExtensionStatus>;
}

declare global {
  interface Window {
    yilmazTubeDesktop?: DesktopExtensionBridge;
  }
}
