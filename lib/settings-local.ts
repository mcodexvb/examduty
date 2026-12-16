// Browser-only: the college settings cached in this browser.
import { CollegeSettings, DEFAULT_SETTINGS, normalizeSettings } from './settings';

const SETTINGS_KEY = 'vic_college_settings';

export const getLocalSettings = (): CollegeSettings => {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? normalizeSettings(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const saveLocalSettings = (settings: CollegeSettings) => {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
};
