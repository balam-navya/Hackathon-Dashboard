import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Layout from '../components/Layout';
import CollegeAvatar from '../components/CollegeAvatar';
import CollegeLeaderboardSection from '../components/CollegeLeaderboardSection';
import { useAutoRefresh } from '../hooks/useAutoRefresh';

const BADGE_TONES = ['amber', 'slate', 'orange', 'dark'];

function getOrdinalSup(rank) {
  if (rank === 1) return 'st';
  if (rank === 2) return 'nd';
  if (rank === 3) return 'rd';
  return 'th';
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedCollegeId = searchParams.get('collegeId') || '';

  const [data, setData] = useState(null);
  const [rankedPreview, setRankedPreview] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const hasDataRef = useRef(false);

  const isAdminRole = user?.role === 'Admin' || user?.role === 'Super Admin';
  const isAdminOverview = isAdminRole && !requestedCollegeId;

  const fetchSummary = useCallback(
    async ({ silent = false, force = false } = {}) => {
      if (!user) return;
      if (!silent) {
        if (!hasDataRef.current) setLoading(true);
        setError('');
      }
      try {
        const summaryResult = isAdminOverview
          ? await api.getAdminSummary({ refresh: force })
          : await api.getDashboardSummary(requestedCollegeId, { refresh: force });
        const preview = isAdminOverview
          ? summaryResult?.leaderboardPreview
          : summaryResult?.leaderboard;
        setData(summaryResult);
        setRankedPreview(Array.isArray(preview) ? preview : []);
        hasDataRef.current = true;
        if (force) {
          setRefreshTick((prev) => prev + 1);
        }
        if (silent) setError('');
      } catch (err) {
        if (!silent) {
          setError(err.message || 'Unable to load dashboard summary.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [user, isAdminOverview, requestedCollegeId]
  );

  useEffect(() => {
    if (user) {
      hasDataRef.current = false;
      setData(null);
      setRankedPreview([]);
      setLoading(true);
      fetchSummary();
    }
  }, [user, fetchSummary]);

  useAutoRefresh(fetchSummary, Boolean(user));

  const subtitle = isAdminOverview
    ? 'National Level Tech Hackathon · All Participating Institutions'
    : data?.collegePosition
    ? `${data.collegePosition.collegeName} (${data.collegePosition.code})`
    : 'Loading...';

  const rankedList = rankedPreview.length
    ? rankedPreview
    : data?.leaderboard?.length
    ? data.leaderboard
    : data?.topThree || [];

  const topThree = rankedList.slice(0, 3);
  const nextFour = rankedList.slice(3, 7);
  const pos = data?.collegePosition || {};

  function handleCollegeCardClick(collegeId) {
    if (isAdminRole) {
      navigate(`/colleges/${encodeURIComponent(collegeId)}`);
    } else if (collegeId === user?.collegeId || collegeId === pos.collegeId) {
      navigate('/college-profile');
    } else {
      showToast('Access to detailed college profiles is restricted to your assigned institution.');
    }
  }

  function handleCardKeyDown(e, collegeId) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleCollegeCardClick(collegeId);
    }
  }

  return (
    <Layout
      title="Dashboard Overview"
      subtitle={subtitle}
      onRefresh={fetchSummary}
      backTo={requestedCollegeId ? '/dashboard' : ''}
      backLabel="Back to Dashboard Overview"
    >
      {loading && (
        <div className="loading-state">
          <span className="spinner" /> Loading dashboard...
        </div>
      )}

      {!loading && error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!loading && data && (
        <div className="overview-showcase">
          {/* Top 3 Podium Cards */}
          <section className="podium-stage" aria-label="Top 3 Performing Colleges">
            <div className="podium-grid">
              {topThree.map((item, idx) => {
                const displayRank = item.rank || idx + 1;
                const tierClass = idx < 3 ? `podium-tier-${idx + 1}` : 'podium-tier-3';
                const isMine = !isAdminOverview && item.collegeId === pos.collegeId;
                const cleanDistrict =
                  item.district && item.district !== 'Unknown'
                    ? item.district
                    : item.city && item.city !== '—'
                    ? item.city
                    : 'District N/A';
                const cleanState =
                  item.state && item.state !== '—' && item.state !== '-'
                    ? item.state
                    : item.district && item.district !== 'Unknown'
                    ? 'Andhra Pradesh'
                    : 'State N/A';
                return (
                  <article
                    key={item.collegeId}
                    className={`podium-card ${tierClass}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleCollegeCardClick(item.collegeId)}
                    onKeyDown={(e) => handleCardKeyDown(e, item.collegeId)}
                  >
                    <div className="podium-card-banner">
                      <span className="podium-rank-watermark" aria-hidden="true">
                        {displayRank}
                        <sup>{getOrdinalSup(displayRank)}</sup>
                      </span>
                    </div>

                    <div className="podium-card-body">
                      <div className="podium-identity-row">
                        <CollegeAvatar college={item} size={58} shape="hex" />

                        <div className="podium-badges">
                          <span className="podium-code-pill">{item.code}</span>
                        </div>
                      </div>

                      <div className="podium-main-row">
                        <div className="podium-college-meta">
                          <h3 className="podium-college-name">{item.collegeName}</h3>
                          <div className="podium-college-subrow">
                            <span className="podium-location-line">
                              <span className="podium-college-city">{cleanDistrict}</span>
                              <span className="podium-location-sep" aria-hidden="true">·</span>
                              <span className="podium-college-state">{cleanState}</span>
                            </span>
                            {isMine && <span className="podium-mine-tag">Your College</span>}
                          </div>
                        </div>
                        <div className="podium-count-box">
                          <span className="podium-count-label">Completed Registrations</span>
                          <span className="podium-inline-count">
                            {item.totalRegistrations ?? 0}
                          </span>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Ranks 4, 5, 6, 7 Highlight Cards (Rank, Full College Name, and Registered Count) */}
          {nextFour.length > 0 && (
            <section className="highlight-stats-grid" aria-label="Ranks 4 to 7 Colleges">
              {nextFour.map((item, idx) => {
                const isMine = !isAdminOverview && item.collegeId === pos.collegeId;
                return (
                  <div
                    key={item.collegeId}
                    className={`highlight-stat-card ${isMine ? 'is-mine' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleCollegeCardClick(item.collegeId)}
                    onKeyDown={(e) => handleCardKeyDown(e, item.collegeId)}
                  >
                    <CollegeAvatar
                      college={item}
                      size={44}
                      shape="circle"
                      badgeTone={BADGE_TONES[idx % BADGE_TONES.length]}
                    />
                    <div className="highlight-stat-text">
                      <div className="highlight-stat-label">Rank #{item.rank}</div>
                      <div className="highlight-stat-sublabel" title={item.collegeName}>
                        {item.collegeName}
                      </div>
                    </div>
                    <div className="highlight-stat-right">
                      <div className="highlight-stat-value">
                        {item.totalRegistrations ?? item.studentsRegistered ?? 0}
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Summary KPI Overview above Rank Table */}
          {isAdminOverview && data.overview && (
            <section className="dashboard-summary-section" aria-label="Registration Overview Metrics">
              <div className="dashboard-section-head">
                <div>
                  <h2 className="dashboard-section-title">Portal Summary</h2>
                  <p className="dashboard-section-subtitle">Live institution, registration, and verification counts across the database</p>
                </div>
              </div>
              <div className="kpi-grid kpi-grid-structured">
                <div className="kpi-card kpi-tone-indigo" style={{ cursor: 'default' }}>
                  <div className="kpi-label">
                    <span className="kpi-dot" aria-hidden="true" />
                    Total Colleges
                  </div>
                  <div className="kpi-value">{data.overview.totalParticipatingColleges ?? 0}</div>
                  <div className="kpi-meta">Participating institutions</div>
                </div>
                <div className="kpi-card kpi-tone-sky" style={{ cursor: 'default' }}>
                  <div className="kpi-label">
                    <span className="kpi-dot" aria-hidden="true" />
                    Total Registrations
                  </div>
                  <div className="kpi-value">{data.overview.totalRegistrations ?? 0}</div>
                  <div className="kpi-meta">All registered entries</div>
                </div>
                <div className="kpi-card kpi-tone-emerald" style={{ cursor: 'default' }}>
                  <div className="kpi-label">
                    <span className="kpi-dot" aria-hidden="true" />
                    Completed Registrations
                  </div>
                  <div className="kpi-value">{data.overview.completedCount ?? 0}</div>
                  <div className="kpi-meta">Payment success &amp; completed</div>
                </div>
                <div className="kpi-card kpi-tone-amber" style={{ cursor: 'default' }}>
                  <div className="kpi-label">
                    <span className="kpi-dot" aria-hidden="true" />
                    Pending
                  </div>
                  <div className="kpi-value">{data.overview.pendingCount ?? 0}</div>
                  <div className="kpi-meta">Verification &amp; waitlisted</div>
                </div>
              </div>
            </section>
          )}

          {/* Your College Position Banner + Searchable/Filterable Leaderboard Table */}
          <CollegeLeaderboardSection
            refreshTrigger={refreshTick}
            onCollegeDeleted={() => fetchSummary({ silent: true, force: true })}
          />
        </div>
      )}
    </Layout>
  );
}
