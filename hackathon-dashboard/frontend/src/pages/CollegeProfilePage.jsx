import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import CollegeAvatar from '../components/CollegeAvatar';
import { useAutoRefresh } from '../hooks/useAutoRefresh';

function computeStatusSummaryFallback(byStatus = [], rankInfo = null) {
  let completed = 0;
  let pending = 0;
  let confirmed = 0;
  let shortlisted = 0;
  let pendingVerification = 0;
  let waitlisted = 0;

  if (Array.isArray(byStatus) && byStatus.length > 0) {
    for (const item of byStatus) {
      const count = Number(item.count) || 0;
      const raw = String(item.label || '').trim().toLowerCase();
      if (raw === 'confirmed') confirmed += count;
      else if (raw === 'shortlisted') shortlisted += count;
      else if (raw === 'pending verification' || raw === 'pending') pendingVerification += count;
      else if (raw === 'waitlisted') waitlisted += count;

      if (
        raw.includes('confirm') ||
        raw.includes('complete') ||
        raw.includes('approve') ||
        raw.includes('verified') ||
        raw.includes('shortlist')
      ) {
        completed += count;
      } else {
        pending += count;
      }
    }
    return {
      completed,
      pending,
      overall: completed + pending,
      confirmed,
      shortlisted,
      pendingVerification,
      waitlisted
    };
  }

  const confirmedFromRank = Number(rankInfo?.confirmedCount) || 0;
  const shortlistedFromRank = Number(rankInfo?.shortlistedCount) || 0;
  const pendingFromRank = Number(rankInfo?.pendingCount) || 0;
  const waitlistedFromRank = Number(rankInfo?.waitlistedCount) || 0;
  completed = confirmedFromRank + shortlistedFromRank;
  pending = pendingFromRank + waitlistedFromRank;
  const overall = Math.max(completed + pending, Number(rankInfo?.totalRegistrations) || 0);

  return {
    completed,
    pending: overall > completed ? overall - completed : pending,
    overall,
    confirmed: confirmedFromRank,
    shortlisted: shortlistedFromRank,
    pendingVerification: pendingFromRank,
    waitlisted: waitlistedFromRank
  };
}

