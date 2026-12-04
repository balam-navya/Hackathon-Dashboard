import { useCallback, useState } from 'react';

const THEME_STORAGE_KEY = 'hd_christmas_theme';

export function useChristmasTheme() {
  const [isChristmasTheme, setIsChristmasTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleChristmasTheme = useCallback(() => {
    setIsChristmasTheme((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage write failures
      }
      return next;
    });
  }, []);

  return { isChristmasTheme, toggleChristmasTheme };
}
