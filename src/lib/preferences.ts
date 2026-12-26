export type ThemeMode = 'light' | 'warm' | 'dark';
export type AccentPalette = 'forest' | 'indigo' | 'ochre' | 'terracotta';
export type FontChoice = 'editorial' | 'modern' | 'classic';
export type TextSize = 'compact' | 'default' | 'large';
export type MotionPref = 'smooth' | 'reduced';

export interface UiPreferences {
  theme: ThemeMode;
  accent: AccentPalette;
  font: FontChoice;
  textSize: TextSize;
  motion: MotionPref;
}

const STORAGE_KEY = 'dharti_ui_prefs_v1';

export const DEFAULT_PREFS: UiPreferences = {
  theme: 'light',
  accent: 'forest',
  font: 'editorial',
  textSize: 'default',
  motion: 'smooth',
};

export function loadPreferences(): UiPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<UiPreferences>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: UiPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function applyPreferencesToDom(prefs: UiPreferences): void {
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.dataset.accent = prefs.accent;
  root.dataset.font = prefs.font;
  root.dataset.size = prefs.textSize;
  root.dataset.motion = prefs.motion;
  if (prefs.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
