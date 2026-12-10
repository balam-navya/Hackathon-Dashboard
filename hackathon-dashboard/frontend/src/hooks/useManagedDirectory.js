import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSmoothSearch } from './useSmoothSearch';

const BULK_DIRECTORY_LIMIT = 1000;

function normalizeText(value = '') {
  return String(value || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9@+]+/g, ' ')
    .trim();
}

function matchesUserSearch(item, rawQuery) {
  const trimmed = String(rawQuery || '').trim().toLowerCase();
  if (!trimmed) return 1;

  const primary = [item.fullName, item.email, item.collegeName, item.collegeCode];
  const secondary = [item.phone, item.role, item.id];
  const allRaw = [...primary, ...secondary].map((v) => String(v || '').toLowerCase());
  const allNorm = allRaw.map((v) => normalizeText(v));
  const tokens = normalizeText(trimmed).split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return allRaw.some((v) => v.includes(trimmed)) ? 1 : 0;
  }

  let score = 0;
  for (const token of tokens) {
    let tokenBest = 0;
    for (let i = 0; i < allNorm.length; i += 1) {
      const n = allNorm[i];
      const r = allRaw[i];
      const weight = i < primary.length ? 2 : 1;
      if (r === token || n === token) {
        tokenBest = Math.max(tokenBest, 100 * weight);
      } else if (n.startsWith(token)) {
        tokenBest = Math.max(tokenBest, 70 * weight);
      } else if (n.split(/\s+/).some((w) => w.startsWith(token))) {
        tokenBest = Math.max(tokenBest, 50 * weight);
      } else if (r.includes(token) || n.includes(token)) {
        tokenBest = Math.max(tokenBest, 25 * weight);
      }
    }
    if (tokenBest === 0) return 0;
    score += tokenBest;
  }
  return score;
}

function matchesStatusFilter(item, statusFilter) {
  if (!statusFilter || statusFilter === 'all') return true;
  if (statusFilter === 'active') return Boolean(item.isActive);
  if (statusFilter === 'removed') return !item.isActive;
  if (statusFilter === 'activated') return Boolean(item.isActive && item.accountActivated);
  if (statusFilter === 'not_activated') return !item.accountActivated;
  if (statusFilter === 'invited') return Boolean(item.invitationSent);
  if (statusFilter === 'not_invited') return !item.invitationSent;
  return true;
}

/**
 * Shared hook for Admin Mail Management and Super Admin User Control tables.
 * Loads up to 1,000 accounts in one request so search, filters, and page switches run in 0ms locally.
 */
export function useManagedDirectory({
  fetchFn,
  pageSize = 15,
  fallbackErrorMessage = 'Unable to load directory.'
}) {
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const {
    searchInput,
    setSearchInput,
    search,
    clearSearch,
    flushSearch,
    isTyping,
    nextAbortSignal
  } = useSmoothSearch({
    delayMs: 180,
    onSearchChange: () => setPage(1)
  });

  const deferredSearchInput = useDeferredValue(searchInput);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const hasDataRef = useRef(false);

  const hasFullDataset = Boolean(
    data &&
      Array.isArray(data.items) &&
      (data.pagination?.totalItems ?? data.items.length) <= data.items.length
  );

  const loadDirectory = useCallback(
    async ({ silent = false, force = false } = {}) => {
      const signal = silent ? undefined : nextAbortSignal();
      if (!silent) {
        if (!hasDataRef.current) {
          setLoading(true);
        } else {
          setSearching(true);
        }
        setError('');
      }
      try {
        const res = await fetchFn(
          {
            search: hasFullDataset || !hasDataRef.current ? '' : search,
            role: hasFullDataset || !hasDataRef.current ? '' : roleFilter !== 'all' ? roleFilter : '',
            status:
              hasFullDataset || !hasDataRef.current
                ? ''
                : statusFilter !== 'all'
                ? statusFilter
                : '',
            page: hasFullDataset || !hasDataRef.current ? 1 : page,
            limit: hasFullDataset || !hasDataRef.current ? BULK_DIRECTORY_LIMIT : pageSize,
            refresh: force ? '1' : ''
          },
          signal ? { signal } : {}
        );
        if (signal?.aborted) return;
        hasDataRef.current = true;
        setData(res);
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) return;
        if (!silent) {
          setError(err.message || fallbackErrorMessage);
        }
      } finally {
        if (!silent && !signal?.aborted) {
          setLoading(false);
          setSearching(false);
        }
      }
    },
    [
      fetchFn,
      hasFullDataset,
      search,
      roleFilter,
      statusFilter,
      page,
      pageSize,
      nextAbortSignal,
      fallbackErrorMessage
    ]
  );

  useEffect(() => {
    if (hasFullDataset) return;
    loadDirectory();
  }, [hasFullDataset, loadDirectory]);

  const { items, pagination, summary } = useMemo(() => {
    if (!data) {
      return { items: [], pagination: null, summary: {} };
    }
    if (!hasFullDataset) {
      return {
        items: data.items || [],
        pagination: data.pagination || null,
        summary: data.summary || {}
      };
    }

    const allItems = data.items || [];
    const computedSummary = data.summary || {
      total: allItems.length,
      active: allItems.filter((u) => u.isActive).length,
      accessRemoved: allItems.filter((u) => !u.isActive).length,
      activated: allItems.filter((u) => u.isActive && u.accountActivated).length,
      notActivated: allItems.filter((u) => !u.accountActivated).length,
      invitationSent: allItems.filter((u) => u.invitationSent).length,
      invitationNotSent: allItems.filter((u) => !u.invitationSent).length
    };

    const q = deferredSearchInput.trim();
    const roleLower = roleFilter !== 'all' ? roleFilter.toLowerCase() : '';
    const scored = [];

    for (const item of allItems) {
      if (roleLower && String(item.role || '').toLowerCase() !== roleLower) continue;
      if (!matchesStatusFilter(item, statusFilter)) continue;
      const score = q ? matchesUserSearch(item, q) : 1;
      if (score <= 0) continue;
      scored.push({ item, score });
    }

    if (q && scored.length > 1) {
      scored.sort((a, b) => b.score - a.score);
    }

    const totalItems = scored.length;
    const totalPages = Math.max(Math.ceil(totalItems / pageSize), 1);
    const safePage = Math.min(Math.max(page, 1), totalPages);
    const startIdx = (safePage - 1) * pageSize;

    return {
      items: scored.slice(startIdx, startIdx + pageSize).map((entry) => entry.item),
      pagination: {
        page: safePage,
        limit: pageSize,
        totalItems,
        totalPages,
        hasPrev: safePage > 1,
        hasNext: safePage < totalPages
      },
      summary: computedSummary
    };
  }, [data, hasFullDataset, deferredSearchInput, roleFilter, statusFilter, page, pageSize]);

  function handleRoleChange(nextRole) {
    setRoleFilter(nextRole);
    setPage(1);
  }

  function handleStatusChange(nextStatus) {
    setStatusFilter(nextStatus);
    setPage(1);
  }

  return {
    hasData: Boolean(data),
    items,
    pagination,
    summary,
    loading,
    searching: hasFullDataset ? false : searching || isTyping,
    error,
    searchInput,
    setSearchInput,
    clearSearch,
    flushSearch,
    roleFilter,
    setRoleFilter: handleRoleChange,
    statusFilter,
    setStatusFilter: handleStatusChange,
    page,
    setPage,
    refresh: loadDirectory
  };
}
