export type SectionKey = 'home' | 'library' | 'history' | 'favorites' | 'users' | 'settings';
export type SettingsTab = 'general' | 'player' | 'assistant' | 'extensions' | 'users';
export type OpenMenuKey = 'youtube' | 'settings' | null;

export const SECTION_TITLES: Record<SectionKey, string> = {
  home: 'Ana Sayfa',
  library: 'Kitaplık',
  history: 'Geçmiş',
  favorites: 'Sık Kullanılanlar',
  users: 'Kullanıcılar',
  settings: 'Ayarlar',
};

export const SETTINGS_TITLES: Record<SettingsTab, string> = {
  general: 'Genel',
  player: 'Oynatıcı',
  assistant: 'Asistan',
  extensions: 'Uzantılar',
  users: 'Kullanıcılar',
};
