import React, { useCallback, useEffect, useRef, useState } from 'react';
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

function getStatusBadgeClass(tier = '') {
  const lower = String(tier).trim().toLowerCase();
  if (lower === 'high') return 'perf-high';
  if (lower === 'on track' || lower === 'on_track') return 'perf-ontrack';
  if (lower === 'low') return 'perf-low';
  return 'perf-zero';
}

function getDisplayLocation(item) {
  return (
    item.district ||
    (item.city && item.city !== '—' ? `${item.city}, ${item.state}` : 'Unknown')
  );
}

function getVerifiedRate(item) {
  if (typeof item?.completionRate === 'number' && !Number.isNaN(item.completionRate)) {
    return item.completionRate;
  }
  const submitted = item?.submittedRegistrations ?? item?.totalRegistrations ?? 0;
  const verifiedCount = item?.completedCount ?? 0;
  return submitted > 0 ? Number(((verifiedCount / submitted) * 100).toFixed(1)) : 0;
}

function getRateStatusTier(ratePct) {
  if (ratePct >= 70) return 'High';
  if (ratePct >= 40) return 'On Track';
  if (ratePct > 0) return 'Low';
  return 'Zero';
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
  const [limit, setLimit] = useState(10);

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
  const [performanceFilter, setPerformanceFilter] = useState('all');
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
  const hasDataRef = useRef(false);

  const fetchLeaderboard = useCallback(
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
        const result = await api.getLeaderboard(
          {
            search,
            district: districtFilter,
            performance: performanceFilter !== 'all' ? performanceFilter : '',
            sortBy,
            sortOrder,
            page,
            limit,
            refresh: force ? '1' : ''
          },
          signal ? { signal } : {}
        );
        if (signal?.aborted) return;
        hasDataRef.current = true;
        setData(result);
        // Keep compared colleges synced with latest metrics if visible on current page
        if (result?.items?.length) {
          const itemById = new Map(result.items.map((it) => [it.collegeId, it]));
          setComparedColleges((prev) =>
            prev.map((c) => itemById.get(c.collegeId) || c)
          );
        }
        if (onDataLoaded) onDataLoaded(result);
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
    [search, districtFilter, performanceFilter, sortBy, sortOrder, page, limit, onDataLoaded, nextAbortSignal]
  );

  useEffect(() => {
    prevRefreshTriggerRef.current = refreshTrigger;
    fetchLeaderboard({ force: false });
  }, [fetchLeaderboard, refreshTrigger]);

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

  function handlePerformanceChange(nextPerf) {
    setPerformanceFilter(nextPerf);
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
    setPerformanceFilter('all');
    setSortBy('rank');
    setSortOrder('asc');
    setLimit(10);
    setPage(1);
  }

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
        performance: performanceFilter !== 'all' ? performanceFilter : '',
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
                  <span>Completed Registrations</span>
                  <strong>{pos.totalRegistrations ?? pos.completedCount ?? 0}</strong>
                </div>
                <div className="position-stat-pill">
                  <span>Total Students</span>
                  <strong>{pos.totalStudents ?? pos.studentsRegistered ?? 0}</strong>
                </div>
                <div className="position-stat-pill">
                  <span>Rate (%)</span>
                  <strong>{getVerifiedRate(pos)}%</strong>
                </div>
                <div className="position-stat-pill">
                  <span>Status</span>
                  <strong>{getRateStatusTier(getVerifiedRate(pos))}</strong>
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
                Side-by-side institutional standings across registrations, verification rate, and status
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
              const ratePct = getVerifiedRate(col);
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
                      <span>Completed Registrations</span>
                      <strong>{col.totalRegistrations ?? 0}</strong>
                    </div>
                    <div className="compare-metric-cell">
                      <span>Total Students</span>
                      <strong>{col.totalStudents ?? col.studentsRegistered ?? 0}</strong>
                    </div>
                    <div className="compare-metric-cell">
                      <span>Rate (%)</span>
                      <strong>{ratePct}%</strong>
                    </div>
                    <div className="compare-metric-cell">
                      <span>Status</span>
                      <span
                        className={`perf-badge ${getStatusBadgeClass(getRateStatusTier(ratePct))}`}
                      >
                        <span className="perf-badge-dot" aria-hidden="true" />
                        {getRateStatusTier(ratePct)}
                      </span>
                    </div>
                    <div className="compare-metric-cell">
                      <span>Teams</span>
                      <strong>{col.teamCount ?? 0}</strong>
                    </div>
                    <div className="compare-metric-cell">
                      <span>Pending</span>
                      <strong>{col.pendingTotal ?? col.pendingCount ?? 0}</strong>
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
          performanceFilter={performanceFilter}
          onPerformanceChange={handlePerformanceChange}
          performanceCounts={data?.performanceCounts || {}}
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
                      className="sortable col-metric-sm"
                      title="Total submitted student registrations for this institution"
                      onClick={() => handleHeaderSort('submittedRegistrations')}
                    >
                      {renderSortHeader('Registrations', 'submittedRegistrations')}
                    </th>
                    <th
                      className="sortable col-metric-sm"
                      title="Pending payment or verification registrations"
                      onClick={() => handleHeaderSort('pendingTotal')}
                    >
                      {renderSortHeader('Pending', 'pendingTotal')}
                    </th>
                    <th
                      className="sortable col-metric-sm"
                      title="Counted only when payment_status is success and registrationCompleted is true"
                      onClick={() => handleHeaderSort('totalRegistrations')}
                    >
                      {renderSortHeader('Completed', 'totalRegistrations')}
                    </th>
                    <th className="sortable col-metric-sm" onClick={() => handleHeaderSort('completionRate')}>
                      {renderSortHeader('Rate (%)', 'completionRate')}
                    </th>
                    <th className="col-perf">Status</th>
                    {isAdminRole && <th className="col-action">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.items.length === 0 ? (
                    <tr>
                      <td colSpan={isAdminRole ? 11 : 10} className="empty-state">
                        {searchInput.trim() || districtFilter || performanceFilter !== 'all'
                          ? 'No institutions match the active location, performance, or search filters.'
                          : 'No participating colleges or registrations found yet.'}
                      </td>
                    </tr>
                  ) : (
                    data.items.map((item) => {
                      const totalRegs = item.totalRegistrations ?? 0;
                      const submittedRegs = item.submittedRegistrations ?? totalRegs;
                      const pendingCount =
                        item.pendingTotal ?? item.pendingCount ?? Math.max(0, submittedRegs - totalRegs);
                      const completedCount = item.completedCount ?? totalRegs;
                      const ratePct = getVerifiedRate(item);
                      const statusTier = getRateStatusTier(ratePct);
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
                          <td className="col-metric-sm">
                            <strong>{submittedRegs}</strong>
                          </td>
                          <td className="col-metric-sm">
                            <span>{pendingCount}</span>
                          </td>
                          <td className="col-metric-sm">
                            <strong>{completedCount}</strong>
                          </td>
                          <td className="col-metric-sm">
                            <strong>{ratePct}%</strong>
                          </td>
                          <td className="col-perf">
                            <span
                              className={`perf-badge ${getStatusBadgeClass(statusTier)}`}
                              title={`Status by Rate (%): High >= 70%, On Track 40-69.9%, Low 0.1-39.9%, Zero 0%`}
                            >
                              <span className="perf-badge-dot" aria-hidden="true" />
                              {statusTier}
                            </span>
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
              pagination={data.pagination}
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
