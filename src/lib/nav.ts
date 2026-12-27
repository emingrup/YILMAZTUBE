export type SectionKey = 'home' | 'library' | 'history' | 'favorites' | 'users' | 'settings';
export type SettingsTab = 'general' | 'player' | 'assistant';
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
};

export const SECTION_DESCRIPTIONS: Record<SectionKey, string> = {
  home: 'YouTube TV ve hızlı bölüm erişimi',
  library: 'Cihazınızdaki ve örnek medya kartlarınız',
  history: 'Son izlediğiniz ve dinlediğiniz içerikler',
  favorites: 'Sık kullanılan olarak işaretlediğiniz medyalar',
  users: 'TV Box için yerel kullanıcı profilleri',
  settings: 'Genel, oynatıcı ve asistan tercihleri',
};
