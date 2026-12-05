import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Shared smooth search hook:
 * - Immediate controlled input updates (zero typing lag)
 * - 0ms clear when empty, short debounce while typing, instant flush on Enter
 * - AbortController management so superseded API calls abort cleanly
 */
export function useSmoothSearch({ delayMs = 220, onSearchChange } = {}) {
  const [searchInput, setSearchInputState] = useState('');
  const [search, setSearch] = useState('');
  const timerRef = useRef(null);
  const abortControllerRef = useRef(null);
  const onChangeRef = useRef(onSearchChange);
  onChangeRef.current = onSearchChange;

  const commitSearch = useCallback((nextValue) => {
    setSearch((prev) => {
      if (prev !== nextValue && onChangeRef.current) {
        onChangeRef.current(nextValue);
      }
      return nextValue;
    });
  }, []);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!searchInput.trim()) {
      commitSearch('');
      return undefined;
    }

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      commitSearch(searchInput.trim());
    }, delayMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [searchInput, delayMs, commitSearch]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const setSearchInput = useCallback((next) => {
    setSearchInputState(typeof next === 'function' ? next : String(next ?? ''));
  }, []);

  const clearSearch = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSearchInputState('');
    commitSearch('');
  }, [commitSearch]);

  const flushSearch = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    commitSearch(searchInput.trim());
  }, [searchInput, commitSearch]);

  const nextAbortSignal = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    return controller.signal;
  }, []);

  const isTyping = searchInput.trim() !== search;

  return {
    searchInput,
    setSearchInput,
    search,
    clearSearch,
    flushSearch,
    isTyping,
    nextAbortSignal
  };
}
