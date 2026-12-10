import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, formatDateTime } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Layout from '../components/Layout';
import PaginationBar from '../components/PaginationBar';
import SearchInputBox from '../components/SearchInputBox';
import { useSmoothSearch } from '../hooks/useSmoothSearch';

const ROLE_OPTIONS = [
  'Super Admin',
  'Admin',
  'TPO'
];

export default function SuperAdminUsersPage() {
  const { user: currentUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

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
    delayMs: 220,
    onSearchChange: () => setPage(1)
  });

  const [data, setData] = useState(null);
  const [colleges, setColleges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const hasDataRef = useRef(false);

  const [selectedIds, setSelectedIds] = useState([]);
  const [inspectUser, setInspectUser] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api
      .getColleges({ limit: 500, sortBy: 'collegeName', sortOrder: 'asc' })
      .then((res) => {
        const mapped = (res?.items || []).map((c) => ({
          id: c.collegeId || c.id,
          name: c.collegeName || c.name,
          code: c.code || '',
          district: c.district || ''
        }));
        setColleges(mapped);
      })
      .catch(() => {
        api
          .getRegistrationColleges()
          .then((res) => setColleges(res?.items || []))
          .catch(() => {});
      });
  }, []);

  const fetchUsers = useCallback(
    async ({ silent = false } = {}) => {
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
        const res = await api.getSuperAdminUsers(
          {
            search,
            role: roleFilter !== 'all' ? roleFilter : '',
            status: statusFilter !== 'all' ? statusFilter : '',
            page,
            limit: 20
          },
          signal ? { signal } : {}
        );
        if (signal?.aborted) return;
        hasDataRef.current = true;
        setData(res);
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) return;
        if (!silent) {
          setError(err.message || 'Unable to load user accounts.');
        }
      } finally {
        if (!silent && !signal?.aborted) {
          setLoading(false);
          setSearching(false);
        }
      }
    },
    [search, roleFilter, statusFilter, page, nextAbortSignal]
  );

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  function openInspector(item) {
    setInspectUser(item);
    setEditForm({
      fullName: item.fullName || '',
      phone: item.phone || '',
      role: item.role || 'TPO',
      collegeId: item.collegeId || '',
      isActive: Boolean(item.isActive),
      accountActivated: Boolean(item.accountActivated),
      reset2fa: false
    });
  }

  async function handleSaveUser(e) {
    e.preventDefault();
    if (!inspectUser || !editForm) return;
    setSaving(true);
    try {
      const payload = {
        fullName: editForm.fullName,
        phone: editForm.phone,
        role: editForm.role,
        isActive: editForm.isActive,
        accountActivated: editForm.accountActivated,
        reset2fa: editForm.reset2fa
      };
      if (editForm.role === 'Admin' || editForm.role === 'Super Admin') {
        payload.collegeId = null;
      } else if (!inspectUser.collegeId && editForm.collegeId) {
        payload.collegeId = editForm.collegeId;
      }
      const res = await api.updateSuperAdminUser(inspectUser.email, payload);
      showToast(`Updated account for ${res.user.email}.`);
      setInspectUser(null);
      setEditForm(null);
      await fetchUsers({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to update user account.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendSingleInvite() {
    if (!inspectUser || sendingInvite) return;
    setSendingInvite(true);
    try {
      const res = await api.sendMailInvitations({ emails: [inspectUser.email] });
      if (res?.sentCount > 0) {
        showToast(`Invitation sent to ${inspectUser.email}.`);
        setInspectUser((prev) =>
          prev
            ? {
                ...prev,
                invitationSent: true,
                invitationSentAt: new Date().toISOString()
              }
            : prev
        );
        await fetchUsers({ silent: true });
      } else {
        const failReason = res?.failed?.[0]?.reason || 'Unable to send invitation.';
        showToast(failReason, 'error');
      }
    } catch (err) {
      showToast(err.message || 'Unable to send invitation.', 'error');
    } finally {
      setSendingInvite(false);
    }
  }

  async function handleCopyEmail(emailText) {
    try {
      await navigator.clipboard.writeText(emailText);
      showToast(`Copied ${emailText}`);
    } catch (_err) {
      showToast('Unable to copy email automatically.', 'error');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.bulk) {
        const res = await api.bulkDeleteSuperAdminUsers({ emails: selectedIds });
        showToast(`${res.deletedCount} user account(s) permanently deleted.`);
        setSelectedIds([]);
      } else {
        await api.deleteSuperAdminUser(deleteTarget.email);
        showToast(`Deleted user account ${deleteTarget.email}.`);
      }
      setDeleteTarget(null);
      setInspectUser(null);
      await fetchUsers({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to delete user account.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  async function handleQuickToggleAccess(item) {
    try {
      await api.updateSuperAdminUser(item.email, { isActive: !item.isActive });
      showToast(
        !item.isActive
          ? `Restored access for ${item.email}.`
          : `Removed access for ${item.email}.`
      );
      await fetchUsers({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to change access.', 'error');
    }
  }

  const items = data?.items || [];
  const summary = data?.summary || {};
  const selectableEmails = items.filter((u) => u.email !== currentUser?.email).map((u) => u.email);
  const allSelected =
    selectableEmails.length > 0 && selectableEmails.every((em) => selectedIds.includes(em));

  return (
    <Layout
      title="Super Admin · User Control"
      subtitle="Full visibility and control over all registered accounts, roles, 2FA status, access, and permanent deletion"
      onRefresh={() => fetchUsers()}
      backTo="/dashboard"
      backLabel="Back to Dashboard Overview"
    >
      <section className="kpi-grid kpi-grid-structured" style={{ marginBottom: 18 }}>
        <div className="kpi-card kpi-tone-indigo" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Total Accounts
          </div>
          <div className="kpi-value">{summary.total ?? 0}</div>
          <div className="kpi-meta">All dashboard users</div>
        </div>
        <div className="kpi-card kpi-tone-emerald" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Active Accounts
          </div>
          <div className="kpi-value">{summary.active ?? 0}</div>
          <div className="kpi-meta">{summary.activated ?? 0} activated</div>
        </div>
        <div className="kpi-card kpi-tone-amber" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Access Removed
          </div>
          <div className="kpi-value">{summary.accessRemoved ?? 0}</div>
          <div className="kpi-meta">Blocked from portal</div>
        </div>
        <div className="kpi-card kpi-tone-sky" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Invitations Sent
          </div>
          <div className="kpi-value">{summary.invitationSent ?? 0}</div>
          <div className="kpi-meta">{summary.invitationNotSent ?? 0} pending invite</div>
        </div>
      </section>

      <section className="card">
        <div className="card-header mgmt-card-header">
          <div>
            <h2 className="card-title">All User Accounts</h2>
            <p className="card-subtitle">
              Inspect full details, edit role/institution, reset 2FA, toggle access, or permanently delete
            </p>
          </div>
          {selectedIds.length > 0 && (
            <button
              type="button"
              className="btn confirm-signout-btn"
              onClick={() => setDeleteTarget({ bulk: true })}
            >
              Delete Selected ({selectedIds.length})
            </button>
          )}
        </div>

        <div className="mgmt-filter-row">
          <SearchInputBox
            value={searchInput}
            onChange={setSearchInput}
            onClear={clearSearch}
            onSubmit={flushSearch}
            searching={searching || isTyping}
            placeholder="Search name, email, phone, college, user ID..."
            ariaLabel="Search user accounts"
            style={{ flex: '1 1 260px' }}
          />

          <select
            className="mgmt-select"
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Roles</option>
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            className="mgmt-select"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="removed">Access Removed</option>
            <option value="activated">Activated</option>
            <option value="not_activated">Not Activated</option>
          </select>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {loading && !data && (
          <div className="loading-state">
            <span className="spinner" /> Loading user accounts...
          </div>
        )}

        {data && (
          <>
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 42, textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        className="compare-tick-checkbox"
                        checked={allSelected}
                        onChange={() => {
                          if (allSelected) {
                            setSelectedIds((prev) =>
                              prev.filter((em) => !selectableEmails.includes(em))
                            );
                          } else {
                            setSelectedIds((prev) =>
                              Array.from(new Set([...prev, ...selectableEmails]))
                            );
                          }
                        }}
                        aria-label="Select all users"
                      />
                    </th>
                    <th style={{ width: 64, textAlign: 'center' }}>Sl.No</th>
                    <th>User Details</th>
                    <th>Phone &amp; Role</th>
                    <th>Institution</th>
                    <th>2FA &amp; Logins</th>
                    <th>Status</th>
                    <th>Control Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="empty-state">
                        No user accounts match the current filters.
                      </td>
                    </tr>
                  ) : (
                    items.map((item, idx) => {
                      const isSelf = item.email === currentUser?.email;
                      const isSelected = selectedIds.includes(item.email);
                      const serialNo =
                        ((data?.pagination?.page || page) - 1) * (data?.pagination?.limit || 20) +
                        idx +
                        1;
                      return (
                        <tr key={item.email} className={isSelected ? 'compared-row' : ''}>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              className="compare-tick-checkbox"
                              disabled={isSelf}
                              checked={isSelected}
                              onChange={() =>
                                setSelectedIds((prev) =>
                                  prev.includes(item.email)
                                    ? prev.filter((e) => e !== item.email)
                                    : [...prev, item.email]
                                )
                              }
                              aria-label={`Select ${item.email}`}
                            />
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 600 }}>
                            {serialNo}
                          </td>
                          <td>
                            <div>
                              <strong>{item.fullName}</strong>
                            </div>
                            <div className="mgmt-subtext">{item.email}</div>
                            <div className="mgmt-subtext">
                              <code>{item.id}</code> · {item.source}
                            </div>
                          </td>
                          <td>
                            <div>{item.phone || '—'}</div>
                            <div>
                              <span className="role-pill" style={{ marginTop: 4 }}>
                                {item.role}
                              </span>
                            </div>
                          </td>
                          <td>{item.collegeName || '—'}</td>
                          <td>
                            <div>
                              {item.totpEnabled ? (
                                <span className="mgmt-badge mgmt-badge-success">2FA Linked</span>
                              ) : (
                                <span className="mgmt-badge mgmt-badge-neutral">No 2FA</span>
                              )}
                            </div>
                            <div className="mgmt-subtext" style={{ marginTop: 4 }}>
                              {item.loginCount} login(s) ·{' '}
                              {item.lastLoginAt ? formatDateTime(item.lastLoginAt) : 'Never logged in'}
                            </div>
                          </td>
                          <td>
                            {!item.isActive ? (
                              <span className="mgmt-badge mgmt-badge-danger">Access Removed</span>
                            ) : item.accountActivated ? (
                              <span className="mgmt-badge mgmt-badge-success">Activated</span>
                            ) : (
                              <span className="mgmt-badge mgmt-badge-warning">Not Activated</span>
                            )}
                          </td>
                          <td>
                            <div className="mgmt-row-actions">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => openInspector(item)}
                              >
                                Manage
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={isSelf}
                                onClick={() => handleQuickToggleAccess(item)}
                              >
                                {item.isActive ? 'Remove Access' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-sm"
                                disabled={isSelf}
                                onClick={() => setDeleteTarget({ bulk: false, email: item.email })}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <PaginationBar pagination={data.pagination} onPageChange={setPage} />
          </>
        )}
      </section>

      {inspectUser && editForm && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => !saving && setInspectUser(null)}
        >
          <div
            className="confirm-modal mgmt-modal mgmt-modal-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="superAdminManageTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="superAdminManageTitle" className="confirm-modal-title">
              Full Account Control · {inspectUser.email}
            </h2>
            <div className="mgmt-meta-grid">
              <div>
                <span>User ID</span>
                <strong>{inspectUser.id}</strong>
              </div>
              <div>
                <span>Source</span>
                <strong>{inspectUser.source}</strong>
              </div>
              <div>
                <span>Access Scope</span>
                <strong>{inspectUser.accessScopeLabel || inspectUser.role}</strong>
              </div>
              <div>
                <span>Last Login</span>
                <strong>
                  {inspectUser.lastLoginAt ? formatDateTime(inspectUser.lastLoginAt) : 'Never'} ({inspectUser.loginCount})
                </strong>
              </div>
              <div>
                <span>Invitation</span>
                <strong>
                  {inspectUser.invitationSent
                    ? `Sent${inspectUser.invitationSentAt ? ` · ${formatDateTime(inspectUser.invitationSentAt)}` : ''}`
                    : 'Not Sent'}
                </strong>
              </div>
              <div>
                <span>2FA Authenticator</span>
                <strong>{inspectUser.totpEnabled ? 'Enabled' : 'Not Linked'}</strong>
              </div>
              <div>
                <span>Created</span>
                <strong>{formatDateTime(inspectUser.createdAt)}</strong>
              </div>
              <div>
                <span>Last Updated</span>
                <strong>{formatDateTime(inspectUser.updatedAt)}</strong>
              </div>
            </div>

            <div className="mgmt-quick-actions" aria-label="Quick Account Actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleCopyEmail(inspectUser.email)}
              >
                Copy Email
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={sendingInvite || !inspectUser.isActive}
                title={
                  !inspectUser.isActive
                    ? 'Activate account access first to send an invitation'
                    : 'Send or resend portal invitation link'
                }
                onClick={handleSendSingleInvite}
              >
                {sendingInvite
                  ? 'Sending Invite...'
                  : inspectUser.invitationSent
                  ? 'Resend Invitation'
                  : 'Send Invitation'}
              </button>
              {inspectUser.collegeId && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const targetCol = inspectUser.collegeId;
                    setInspectUser(null);
                    navigate(`/colleges/${encodeURIComponent(targetCol)}`);
                  }}
                >
                  View Institution Profile
                </button>
              )}
            </div>

            <form onSubmit={handleSaveUser} className="mgmt-modal-form">
              <label className="mgmt-field-label">
                Full Name
                <input
                  type="text"
                  className="mgmt-input"
                  value={editForm.fullName}
                  onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                  required
                />
              </label>

              <label className="mgmt-field-label">
                Phone Number
                <input
                  type="tel"
                  className="mgmt-input"
                  value={editForm.phone}
                  onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
                />
              </label>

              <label className="mgmt-field-label">
                Role
                <select
                  className="mgmt-input"
                  value={editForm.role}
                  onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value }))}
                  disabled={inspectUser.email === currentUser?.email}
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              {editForm.role !== 'Admin' && editForm.role !== 'Super Admin' && (
                <label className="mgmt-field-label">
                  Assigned Institution
                  {inspectUser.collegeId || inspectUser.collegeName ? (
                    <input
                      type="text"
                      className="mgmt-input mgmt-readonly-input"
                      value={`${inspectUser.collegeCode ? `${inspectUser.collegeCode} · ` : ''}${inspectUser.collegeName || inspectUser.collegeId}`}
                      readOnly
                    />
                  ) : (
                    <select
                      className="mgmt-input"
                      value={editForm.collegeId}
                      onChange={(e) => setEditForm((p) => ({ ...p, collegeId: e.target.value }))}
                    >
                      <option value="">Unassigned</option>
                      {colleges.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              )}

              <div className="mgmt-checkbox-row">
                <label className="mgmt-check-label">
                  <input
                    type="checkbox"
                    checked={editForm.isActive}
                    disabled={inspectUser.email === currentUser?.email}
                    onChange={(e) => setEditForm((p) => ({ ...p, isActive: e.target.checked }))}
                  />
                  <span>Website Access Active</span>
                </label>

                <label className="mgmt-check-label">
                  <input
                    type="checkbox"
                    checked={editForm.accountActivated}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, accountActivated: e.target.checked }))
                    }
                  />
                  <span>Account Activated</span>
                </label>

                {inspectUser.totpEnabled && (
                  <label className="mgmt-check-label">
                    <input
                      type="checkbox"
                      checked={editForm.reset2fa}
                      onChange={(e) => setEditForm((p) => ({ ...p, reset2fa: e.target.checked }))}
                    />
                    <span>Reset 2FA QR</span>
                  </label>
                )}
              </div>

              <div className="confirm-modal-actions">
                {inspectUser.email !== currentUser?.email && (
                  <button
                    type="button"
                    className="btn btn-danger-outline"
                    disabled={saving}
                    onClick={() => setDeleteTarget({ bulk: false, email: inspectUser.email })}
                  >
                    Delete Account
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={() => setInspectUser(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="superDeleteDialogTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="superDeleteDialogTitle" className="confirm-modal-title">
              Permanently Delete User Account?
            </h2>
            <p className="confirm-modal-text">
              {deleteTarget.bulk
                ? `This will permanently delete ${selectedIds.length} selected user account(s) and revoke all active sessions.`
                : `This will permanently delete ${deleteTarget.email} and revoke all active sessions.`}
            </p>
            <div className="confirm-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn confirm-signout-btn"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
