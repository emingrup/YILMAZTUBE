export type SidebarSection =
  | 'home'
  | 'library'
  | 'history'
  | 'favorites'
  | 'users'
  | 'series_movies'
  | 'search'
  | 'subscriptions'
  | 'music'
  | 'live'
  | 'gaming'
  | 'news'
  | 'sports'
  | 'settings';

export type MediaSearchMode = 'all' | 'series' | 'movies';

export type MediaProviderFilter =
  | 'all'
  | 'youtube'
  | 'non_youtube'
  | 'puhutv'
  | 'external_sites';

export interface ExternalSearchSite {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  addedAt: string;
}

export interface RepoProviderItem {
  id: string;
  name: string;
  internalName?: string;
  url: string;
  siteUrl?: string;
  language?: string;
  tvTypes?: string[];
  description?: string;
  iconUrl?: string;
  status?: number;
}

export interface ExternalRepo {
  id: string;
  name: string;
  description?: string;
  url: string;
  manifestUrl?: string;
  enabled: boolean;
  providers: RepoProviderItem[];
  addedAt: string;
}

export interface RepoSearchCandidate {
  id: string;
  name: string;
  fullName?: string;
  description?: string;
  url: string;
  manifestUrl?: string;
  stars?: number;
  language?: string;
  providerCount?: number;
  kind?: 'cloudstream' | 'github' | 'm3u';
}

export type VideoQuality = 'default' | 'hd1080' | 'hd720' | 'large' | 'medium';

export type DownloadFormat = 'mp4' | 'mp3' | 'm4a';

export type OrientationPreference = 'auto' | 'landscape' | 'portrait';

export type VoiceStyle = 'yabanci_narin' | 'turkce_kadin';
export type ThemeName = 'red-metal' | 'blue-metal' | 'violet-metal' | 'gold-metal';

export type PendingAgentIntent =
  | 'play_topic'
  | 'search_topic'
  | 'choose_quality'
  | 'choose_download_format'
  | 'choose_video_to_save'
  | 'create_folder_name'
  | 'rename_active_folder'
  | 'clarify_intent'
  | 'listen_music_audio'
  | 'choose_repo_to_add'
  | 'choose_repo_result_to_play'
  | 'choose_search_result'
  | 'choose_audio_variant'
  | 'confirm_open_video'
  | 'conversation';

export type FolderColor = 'blue' | 'green' | 'amber' | 'rose' | 'violet';

export interface LibraryFolder {
  id: string;
  name: string;
  color: FolderColor;
  createdAt: string;
}

export interface VideoItem {
  id: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
  url: string;
  source: 'youtube' | 'direct';
  provider?: string;
  isFullLength?: boolean;
  isTurkishDubbed?: boolean;
  isSubtitled?: boolean;
  streamReferer?: string;
  streamType?: 'hls' | 'mp4';
  folderId?: string;
  isExternalSite?: boolean;
  isRepo?: boolean;
  repoName?: string;
  requiresExtract?: boolean;
}

export interface CatalogItem {
  id: string;
  type: 'series' | 'movie';
  title: string;
  year?: string;
  rating?: string;
  language?: string;
  genres: string[];
  summary?: string;
  poster: string;
  sourceDb: 'tvmaze' | 'wikipedia';
  officialUrl?: string;
  tvmazeId?: number;
}

export interface CatalogEpisode {
  id: number;
  season: number;
  number: number;
  name: string;
  airdate?: string;
  runtime?: number;
  summary?: string;
  image?: string;
}

export interface CustomPlaylistItem extends VideoItem {
  group: string;
  playlistName?: string;
  addedAt: string;
}

export interface SponsorSegment {
  start: number;
  end: number;
  category: string;
}

export interface UserAccount {
  name: string;
  email?: string;
  signedInAt: string;
}

export interface EngineSettings {
  adblockEnabled: boolean;
  audioGuardEnabled: boolean;
  nonStopEnabled: boolean;
  fasterWebEnabled: boolean;
  sponsorBlockEnabled: boolean;
  menuLockEnabled: boolean;
  theme: ThemeName;
  wakeWordEnabled: boolean;
  wakeWord: string;
  assistantWindowEnabled: boolean;
  tvAutoFullscreenEnabled: boolean;
  turkishDubbedEnabled: boolean;
  subtitlesDisabled: boolean;
  voiceStyle: VoiceStyle;
  preferredQuality: VideoQuality;
  downloadFormat: DownloadFormat;
  downloadMode: 'video' | 'audio';
}

export interface DownloadFeedback {
  state: 'idle' | 'loading' | 'done' | 'error';
  message: string;
}

export type PlayerCommandType =
  | 'play'
  | 'pause'
  | 'toggle_play'
  | 'seek_forward'
  | 'seek_backward'
  | 'mute'
  | 'unmute'
  | 'pip'
  | 'back'
  | 'next_video'
  | 'prev_video'
  | 'refresh_home'
  | 'save_library'
  | 'remove_library'
  | 'remove_media'
  | 'clear_library'
  | 'clear_favorites'
  | 'clear_history'
  | 'remove_history'
  | 'download'
  | 'fullscreen_enter'
  | 'fullscreen_exit'
  | 'fullscreen_toggle'
  | 'fill_screen_enter'
  | 'fill_screen_exit'
  | 'fill_screen_toggle'
  | 'orientation_landscape'
  | 'orientation_portrait'
  | 'orientation_auto'
  | 'set_quality';

export type AssistantActionType =
  | 'search'
  | 'play_query'
  | 'play_index'
  | 'play_url'
  | 'navigate'
  | 'open_youtube'
  | 'account'
  | 'open_file_picker'
  | 'player_control'
  | 'update_setting'
  | 'toggle_dock'
  | 'library_folder'
  | 'music_listen'
  | 'repo_search'
  | 'repo_add'
  | 'answer_only';

export interface AssistantCommandResponse {
  reply: string;
  actionType: AssistantActionType;
  query?: string;
  preferFullLength?: boolean;
  providerFilter?: MediaProviderFilter;
  askWhichToOpen?: boolean;
  index?: number;
  url?: string;
  section?: SidebarSection;
  accountAction?: 'open_login' | 'open_profile' | 'logout' | 'create_profile' | 'select_profile' | 'delete_profile';
  accountName?: string;
  playerCommand?: PlayerCommandType;
  seconds?: number;
  quality?: VideoQuality;
  downloadFormat?: DownloadFormat;
  settingKey?:
    | keyof EngineSettings
    | 'speakReplies'
    | 'showDemoItems'
    | 'resumePlayback'
    | 'splashDurationMs';
  settingBool?: boolean;
  settingDownloadMode?: 'video' | 'audio';
  settingDownloadFormat?: DownloadFormat;
  settingQuality?: VideoQuality;
  settingVoiceStyle?: VoiceStyle;
  settingWakeWord?: string;
  settingTheme?: ThemeName;
  settingNumber?: number;
  settingsTab?: 'general' | 'player' | 'assistant' | 'users';
  dockOpen?: boolean;
  folderAction?: 'create' | 'rename' | 'delete' | 'move_video' | 'open_folder' | 'recolor';
  folderName?: string;
  newFolderName?: string;
  folderColor?: FolderColor;
  videoIndex?: number;
  selectVideoIndex?: number;
  audioChoice?: 'dub' | 'sub' | 'any';
  confirmOpen?: boolean;
  openAndClose?: boolean;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actionLabel?: string;
  error?: boolean;
}
