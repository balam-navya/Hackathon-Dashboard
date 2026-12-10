import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import RankBadge from './RankBadge';
import PaginationBar from './PaginationBar';
import CollegeToolbar, { AP_DISTRICTS_29 } from './CollegeToolbar';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useSmoothSearch } from '../hooks/useSmoothSearch';

const MAX_COMPARE_COUNT = 3;
const PAGE_SIZE = 10;
const BULK_FETCH_LIMIT = 500;
const CLIENT_CACHE_TTL_MS = 45000;

function getDisplayLocation(item) {
  return (
    item.district ||
    (item.city && item.city !== '—' ? `${item.city}, ${item.state}` : 'Unknown')
  );
}

/**
 * Reusable Competition Position Banner, Side-by-Side Comparison Section (up to 3 colleges),
 * and Searchable/Filterable Institutional Rank Table with CSV & Excel export.
 */
export default function CollegeLeaderboardSection({
  onDataLoaded = null,
  onCollegeDeleted = null,
  refreshTrigger = 0
}) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const isAdminRole = user?.role === 'Admin' || user?.role === 'Super Admin';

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
    delayMs: 220,
    onSearchChange: () => setPage(1)
  });

  const [districtFilter, setDistrictFilter] = useState('');
  const [sortBy, setSortBy] = useState('rank');
  const [sortOrder, setSortOrder] = useState('asc');

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [exportingFormat, setExportingFormat] = useState('');
  const [comparedColleges, setComparedColleges] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingCollege, setDeletingCollege] = useState(false);
  const prevRefreshTriggerRef = useRef(refreshTrigger);
  const prevQueryKeyRef = useRef(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const hasDataRef = useRef(false);
  const fullDatasetCacheRef = useRef(new Map());
  const pagedCacheRef = useRef(new Map());

  const queryKey = `${search}::${districtFilter}::${sortBy}::${sortOrder}`;

  const hasFullDataset = Boolean(
    data && Array.isArray(data.items) && (data.pagination?.totalItems ?? 0) <= data.items.length
  );

  const syncComparedWithItems = useCallback((items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const itemById = new Map(items.map((it) => [it.collegeId, it]));
    setComparedColleges((prev) => prev.map((c) => itemById.get(c.collegeId) || c));
  }, []);

  const prefetchNextPage = useCallback(
    (result, requestedPage) => {
      const totalItems = result?.pagination?.totalItems ?? 0;
      const loadedLen = result?.items?.length ?? 0;
      if (totalItems <= loadedLen) return;
      const totalPages = Math.max(Math.ceil(totalItems / PAGE_SIZE), 1);
      const nextPg = requestedPage + 1;
      if (nextPg > totalPages) return;
      const pKey = `${queryKey}::${nextPg}::${PAGE_SIZE}`;
      if (pagedCacheRef.current.has(pKey)) return;
      api
        .getLeaderboard({
          search,
          district: districtFilter,
          sortBy,
          sortOrder,
          page: nextPg,
          limit: PAGE_SIZE
        })
        .then((nextRes) => {
          pagedCacheRef.current.set(pKey, { result: nextRes, cachedAt: Date.now() });
        })
        .catch(() => {});
    },
    [queryKey, search, districtFilter, sortBy, sortOrder]
  );

  const fetchLeaderboard = useCallback(
    async ({ silent = false, force = false, targetPage = pageRef.current } = {}) => {
      if (force) {
        fullDatasetCacheRef.current.clear();
        pagedCacheRef.current.clear();
      } else {
        const cachedFull = fullDatasetCacheRef.current.get(queryKey);
        if (cachedFull) {
          setData(cachedFull.result);
          syncComparedWithItems(cachedFull.result?.items);
          if (onDataLoaded) onDataLoaded(cachedFull.result);
          if (Date.now() - cachedFull.cachedAt < CLIENT_CACHE_TTL_MS) {
            setLoading(false);
            setSearching(false);
            return;
          }
          silent = true;
        } else {
          const cachedPage = pagedCacheRef.current.get(`${queryKey}::${targetPage}::${PAGE_SIZE}`);
          if (cachedPage) {
            setData(cachedPage.result);
            syncComparedWithItems(cachedPage.result?.items);
            if (onDataLoaded) onDataLoaded(cachedPage.result);
            prefetchNextPage(cachedPage.result, targetPage);
            if (Date.now() - cachedPage.cachedAt < CLIENT_CACHE_TTL_MS) {
              setLoading(false);
              setSearching(false);
              return;
            }
            silent = true;
          }
        }
      }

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
        // Fetch up to 100 matching institutions once so Next/Previous page switches slice in 0ms client-side
        const result = await api.getLeaderboard(
          {
            search,
            district: districtFilter,
            sortBy,
            sortOrder,
            page: 1,
            limit: BULK_FETCH_LIMIT,
            refresh: force ? '1' : ''
          },
          signal ? { signal } : {}
        );
        if (signal?.aborted) return;

        const totalItems = result?.pagination?.totalItems ?? result?.items?.length ?? 0;
        const fitsInBulk = totalItems <= (result?.items?.length ?? 0);

        if (fitsInBulk) {
          fullDatasetCacheRef.current.set(queryKey, { result, cachedAt: Date.now() });
          if (fullDatasetCacheRef.current.size > 25) {
            const oldest = fullDatasetCacheRef.current.keys().next().value;
            fullDatasetCacheRef.current.delete(oldest);
          }
          hasDataRef.current = true;
          setData(result);
          syncComparedWithItems(result?.items);
          if (onDataLoaded) onDataLoaded(result);
        } else {
          let pageResult;
          if (targetPage === 1) {
            const firstPageItems = (result?.items || []).slice(0, PAGE_SIZE);
            const totalPages = Math.max(Math.ceil(totalItems / PAGE_SIZE), 1);
            pageResult = {
              ...result,
              items: firstPageItems,
              pagination: {
                page: 1,
                limit: PAGE_SIZE,
                totalItems,
                totalPages,
                hasPrev: false,
                hasNext: totalPages > 1
              }
            };
          } else {
            pageResult = await api.getLeaderboard(
              {
                search,
                district: districtFilter,
                sortBy,
                sortOrder,
                page: targetPage,
                limit: PAGE_SIZE
              },
              signal ? { signal } : {}
            );
          }
          if (signal?.aborted) return;
          pagedCacheRef.current.set(`${queryKey}::${targetPage}::${PAGE_SIZE}`, {
            result: pageResult,
            cachedAt: Date.now()
          });
          hasDataRef.current = true;
          setData(pageResult);
          syncComparedWithItems(pageResult?.items);
          if (onDataLoaded) onDataLoaded(pageResult);
          prefetchNextPage(pageResult, targetPage);
        }
        if (silent) setError('');
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) return;
        if (!silent) {
          setError(err.message || 'Unable to load leaderboard.');
        }
      } finally {
        if (!silent && !signal?.aborted) {
          setLoading(false);
          setSearching(false);
        }
      }
    },
    [
      queryKey,
      search,
      districtFilter,
      sortBy,
      sortOrder,
      onDataLoaded,
      nextAbortSignal,
      syncComparedWithItems,
      prefetchNextPage
    ]
  );

  useEffect(() => {
    const isManualRefresh = prevRefreshTriggerRef.current !== refreshTrigger;
    prevRefreshTriggerRef.current = refreshTrigger;
    const isQueryChanged = prevQueryKeyRef.current !== queryKey;
    prevQueryKeyRef.current = queryKey;
    if (!isManualRefresh && !isQueryChanged && hasFullDataset) {
      return;
    }
    fetchLeaderboard({ force: isManualRefresh, targetPage: page });
  }, [fetchLeaderboard, refreshTrigger, queryKey, hasFullDataset, page]);

  useAutoRefresh(fetchLeaderboard);

  function handleSortPresetChange(nextSortBy, nextSortOrder) {
    setSortBy(nextSortBy);
    setSortOrder(nextSortOrder);
    setPage(1);
  }

  function handleDistrictChange(nextDistrict) {
    setDistrictFilter(nextDistrict);
    setPage(1);
  }

  function handleHeaderSort(columnKey) {
    if (sortBy === columnKey) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(columnKey);
      setSortOrder(columnKey === 'rank' || columnKey === 'collegeName' ? 'asc' : 'desc');
    }
    setPage(1);
  }

  function renderSortHeader(label, columnKey) {
    if (sortBy !== columnKey) return label;
    return `${label} ${sortOrder === 'asc' ? '↑' : '↓'}`;
  }

  function handleReset() {
    clearSearch();
    setDistrictFilter('');
    setSortBy('rank');
    setSortOrder('asc');
    setPage(1);
  }

  const { visibleItems, activePagination } = useMemo(() => {
    if (!data) {
      return { visibleItems: [], activePagination: null };
    }
    if (hasFullDataset) {
      const allItems = data.items || [];
      const totalItems = allItems.length;
      const totalPages = Math.max(Math.ceil(totalItems / PAGE_SIZE), 1);
      const safePage = Math.min(Math.max(page, 1), totalPages);
      const startIdx = (safePage - 1) * PAGE_SIZE;
      return {
        visibleItems: allItems.slice(startIdx, startIdx + PAGE_SIZE),
        activePagination: {
          page: safePage,
          limit: PAGE_SIZE,
          totalItems,
          totalPages,
          hasPrev: safePage > 1,
          hasNext: safePage < totalPages
        }
      };
    }
    return {
      visibleItems: data.items || [],
      activePagination: data.pagination || null
    };
  }, [data, hasFullDataset, page]);

  function handleRowClick(collegeId) {
    if (user?.role === 'Admin' || user?.role === 'Super Admin') {
      navigate(`/colleges/${encodeURIComponent(collegeId)}`);
    } else if (collegeId === user?.collegeId) {
      navigate('/college-profile');
    } else {
      showToast('Access to detailed college profiles is restricted to your assigned institution.');
    }
  }

  function toggleCompareCollege(item) {
    const exists = comparedColleges.some((c) => c.collegeId === item.collegeId);
    if (exists) {
      setComparedColleges((prev) => prev.filter((c) => c.collegeId !== item.collegeId));
      return;
    }
    if (comparedColleges.length >= MAX_COMPARE_COUNT) {
      showToast(`You can compare a maximum of ${MAX_COMPARE_COUNT} institutions at a time.`);
      return;
    }
    setComparedColleges((prev) => [...prev, item]);
  }

  function removeCompareCollege(collegeId) {
    setComparedColleges((prev) => prev.filter((c) => c.collegeId !== collegeId));
  }

  function clearCompareColleges() {
    setComparedColleges([]);
  }

  async function handleConfirmDeleteCollege() {
    if (!deleteTarget || deletingCollege) return;
    setDeletingCollege(true);
    try {
      const targetId = deleteTarget.collegeId;
      const targetName = deleteTarget.collegeName;
      await api.deleteAdminCollege(targetId);
      setComparedColleges((prev) => prev.filter((c) => c.collegeId !== targetId));
      setDeleteTarget(null);
      showToast(`Deleted "${targetName}" from the rank table.`);
      await fetchLeaderboard({ silent: true, force: true });
      if (onCollegeDeleted) {
        onCollegeDeleted(targetId);
      }
    } catch (err) {
      showToast(err.message || 'Unable to delete college.', 'error');
    } finally {
      setDeletingCollege(false);
    }
  }

  async function handleExport(format) {
    if (exportingFormat) return;
    setExportingFormat(format);
    try {
      const { blob, filename } = await api.exportLeaderboard({
        format,
        search,
        district: districtFilter,
        sortBy,
        sortOrder
      });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      showToast(
        format === 'csv'
          ? 'Rank table exported as CSV.'
          : 'Rank table exported as Excel (.xlsx).'
      );
    } catch (err) {
      showToast(err.message || 'Unable to export rank table.', 'error');
    } finally {
      setExportingFormat('');
    }
  }

  const pos = data?.loggedInCollegePosition;
  const maxCompareRegs = comparedColleges.length
    ? Math.max(...comparedColleges.map((c) => c.totalRegistrations ?? 0))
    : 0;
  const resultCount = data?.pagination?.totalItems ?? null;
  const totalCount = data?.totalParticipatingColleges ?? null;

  return (
    <div className="leaderboard-section-stack">
      {data && (
        <section className="position-banner">
          {pos ? (
            <>
              <div>
                <div className="position-banner-title">Your College Position</div>
                <div className="position-banner-college">
                  {pos.collegeName} ({pos.code})
                </div>
              </div>
              <div className="position-banner-stats">
                <div className="position-stat-pill">
                  <span>Overall Rank</span>
                  <strong>
                    #{pos.rank} / {data.totalParticipatingColleges}
                  </strong>
                </div>
                <div className="position-stat-pill">
                  <span>Total Registrations</span>
                  <strong>{pos.submittedRegistrations ?? pos.totalRegistrations ?? 0}</strong>
                </div>
                <div className="position-stat-pill">
                  <span>Pending</span>
                  <strong>{pos.pendingTotal ?? pos.pendingCount ?? 0}</strong>
                </div>
                <div className="position-stat-pill">
                  <span>Completed Registrations</span>
                  <strong>{pos.completedCount ?? pos.totalRegistrations ?? 0}</strong>
                </div>
                <div className="position-stat-pill">
                  <span>Total Students</span>
                  <strong>{pos.totalStudents ?? pos.studentsRegistered ?? 0}</strong>
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <div className="position-banner-title">Institutional Standings</div>
                <div className="position-banner-college">
                  All Participating Institutions ({data.totalParticipatingColleges})
                </div>
              </div>
              <div className="position-banner-stats">
                <div className="position-stat-pill">
                  <span>Region</span>
                  <strong>Andhra Pradesh</strong>
                </div>
                <div className="position-stat-pill">
                  <span>Ranking Basis</span>
                  <strong>Completed Registrations</strong>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {comparedColleges.length > 0 && (
        <section className="card compare-panel-card" aria-label="Institution Comparison">
          <div className="card-header compare-panel-head">
            <div>
              <div className="compare-title-row">
                <h2 className="card-title">Institution Comparison</h2>
                <span className="compare-count-pill">
                  {comparedColleges.length} / {MAX_COMPARE_COUNT} selected
                </span>
              </div>
              <p className="card-subtitle">
                Side-by-side institutional standings across registrations, pending, and completed counts
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={clearCompareColleges}
            >
              Clear All
            </button>
          </div>

          <div className="compare-grid">
            {comparedColleges.map((col) => {
              const submitted = col.submittedRegistrations ?? col.totalRegistrations ?? 0;
              const pending =
                col.pendingTotal ??
                col.pendingCount ??
                Math.max(0, submitted - (col.totalRegistrations ?? 0));
              const completed = col.completedCount ?? col.totalRegistrations ?? 0;
              const isLeader =
                comparedColleges.length > 1 &&
                (col.totalRegistrations ?? 0) === maxCompareRegs &&
                maxCompareRegs > 0;
              return (
                <article
                  key={col.collegeId}
                  className={`compare-college-card ${isLeader ? 'is-leader' : ''}`}
                >
                  <div className="compare-card-top">
                    <div className="compare-card-badges">
                      <RankBadge rank={col.rank} />
                      <code>{col.code}</code>
                      {isLeader && <span className="compare-leader-tag">Highest Regs</span>}
                    </div>
                    <button
                      type="button"
                      className="compare-remove-btn"
                      onClick={() => removeCompareCollege(col.collegeId)}
                      aria-label={`Remove ${col.collegeName} from comparison`}
                      title="Remove from comparison"
                    >
                      &times;
                    </button>
                  </div>

                  <div className="compare-college-identity">
                    <h3
                      className="compare-college-name"
                      onClick={() => handleRowClick(col.collegeId)}
                    >
                      {col.collegeName}
                    </h3>
                    <span className="compare-college-location">
                      {getDisplayLocation(col)}
                    </span>
                  </div>

                  <div className="compare-metrics-grid">
                    <div className="compare-metric-cell">
                      <span>Total Registrations</span>
                      <strong>{submitted}</strong>
                    </div>
                    <div className="compare-metric-cell">
                      <span>Pending</span>
                      <strong>{pending}</strong>
                    </div>
                    <div className="compare-metric-cell">
                      <span>Completed Registrations</span>
                      <strong>{completed}</strong>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="card leaderboard-table-card">
        <div className="card-header leaderboard-card-head">
          <div>
            <h2 className="card-title">Institutional Rank Table</h2>
            <p className="card-subtitle">
              Standings by verified completed registrations (payment success &amp; completed)
              {resultCount !== null
                ? ` · ${
                    totalCount !== null && totalCount !== resultCount
                      ? `${resultCount} of ${totalCount} institutions`
                      : `${resultCount} institutions`
                  }`
                : ''}
            </p>
          </div>
          <div className="export-actions-group" aria-label="Download rank table">
            <button
              type="button"
              className="btn export-btn export-btn-csv"
              disabled={Boolean(exportingFormat) || !data?.pagination?.totalItems}
              onClick={() => handleExport('csv')}
            >
              <svg className="export-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M6 3.5h5.5L15 7v9.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M11 3.5V7h3.5M10 9.5v4.5m0 0-2-2m2 2 2-2"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              className="btn export-btn export-btn-xlsx"
              disabled={Boolean(exportingFormat) || !data?.pagination?.totalItems}
              onClick={() => handleExport('xlsx')}
            >
              <svg className="export-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <rect
                  x="3.5"
                  y="3.5"
                  width="13"
                  height="13"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path
                  d="M3.5 8h13M8 8v8.5M10.5 11l3 3.5m0-3.5-3 3.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{exportingFormat === 'xlsx' ? 'Exporting...' : 'Export Excel'}</span>
            </button>
          </div>
        </div>

        <CollegeToolbar
          inputId="lbSearchInput"
          searchInput={searchInput}
          onSearchChange={setSearchInput}
          onSearchSubmit={flushSearch}
          searching={searching || isTyping}
          districtFilter={districtFilter}
          onDistrictChange={handleDistrictChange}
          availableDistricts={data?.availableDistricts || AP_DISTRICTS_29}
          districtCounts={data?.districtCounts || {}}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSortPresetChange={handleSortPresetChange}
          onReset={handleReset}
          totalCount={totalCount}
        />

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {!data && loading && (
          <div className="loading-state">
            <span className="spinner" /> Loading leaderboard...
          </div>
        )}

        {data && (
          <div>
            <div className="table-wrapper">
              <table className="data-table rank-table-aligned">
                <thead>
                  <tr>
                    <th className="col-compare">Compare</th>
                    <th className="sortable col-rank" onClick={() => handleHeaderSort('rank')}>
                      {renderSortHeader('Rank', 'rank')}
                    </th>
                    <th className="sortable col-college" onClick={() => handleHeaderSort('collegeName')}>
                      {renderSortHeader('College Name', 'collegeName')}
                    </th>
                    <th className="col-code">Code</th>
                    <th className="col-district">Location</th>
                    <th
                      className="sortable col-metric"
                      title="Total registered student count including all team members and individuals"
                      onClick={() => handleHeaderSort('submittedRegistrations')}
                    >
                      {renderSortHeader('Total Registrations', 'submittedRegistrations')}
                    </th>
                    <th
                      className="sortable col-metric"
                      title="Completed student registrations count including all team members in completed teams"
                      onClick={() => handleHeaderSort('totalRegistrations')}
                    >
                      {renderSortHeader('Completed Registrations', 'totalRegistrations')}
                    </th>
                    <th
                      className="sortable col-metric-sm"
                      title="Pending student registrations count including team members in pending teams"
                      onClick={() => handleHeaderSort('pendingTotal')}
                    >
                      {renderSortHeader('Pending', 'pendingTotal')}
                    </th>
                    {isAdminRole && <th className="col-action">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.length === 0 ? (
                    <tr>
                      <td colSpan={isAdminRole ? 9 : 8} className="empty-state">
                        {searchInput.trim() || districtFilter
                          ? 'No institutions match the active location or search filters.'
                          : 'No participating colleges or registrations found yet.'}
                      </td>
                    </tr>
                  ) : (
                    visibleItems.map((item) => {
                      const totalRegs = item.totalRegistrations ?? 0;
                      const submittedRegs = item.submittedRegistrations ?? totalRegs;
                      const pendingCount =
                        item.pendingTotal ?? item.pendingCount ?? Math.max(0, submittedRegs - totalRegs);
                      const completedCount = item.completedCount ?? totalRegs;
                      const displayLocation = getDisplayLocation(item);
                      const isCompared = comparedColleges.some(
                        (c) => c.collegeId === item.collegeId
                      );
                      const compareLimitReached =
                        !isCompared && comparedColleges.length >= MAX_COMPARE_COUNT;

                      return (
                        <tr
                          key={item.collegeId}
                          className={`clickable-row ${
                            item.isLoggedInCollege ? 'highlighted-row' : ''
                          } ${isCompared ? 'compared-row' : ''}`}
                          onClick={() => handleRowClick(item.collegeId)}
                        >
                          <td
                            className="col-compare"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <label
                              className={`compare-check-wrap ${
                                compareLimitReached ? 'is-disabled' : ''
                              }`}
                              title={
                                compareLimitReached
                                  ? `Maximum ${MAX_COMPARE_COUNT} institutions can be compared`
                                  : isCompared
                                  ? 'Remove from comparison'
                                  : 'Select to compare'
                              }
                            >
                              <input
                                type="checkbox"
                                className="compare-tick-checkbox"
                                checked={isCompared}
                                disabled={compareLimitReached}
                                aria-label={`Compare ${item.collegeName}`}
                                onChange={() => toggleCompareCollege(item)}
                              />
                            </label>
                          </td>
                          <td className="col-rank">
                            <RankBadge rank={item.rank} />
                          </td>
                          <td className="col-college">
                            <strong>{item.collegeName}</strong>
                            {item.isLoggedInCollege && (
                              <span className="your-college-tag">Your College</span>
                            )}
                          </td>
                          <td className="col-code">
                            <code className="code-pill-tag">{item.code}</code>
                          </td>
                          <td className="col-district">
                            <span className="district-pill-tag" title={displayLocation}>
                              {displayLocation}
                            </span>
                          </td>
                          <td className="col-metric">
                            <strong>{submittedRegs}</strong>
                          </td>
                          <td className="col-metric">
                            <strong>{completedCount}</strong>
                          </td>
                          <td className="col-metric-sm">
                            <span>{pendingCount}</span>
                          </td>
                          {isAdminRole && (
                            <td className="col-action" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-sm"
                                aria-label={`Delete ${item.collegeName}`}
                                onClick={() => setDeleteTarget(item)}
                              >
                                Delete
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <PaginationBar
              pagination={activePagination}
              onPageChange={setPage}
            />
          </div>
        )}
      </section>

      {deleteTarget && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => !deletingCollege && setDeleteTarget(null)}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="deleteCollegeDialogTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="deleteCollegeDialogTitle" className="confirm-modal-title">
              Delete College from Rank Table?
            </h2>
            <p className="confirm-modal-text">
              Are you sure you want to remove{' '}
              <strong>
                {deleteTarget.collegeName}
                {deleteTarget.code ? ` (${deleteTarget.code})` : ''}
              </strong>{' '}
              from the portal rank table and overview metrics? External hackathon databases remain read-only.
            </p>
            <div className="confirm-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={deletingCollege}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn confirm-signout-btn"
                disabled={deletingCollege}
                onClick={handleConfirmDeleteCollege}
              >
                {deletingCollege ? 'Deleting...' : 'Delete College'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
