import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import SearchInputBox from '../components/SearchInputBox';
import { useAutoRefresh } from '../hooks/useAutoRefresh';

export default function CollegeStudentsPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const isAdminRole = user?.role === 'Admin' || user?.role === 'Super Admin';
  const targetCollegeId = isAdminRole ? id || '' : '';
  const profilePath = `/colleges/${encodeURIComponent(targetCollegeId)}`;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const hasDataRef = useRef(false);
  const [studentFilter, setStudentFilter] = useState('all');
  const [studentSearch, setStudentSearch] = useState('');
  const deferredStudentSearch = useDeferredValue(studentSearch);

  const fetchProfile = useCallback(
    async ({ silent = false, force = false } = {}) => {
      if (!isAdminRole) {
        setLoading(false);
        return;
      }
      if (!targetCollegeId) {
        setError('No institution selected. Please return to the college profile.');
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
          setError(err.message || 'Unable to load student details.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [isAdminRole, targetCollegeId]
  );

  useEffect(() => {
    if (!isAdminRole) return;
    hasDataRef.current = false;
    setData(null);
    setLoading(true);
    fetchProfile();
  }, [fetchProfile, isAdminRole]);

  useAutoRefresh(fetchProfile, isAdminRole && Boolean(targetCollegeId));

  const college = data?.college;
  const rankInfo = data?.rankInfo;
  const tally = data?.tallySummary || {};
  const totalStudents =
    tally.totalStudents ?? rankInfo?.totalStudents ?? rankInfo?.studentsRegistered ?? 0;
  const completedRegistrations =
    tally.completedRegistrations ?? rankInfo?.completedCount ?? rankInfo?.totalRegistrations ?? 0;
  const pendingRegistrations =
    tally.pendingRegistrations ?? rankInfo?.pendingTotal ?? rankInfo?.pendingCount ?? 0;
  const studentRecords = useMemo(
    () => [
      ...(Array.isArray(data?.teams)
        ? data.teams.flatMap((team, teamIndex) => {
            const registrationId = team.registrationId || team.teamId || `team-${teamIndex}`;
            const teamStatus = {
              isCompleted: team.isCompleted,
              status: team.status
            };
            const leader = team.leader || {};

            return [
              {
                ...leader,
                ...teamStatus,
                id: `${registrationId}-leader`,
                fullName: leader.name || '—',
                college: leader.college || college?.name || '—',
                registrationType: 'team',
                teamName: team.teamName || '—',
                teamRole: 'Team Leader'
              },
              ...(Array.isArray(team.teamMembers) ? team.teamMembers : []).map((member, index) => ({
                ...member,
                ...teamStatus,
                id: `${registrationId}-member-${index}`,
                fullName: member.name || '—',
                college: member.college || college?.name || '—',
                registrationType: 'team',
                teamName: team.teamName || '—',
                teamRole: `Member ${index + 1}`
              }))
            ];
          })
        : []),
      ...(Array.isArray(data?.individuals)
        ? data.individuals.map((individual, index) => ({
            ...individual,
            id: individual.registrationId || `individual-${index}`,
            fullName: individual.fullName || '—',
            college: individual.college || college?.name || '—',
            registrationType: 'individual'
          }))
        : [])
    ],
    [college?.name, data?.individuals, data?.teams]
  );
  const filteredStudentRecords = useMemo(() => {
    const searchTerm = deferredStudentSearch.trim().toLowerCase();
    return studentRecords.filter((student) => {
      if (studentFilter === 'completed' && !student.isCompleted) return false;
      if (studentFilter === 'pending' && student.isCompleted) return false;
      if (!searchTerm) return true;

      return [
        student.fullName,
        student.email,
        student.phone,
        student.rollNumber,
        student.branch,
        student.department,
        student.currentYear,
        student.college,
        student.teamName,
        student.teamRole,
        student.participantId,
        student.registrationId
      ].some((value) => String(value || '').toLowerCase().includes(searchTerm));
    });
  }, [deferredStudentSearch, studentFilter, studentRecords]);
  const teamStudents = filteredStudentRecords.filter(
    (student) => student.registrationType === 'team'
  );
  const individualStudents = filteredStudentRecords.filter(
    (student) => student.registrationType === 'individual'
  );

  const renderStudentTable = (records, includeTeamDetails = false) => (
    <div className="table-wrapper">
      <table className="data-table">
        <thead>
          <tr>
            <th>#</th>
            {includeTeamDetails && (
              <>
                <th>Team</th>
                <th>Role</th>
              </>
            )}
            <th>Student Name</th>
            <th>Email</th>
            <th>Phone</th>
            <th>Roll No.</th>
            <th>Branch / Dept</th>
            <th>Year</th>
            <th>College</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {records.map((student, index) => (
            <tr key={student.id}>
              <td>{index + 1}</td>
              {includeTeamDetails && (
                <>
                  <td>{student.teamName}</td>
                  <td>{student.teamRole}</td>
                </>
              )}
              <td><strong>{student.fullName}</strong></td>
              <td>{student.email || '—'}</td>
              <td>{student.phone || '—'}</td>
              <td>{student.rollNumber || '—'}</td>
              <td>{student.branch || student.department || '—'}</td>
              <td>{student.currentYear || '—'}</td>
              <td>{student.college || '—'}</td>
              <td>
                <span
                  className={`status-badge ${
                    student.isCompleted ? 'status-completed' : 'status-pending'
                  }`}
                >
                  {student.status || (student.isCompleted ? 'Completed' : 'Pending')}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  if (!isAdminRole) {
    return <Navigate to="/college-profile" replace />;
  }

  return (
    <Layout
      title={college ? `${college.shortName} Student Details` : 'Student Details'}
      subtitle={college ? `${college.name} · ${college.code}` : 'Loading student details...'}
      onRefresh={fetchProfile}
      backTo={profilePath}
      backLabel="Back to College Profile"
    >
      {loading && (
        <div className="loading-state">
          <span className="spinner" /> Loading student details...
        </div>
      )}

      {!loading && error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!loading && college && (
        <>
          <section className="kpi-grid">
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Overall Competition Rank</div>
              <div className="kpi-value">
                {rankInfo?.rank ?? '—'} of {rankInfo?.totalParticipatingColleges ?? '—'}
              </div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Total Students</div>
              <div className="kpi-value">{totalStudents}</div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Completed Registrations</div>
              <div className="kpi-value">{completedRegistrations}</div>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <div className="kpi-label">Pending</div>
              <div className="kpi-value">{pendingRegistrations}</div>
            </div>
          </section>

          <section className="card profile-drilldown-card">
            <div className="card-header drilldown-header">
              <h2 className="card-title">Student Details</h2>
              <div className="pill-tabs" role="tablist" aria-label="Filter student details">
                {['all', 'completed', 'pending'].map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    role="tab"
                    aria-selected={studentFilter === filter}
                    className={`pill-tab ${studentFilter === filter ? 'active' : ''}`}
                    onClick={() => setStudentFilter(filter)}
                  >
                    {filter === 'all' ? 'All' : filter === 'completed' ? 'Completed' : 'Pending'}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ maxWidth: 440, marginBottom: 16 }}>
              <SearchInputBox
                id="college-student-search"
                value={studentSearch}
                onChange={setStudentSearch}
                onClear={() => setStudentSearch('')}
                placeholder="Search name, email, roll number, team..."
                ariaLabel="Search college student details"
                searching={studentSearch !== deferredStudentSearch}
              />
            </div>
            {filteredStudentRecords.length === 0 ? (
              <div className="empty-state">
                {studentSearch.trim()
                  ? 'No student details match your search.'
                  : `No ${studentFilter === 'all' ? '' : `${studentFilter} `}student details available.`}
              </div>
            ) : (
              <>
                {teamStudents.length > 0 && (
                  <section>
                    <h3 className="card-title">Team Students</h3>
                    {renderStudentTable(teamStudents, true)}
                  </section>
                )}
                {individualStudents.length > 0 && (
                  <section>
                    <h3 className="card-title">Individual Students</h3>
                    {renderStudentTable(individualStudents)}
                  </section>
                )}
              </>
            )}
          </section>
        </>
      )}
    </Layout>
  );
}