export default function CollegeProfilePage() {
  const { id } = useParams();
  const { user } = useAuth();

  const isAdminRole = user?.role === 'Admin' || user?.role === 'Super Admin';
  const targetCollegeId = isAdminRole ? id || '' : user?.collegeId || '';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeListTab, setActiveListTab] = useState('departments');

  const fetchProfile = useCallback(
    async ({ silent = false, force = false } = {}) => {
      if (!targetCollegeId) {
        setError('No institution selected. Please select a college from Dashboard Overview.');
        setLoading(false);
        return;
      }
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const result = await api.getCollegeById(targetCollegeId, { refresh: force });
        setData(result);
        if (silent) setError('');
      } catch (err) {
        if (!silent) {
          setError(err.message || 'Unable to load college profile.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [targetCollegeId]
  );

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  useAutoRefresh(fetchProfile, Boolean(targetCollegeId));

  const college = data?.college;
  const rankInfo = data?.rankInfo;
  const studentsRegistered = rankInfo?.studentsRegistered ?? rankInfo?.totalRegistrations ?? 0;
  const totalStudents =
    rankInfo?.totalStudents > 0 ? rankInfo.totalStudents : studentsRegistered;

  const teamCount = rankInfo?.teamCount ?? rankInfo?.totalTeams ?? 0;
  const individualCount = rankInfo?.individualCount ?? 0;
  const teamStudentsCount =
    rankInfo?.teamStudentsCount ??
    Math.max((rankInfo?.totalRegistrations ?? studentsRegistered) - individualCount, 0);

  const byStatusList = data?.analytics?.byStatus || [];
  const derivedStatus = computeStatusSummaryFallback(byStatusList, rankInfo);
  const apiStatus = data?.statusSummary;
  const hasValidApiStatus =
    apiStatus &&
    (apiStatus.overall > 0 || derivedStatus.overall === 0) &&
    apiStatus.completed + apiStatus.pending === apiStatus.overall;
  const statusSummary = hasValidApiStatus ? apiStatus : derivedStatus;
  const verifiedPct =
    statusSummary.overall > 0
      ? Number(((statusSummary.completed / statusSummary.overall) * 100).toFixed(1))
      : 0;

  const departments = data?.analytics?.byDepartment || [];
  const events = data?.analytics?.byEvent || [];
  const visibleItems = activeListTab === 'events' ? events : departments;

  return (
    <Layout
      title={college ? college.shortName : 'College Profile'}
      subtitle={college ? `${college.name} · ${college.code}` : 'Loading...'}
      onRefresh={fetchProfile}
      backTo="/dashboard"
      backLabel="Back to Dashboard Overview"
    >
      {loading && (
        <div className="loading-state">
          <span className="spinner" /> Loading college profile...
        </div>
      )}

      {!loading && error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!loading && !error && college && rankInfo && (
        <>
          <section className="kpi-grid kpi-grid-5">
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Overall Competition Rank</div>
              <div className="kpi-value">
                #{rankInfo.rank} of {rankInfo.totalParticipatingColleges}
              </div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Total Students</div>
              <div className="kpi-value">{totalStudents}</div>
              <div className="kpi-meta">{studentsRegistered} students registered</div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Teams</div>
              <div className="kpi-value">{teamCount}</div>
              <div className="kpi-meta">{teamStudentsCount} total students in teams</div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Individuals</div>
              <div className="kpi-value">{individualCount}</div>
              <div className="kpi-meta">Solo registrations</div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Rate (%)</div>
              <div className="kpi-value">{verifiedPct}%</div>
              <div className="kpi-meta">
                {statusSummary.completed} verified · {statusSummary.pending} pending
              </div>
            </div>
          </section>

          <section className="profile-grid">
            <div className="card">
              <div className="card-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <CollegeAvatar college={college} size={42} shape="hex" />
                  <h2 className="card-title">Institutional Details</h2>
                </div>
              </div>
              <div className="detail-list">
                <div className="detail-item detail-item-full">
                  <div className="detail-item-label">College Name</div>
                  <div className="detail-item-value">{college.name}</div>
                </div>
                <div className="detail-item">
                  <div className="detail-item-label">Institution Code</div>
                  <div className="detail-item-value">{college.code}</div>
                </div>
                <div className="detail-item">
                  <div className="detail-item-label">Institution Type</div>
                  <div className="detail-item-value">{college.type}</div>
                </div>
                <div className="detail-item">
                  <div className="detail-item-label">District</div>
                  <div className="detail-item-value">
                    {college.district && college.district !== 'Unknown'
                      ? college.district
                      : college.city && college.city !== '—'
                      ? college.city
                      : '—'}
                  </div>
                </div>
                <div className="detail-item">
                  <div className="detail-item-label">State</div>
                  <div className="detail-item-value">
                    {college.state && college.state !== '—' && college.state !== '-'
                      ? college.state
                      : college.district && college.district !== 'Unknown'
                      ? 'Andhra Pradesh'
                      : '—'}
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Authorized Representatives</h2>
              </div>
              <div className="teammates-list">
                {data.representatives.length === 0 ? (
                  <div className="empty-state">
                    No authorized representatives are currently assigned to this institution.
                  </div>
                ) : (
                  data.representatives.map((rep) => (
                    <div
                      key={rep.email}
                      className="teammate-item"
                      style={{ cursor: 'default' }}
                    >
                      <div>
                        <strong>{rep.fullName}</strong>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {rep.designation}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span className="role-pill">{rep.role}</span>
                        <div
                          style={{
                            fontSize: 12,
                            color: 'var(--text-secondary)',
                            marginTop: 4
                          }}
                        >
                          {rep.email}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          <section className="analytics-grid" style={{ marginBottom: 0 }}>
            <div className="card status-overview-card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Registration Status Overview</h2>
                  <p className="card-subtitle">
                    Live verification status across your college registrations
                  </p>
                </div>
              </div>

              <div className="status-summary-grid">
                <div className="status-summary-card status-summary-completed">
                  <div className="status-summary-top">
                    <span className="status-summary-badge">
                      <span className="status-summary-dot" aria-hidden="true" />
                      Completed
                    </span>
                  </div>
                  <div className="status-summary-value">{statusSummary.completed}</div>
                  <div className="status-summary-sub">Confirmed &amp; shortlisted</div>
                </div>

                <div className="status-summary-card status-summary-pending">
                  <div className="status-summary-top">
                    <span className="status-summary-badge">
                      <span className="status-summary-dot" aria-hidden="true" />
                      Pending
                    </span>
                  </div>
                  <div className="status-summary-value">{statusSummary.pending}</div>
                  <div className="status-summary-sub">Verification &amp; waitlisted</div>
                </div>

                <div className="status-summary-card status-summary-overall">
                  <div className="status-summary-top">
                    <span className="status-summary-badge">
                      <span className="status-summary-dot" aria-hidden="true" />
                      Overall
                    </span>
                  </div>
                  <div className="status-summary-value">{statusSummary.overall}</div>
                  <div className="status-summary-sub">Total registrations</div>
                </div>
              </div>

              <div className="status-overview-insights">
                <div className="status-progress-block">
                  <div className="status-progress-head">
                    <span>Verification Completion</span>
                    <strong>
                      {statusSummary.completed} / {statusSummary.overall} ({verifiedPct}%)
                    </strong>
                  </div>
                  <div className="status-progress-track" aria-hidden="true">
                    <div
                      className="status-progress-fill"
                      style={{ width: `${Math.min(100, Math.max(0, verifiedPct))}%` }}
                    />
                  </div>
                </div>

                <div className="status-split-grid">
                  <div className="status-split-item">
                    <span className="status-split-label">Team Participation</span>
                    <strong className="status-split-value">
                      {teamStudentsCount} students ({teamCount} teams)
                    </strong>
                  </div>
                  <div className="status-split-item">
                    <span className="status-split-label">Individual Entries</span>
                    <strong className="status-split-value">
                      {individualCount} solo registrations
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h2 className="card-title">
                  {activeListTab === 'events' ? 'Registered Events' : 'Departments'}
                </h2>
                <div className="pill-tabs" role="tablist" aria-label="Departments and Events">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeListTab === 'departments'}
                    className={`pill-tab ${activeListTab === 'departments' ? 'active' : ''}`}
                    onClick={() => setActiveListTab('departments')}
                  >
                    Departments
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeListTab === 'events'}
                    className={`pill-tab ${activeListTab === 'events' ? 'active' : ''}`}
                    onClick={() => setActiveListTab('events')}
                  >
                    Events
                  </button>
                </div>
              </div>
              {visibleItems.length === 0 ? (
                <div className="empty-state">
                  {activeListTab === 'events'
                    ? 'No registered event records available.'
                    : 'No department records available.'}
                </div>
              ) : (
                <ul className="department-only-list">
                  {visibleItems.map((entry) => (
                    <li key={entry.label} className="department-only-item">
                      <span className="department-only-dot" aria-hidden="true" />
                      <span>{entry.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </Layout>
  );
}
