import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
  const hasDataRef = useRef(false);

  const fetchProfile = useCallback(
    async ({ silent = false, force = false } = {}) => {
      if (!targetCollegeId) {
        setError('No institution selected. Please select a college from Dashboard Overview.');
        setLoading(false);
        return;
      }
      if (!silent) {
        if (!hasDataRef.current) setLoading(true);
        setError('');
      }
      try {
        const result = await api.getCollegeById(targetCollegeId, { refresh: force });
        setData(result);
        hasDataRef.current = true;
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
    hasDataRef.current = false;
    setData(null);
    setLoading(true);
    fetchProfile();
  }, [fetchProfile]);

  useAutoRefresh(fetchProfile, Boolean(targetCollegeId));

  const college = data?.college;
  const rankInfo = data?.rankInfo;
  const studentsRegistered = rankInfo?.studentsRegistered ?? rankInfo?.totalRegistrations ?? 0;
  const totalStudents =
    rankInfo?.totalStudents > 0 ? rankInfo.totalStudents : studentsRegistered;

  const byStatusList = data?.analytics?.byStatus || [];
  const derivedStatus = computeStatusSummaryFallback(byStatusList, rankInfo);
  const apiStatus = data?.statusSummary;
  const hasValidApiStatus =
    apiStatus &&
    (apiStatus.overall > 0 || derivedStatus.overall === 0) &&
    apiStatus.completed + apiStatus.pending === apiStatus.overall;
  const statusSummary = hasValidApiStatus ? apiStatus : derivedStatus;

  const tally = data?.tallySummary || {
    totalRegistrations: totalStudents,
    completedRegistrations: statusSummary.completed,
    pendingRegistrations: statusSummary.pending,
    totalStudents
  };

  const departments = data?.analytics?.byDepartment || [];
  const events = data?.analytics?.byEvent || [];
  const visibleItems = activeListTab === 'events' ? events : departments;
  const studentDetailsPath = isAdminRole
    ? `/colleges/${encodeURIComponent(targetCollegeId)}/students`
    : '';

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

      {!loading && college && rankInfo && (
        <>
          <section className="kpi-grid">
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Overall Competition Rank</div>
              <div className="kpi-value">
                {rankInfo.rank} of {rankInfo.totalParticipatingColleges}
              </div>
            </div>
            {isAdminRole ? (
              <Link
                className="kpi-card kpi-clickable"
                to={studentDetailsPath}
                aria-label={`Show student details for ${tally.totalStudents} students`}
                style={{ color: 'inherit', textDecoration: 'none' }}
              >
                <div className="kpi-label">Total Students</div>
                <div className="kpi-value">{tally.totalStudents}</div>
                <div className="kpi-meta">Click to view student details</div>
              </Link>
            ) : (
              <div className="kpi-card" style={{ cursor: 'default' }}>
                <div className="kpi-label">Total Students</div>
                <div className="kpi-value">{tally.totalStudents}</div>
              </div>
            )}
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Completed Registrations</div>
              <div className="kpi-value">{tally.completedRegistrations}</div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Pending</div>
              <div className="kpi-value">{tally.pendingRegistrations}</div>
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

          <section className="analytics-grid" style={{ gridTemplateColumns: '1fr', marginBottom: 0 }}>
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
