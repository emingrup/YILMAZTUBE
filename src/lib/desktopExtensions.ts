export interface ChromeExtensionStatus {
  supported: boolean;
  enabled: boolean;
  installed: boolean;
  name: string | null;
  version: string | null;
  error: string | null;
}

export interface ChromeStoreExtensionStatus {
  id: string;
  name: string;
  description: string;
  supported: boolean;
  enabled: boolean;
  installed: boolean;
  busy?: boolean;
  version: string | null;
  permissions: string[];
  hostPermissions: string[];
  error: string | null;
}

export const CHROME_STORE_EXTENSION_CATALOG = [
  {
    id: 'nmgpnfccjfjhdenioncabecepjcmdnjg',
    name: 'FasterWeb',
    description: 'Web sayfalarını önceden yükleyerek gezinmeyi hızlandırır.',
  },
  {
    id: 'nlkaejimjacpillmajjnopmpbkbnocid',
    name: 'YouTube NonStop',
    description: 'YouTube oynatımının hareketsizlikte durmasını engeller.',
  },
  {
    id: 'cmedhionkhpnakcndndgjdbohmhepckk',
    name: 'Adblock for YouTube™',
    description: 'YouTube reklamlarını engellemeye yönelik uzantı.',
  },
] as const;

export interface DesktopExtensionBridge {
  getChromeExtensionStatus(): Promise<ChromeExtensionStatus>;
  installYoutubeTvExtension(): Promise<ChromeExtensionStatus>;
  chooseChromeExtension(): Promise<ChromeExtensionStatus>;
  setChromeExtensionEnabled(enabled: boolean): Promise<ChromeExtensionStatus>;
  removeChromeExtension(): Promise<ChromeExtensionStatus>;
  getChromeStoreExtensionsStatus(): Promise<ChromeStoreExtensionStatus[]>;
  installChromeStoreExtension(extensionId: string): Promise<ChromeStoreExtensionStatus[]>;
  setChromeStoreExtensionEnabled(
    extensionId: string,
    enabled: boolean
  ): Promise<ChromeStoreExtensionStatus[]>;
  removeChromeStoreExtension(extensionId: string): Promise<ChromeStoreExtensionStatus[]>;
}

declare global {
  interface Window {
    yilmazTubeDesktop?: DesktopExtensionBridge;
  }
}
