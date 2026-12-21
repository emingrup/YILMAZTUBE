export type SidebarSection =
  | 'home'
  | 'search'
  | 'subscriptions'
  | 'library'
  | 'music'
  | 'live'
  | 'gaming'
  | 'news'
  | 'sports'
  | 'settings';

export interface VideoItem {
  id: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
  url: string;
  source: 'youtube' | 'direct';
}

export interface SponsorSegment {
  start: number;
  end: number;
  category: string;
}

export interface EngineSettings {
  adblockEnabled: boolean;
  audioGuardEnabled: boolean;
  nonStopEnabled: boolean;
  fasterWebEnabled: boolean;
  sponsorBlockEnabled: boolean;
  menuLockEnabled: boolean;
  downloadMode: 'video' | 'audio';
}

export interface DownloadFeedback {
  state: 'idle' | 'loading' | 'done' | 'error';
  message: string;
}
