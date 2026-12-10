import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, formatDateTime } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Layout from '../components/Layout';
import PaginationBar from '../components/PaginationBar';
import SearchInputBox from '../components/SearchInputBox';
import CollegeSearchSelect from '../components/CollegeSearchSelect';
import { useSmoothSearch } from '../hooks/useSmoothSearch';

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export default function AdminMailsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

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

  // Delete Mail selection mode
  const [deleteMode, setDeleteMode] = useState(false);
  const [selectedEmails, setSelectedEmails] = useState([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [accessChangeTarget, setAccessChangeTarget] = useState(null);

  // Add Single Mail modal
  const [singleModalOpen, setSingleModalOpen] = useState(false);
  const [singleEmail, setSingleEmail] = useState('');
  const [singleName, setSingleName] = useState('');
  const [singlePhone, setSinglePhone] = useState('');
  const [singleRole, setSingleRole] = useState('TPO');
  const [singleCollegeId, setSingleCollegeId] = useState('');
  const [singleCustomCollegeName, setSingleCustomCollegeName] = useState('');
  const [addingSingle, setAddingSingle] = useState(false);

  // Add Bulk Mail modal
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkFile, setBulkFile] = useState(null);
  const [bulkDefaultRole, setBulkDefaultRole] = useState('TPO');
  const [bulkCollegeId, setBulkCollegeId] = useState('');
  const [addingBulk, setAddingBulk] = useState(false);
  const [bulkSummary, setBulkSummary] = useState(null);

  const [invitingKey, setInvitingKey] = useState('');
  const [togglingEmail, setTogglingEmail] = useState('');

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
  }, [user?.role]);

  const fetchMails = useCallback(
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
        const res = await api.getAdminMails(
          {
            search,
            role: roleFilter !== 'all' ? roleFilter : '',
            status: statusFilter !== 'all' ? statusFilter : '',
            page,
            limit: 15
          },
          signal ? { signal } : {}
        );
        if (signal?.aborted) return;
        hasDataRef.current = true;
        setData(res);
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) return;
        if (!silent) {
          setError(err.message || 'Unable to load mail list.');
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
    fetchMails();
  }, [fetchMails]);

  function toggleEmailSelection(email) {
    setSelectedEmails((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]
    );
  }

  function toggleSelectAllVisible() {
    const visibleSelectable = (data?.items || [])
      .filter((item) => item.email !== user?.email)
      .map((item) => item.email);
    const allSelected =
      visibleSelectable.length > 0 &&
      visibleSelectable.every((em) => selectedEmails.includes(em));
    if (allSelected) {
      setSelectedEmails((prev) => prev.filter((em) => !visibleSelectable.includes(em)));
    } else {
      setSelectedEmails((prev) => Array.from(new Set([...prev, ...visibleSelectable])));
    }
  }

  const isSingleAdminRole = singleRole === 'Admin' || singleRole === 'Super Admin';

  async function handleAddSingleMail(e) {
    e.preventDefault();
    const trimmed = singleEmail.trim();
    if (!trimmed) {
      showToast('Please enter an email address.', 'error');
      return;
    }
    if (!isSingleAdminRole && !singleCollegeId) {
      showToast(`Please select an institution for the ${singleRole} role.`, 'error');
      return;
    }
    if (!isSingleAdminRole && singleCollegeId === '__OTHER__' && singleCustomCollegeName.trim().length < 3) {
      showToast('Please enter the full college / institution name (at least 3 characters).', 'error');
      return;
    }
    setAddingSingle(true);
    try {
      await api.addSingleMail({
        email: trimmed,
        fullName: singleName.trim(),
        phone: singlePhone.trim(),
        role: singleRole,
        collegeId: isSingleAdminRole ? '' : singleCollegeId,
        customCollegeName:
          !isSingleAdminRole && singleCollegeId === '__OTHER__'
            ? singleCustomCollegeName.trim()
            : ''
      });
      showToast(`Added ${trimmed} (${singleRole}) to database.`);
      setSingleEmail('');
      setSingleName('');
      setSinglePhone('');
      setSingleRole('TPO');
      setSingleCollegeId('');
      setSingleCustomCollegeName('');
      setSingleModalOpen(false);
      await fetchMails({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to add mail.', 'error');
    } finally {
      setAddingSingle(false);
    }
  }

  async function handleAddBulkMails(e) {
    e.preventDefault();
    if (!bulkFile) {
      showToast('Please select an Excel (.xlsx or .csv) file.', 'error');
      return;
    }
    setAddingBulk(true);
    setBulkSummary(null);
    try {
      const fileBase64 = await readFileAsBase64(bulkFile);
      const res = await api.addBulkMails({
        fileBase64,
        fileName: bulkFile.name,
        defaultCollegeId: bulkCollegeId,
        defaultRole: bulkDefaultRole
      });
      setBulkSummary(res);
      showToast(`${res.addedCount} mail(s) added from Excel sheet.`);
      await fetchMails({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to import Excel sheet.', 'error');
    } finally {
      setAddingBulk(false);
    }
  }

  async function handleConfirmDeleteSelected() {
    if (!selectedEmails.length) return;
    setDeleting(true);
    try {
      const res = await api.deleteAdminMails({ emails: selectedEmails });
      showToast(`${res.deletedCount} mail(s) permanently deleted.`);
      setSelectedEmails([]);
      setDeleteMode(false);
      setConfirmDeleteOpen(false);
      await fetchMails({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to delete selected mails.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  async function handleSendInvitation(emails = [], onlyUnsent = false, key = 'all') {
    setInvitingKey(key);
    try {
      const res = await api.sendMailInvitations({ emails, onlyUnsent });
      if (res.failedCount > 0 && res.sentCount === 0) {
        showToast(res.failed[0]?.reason || 'Invitation failed.', 'error');
      } else if (res.failedCount > 0) {
        showToast(
          `Sent ${res.sentCount} invitation(s); ${res.failedCount} failed.`,
          'error'
        );
      } else {
        showToast(`Invitation sent to ${res.sentCount} mail(s).`);
      }
      await fetchMails({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to send invitation.', 'error');
    } finally {
      setInvitingKey('');
    }
  }

  async function handleToggleAccess(item, nextActive = !item.isActive) {
    setTogglingEmail(item.email);
    try {
      await api.setMailAccess(item.email, nextActive);
      showToast(
        nextActive
          ? `Access activated for ${item.email}.`
          : `Access removed for ${item.email}.`
      );
      setAccessChangeTarget(null);
      await fetchMails({ silent: true });
    } catch (err) {
      showToast(err.message || 'Unable to update access.', 'error');
    } finally {
      setTogglingEmail('');
    }
  }

  const items = data?.items || [];
  const summary = data?.summary || {};
  const visibleSelectable = items.filter((i) => i.email !== user?.email).map((i) => i.email);
  const allVisibleSelected =
    visibleSelectable.length > 0 && visibleSelectable.every((em) => selectedEmails.includes(em));

  return (
    <Layout
      title="Mail & Access Management"
      subtitle="Add single or bulk Excel mails, send invitations, delete selected mails, and control portal access"
      onRefresh={() => fetchMails()}
      backTo="/dashboard"
      backLabel="Back to Dashboard Overview"
    >
      <section className="kpi-grid kpi-grid-structured" style={{ marginBottom: 18 }}>
        <div className="kpi-card kpi-tone-indigo" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Total Mails
          </div>
          <div className="kpi-value">{summary.total ?? 0}</div>
          <div className="kpi-meta">Managed portal accounts</div>
        </div>
        <div className="kpi-card kpi-tone-sky" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Invitation Sent
          </div>
          <div className="kpi-value">{summary.invitationSent ?? 0}</div>
          <div className="kpi-meta">{summary.invitationNotSent ?? 0} not sent yet</div>
        </div>
        <div className="kpi-card kpi-tone-emerald" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Activated
          </div>
          <div className="kpi-value">{summary.activated ?? 0}</div>
          <div className="kpi-meta">{summary.notActivated ?? 0} not activated</div>
        </div>
        <div className="kpi-card kpi-tone-amber" style={{ cursor: 'default' }}>
          <div className="kpi-label">
            <span className="kpi-dot" aria-hidden="true" />
            Access Removed
          </div>
          <div className="kpi-value">{summary.accessRemoved ?? 0}</div>
          <div className="kpi-meta">{summary.active ?? 0} active accounts</div>
        </div>
      </section>

      <section className="card">
        <div className="card-header mgmt-card-header">
          <div>
            <h2 className="card-title">Portal Mail Directory</h2>
            <p className="card-subtitle">
              Manage invitations, activation status, and website access permissions
            </p>
          </div>
          <div className="mgmt-action-bar">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setSingleEmail('');
                setSingleName('');
                setSinglePhone('');
                setSingleRole('TPO');
                setSingleCollegeId('');
                setSingleCustomCollegeName('');
                setSingleModalOpen(true);
              }}
            >
              + Add Single Mail
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setBulkSummary(null);
                setBulkFile(null);
                setBulkModalOpen(true);
              }}
            >
              Upload Bulk Excel
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={invitingKey === 'batch'}
              onClick={() => handleSendInvitation([], true, 'batch')}
            >
              {invitingKey === 'batch' ? 'Sending...' : 'Send Invitation (All Unsent)'}
            </button>
            <button
              type="button"
              className={`btn ${deleteMode ? 'btn-danger-outline' : 'btn-secondary'}`}
              onClick={() => {
                setDeleteMode((prev) => !prev);
                setSelectedEmails([]);
              }}
            >
              {deleteMode ? 'Cancel Delete' : 'Delete Mail'}
            </button>
            {deleteMode && selectedEmails.length > 0 && (
              <button
                type="button"
                className="btn confirm-signout-btn"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                Delete Selected ({selectedEmails.length})
              </button>
            )}
          </div>
        </div>

        <div className="mgmt-filter-row">
          <SearchInputBox
            value={searchInput}
            onChange={setSearchInput}
            onClear={clearSearch}
            onSubmit={flushSearch}
            searching={searching || isTyping}
            placeholder="Search mail, name, phone, college, or role..."
            ariaLabel="Search mail accounts"
            style={{ flex: '1 1 280px' }}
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
            <option value="TPO">TPO</option>
            <option value="Admin">Admin</option>
            <option value="Super Admin">Super Admin</option>
          </select>

          <select
            className="mgmt-select"
            aria-label="Filter by mail status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Statuses</option>
            <option value="invited">Invitation Sent</option>
            <option value="not_invited">Invitation Not Sent</option>
            <option value="activated">Account Activated</option>
            <option value="not_activated">Not Activated</option>
            <option value="active">Active Access</option>
            <option value="removed">Access Removed</option>
          </select>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {loading && !data && (
          <div className="loading-state">
            <span className="spinner" /> Loading mail accounts...
          </div>
        )}

        {data && (
          <>
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    {deleteMode && (
                      <th style={{ width: 44, textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          className="compare-tick-checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAllVisible}
                          aria-label="Select all mails on this page"
                        />
                      </th>
                    )}
                    <th style={{ width: 64, textAlign: 'center' }}>Sl.No</th>
                    <th>Mail &amp; Member</th>
                    <th>Institution / Role</th>
                    <th>Invitation Status</th>
                    <th>Account Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={deleteMode ? 7 : 6} className="empty-state">
                        No mail accounts match the current search or filter.
                      </td>
                    </tr>
                  ) : (
                    items.map((item, idx) => {
                      const isSelf = item.email === user?.email;
                      const isSelected = selectedEmails.includes(item.email);
                      const serialNo =
                        ((data?.pagination?.page || page) - 1) * (data?.pagination?.limit || 15) +
                        idx +
                        1;
                      return (
                        <tr key={item.email} className={isSelected ? 'compared-row' : ''}>
                          {deleteMode && (
                            <td style={{ textAlign: 'center' }}>
                              <input
                                type="checkbox"
                                className="compare-tick-checkbox"
                                disabled={isSelf}
                                checked={isSelected}
                                onChange={() => toggleEmailSelection(item.email)}
                                aria-label={`Select ${item.email} to delete`}
                              />
                            </td>
                          )}
                          <td style={{ textAlign: 'center', fontWeight: 600 }}>
                            {serialNo}
                          </td>
                          <td>
                            <div>
                              <strong>{item.email}</strong>
                            </div>
                            <div className="mgmt-subtext">
                              {item.fullName}
                              {item.phone ? ` · ${item.phone}` : ''}
                            </div>
                          </td>
                          <td>
                            <div>
                              <span
                                className={`mgmt-badge ${
                                  item.role === 'Super Admin' || item.role === 'Admin'
                                    ? 'mgmt-badge-info'
                                    : 'mgmt-badge-neutral'
                                }`}
                              >
                                {item.role}
                              </span>
                            </div>
                            <div className="mgmt-subtext">
                              {item.collegeName || item.accessScopeLabel || '—'}
                            </div>
                          </td>
                          <td>
                            {item.invitationSent ? (
                              <span className="mgmt-badge mgmt-badge-info">
                                Invitation Sent
                              </span>
                            ) : (
                              <span className="mgmt-badge mgmt-badge-neutral">Not Sent</span>
                            )}
                            {item.invitationSentAt && (
                              <div className="mgmt-subtext">{formatDateTime(item.invitationSentAt)}</div>
                            )}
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
                                disabled={!item.isActive || invitingKey === item.email}
                                onClick={() => handleSendInvitation([item.email], false, item.email)}
                              >
                                {invitingKey === item.email
                                  ? 'Sending...'
                                  : item.invitationSent
                                  ? 'Resend Invite'
                                  : 'Send Invitation'}
                              </button>
                              <button
                                type="button"
                                className={`btn btn-sm ${
                                  item.isActive ? 'btn-danger-outline' : 'btn-primary'
                                }`}
                                disabled={isSelf || togglingEmail === item.email}
                                onClick={() =>
                                  item.isActive
                                    ? setAccessChangeTarget(item)
                                    : handleToggleAccess(item, true)
                                }
                              >
                                {togglingEmail === item.email
                                  ? 'Updating...'
                                  : item.isActive
                                  ? 'Remove Access'
                                  : 'Activate Access'}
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

      {singleModalOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!addingSingle) {
              setSingleModalOpen(false);
              setSingleCollegeId('');
              setSingleCustomCollegeName('');
            }
          }}
        >
          <div
            className="confirm-modal mgmt-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="addSingleMailTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="addSingleMailTitle" className="confirm-modal-title">
              Add Single Mail
            </h2>
            <p className="confirm-modal-text">
              Add an email address to the portal database. You can send an invitation after adding.
            </p>
            <form onSubmit={handleAddSingleMail} className="mgmt-modal-form">
              <label className="mgmt-field-label">
                Email Address *
                <input
                  type="email"
                  className="mgmt-input"
                  placeholder="representative@college.edu"
                  value={singleEmail}
                  onChange={(e) => setSingleEmail(e.target.value)}
                  required
                />
              </label>
              <label className="mgmt-field-label">
                Full Name (optional)
                <input
                  type="text"
                  className="mgmt-input"
                  placeholder="Full name"
                  value={singleName}
                  onChange={(e) => setSingleName(e.target.value)}
                />
              </label>
              <label className="mgmt-field-label">
                Phone Number (optional)
                <input
                  type="tel"
                  className="mgmt-input"
                  placeholder="10-digit phone number"
                  value={singlePhone}
                  onChange={(e) => setSinglePhone(e.target.value)}
                />
              </label>
              <label className="mgmt-field-label">
                Assigned Role *
                <select
                  className="mgmt-input"
                  value={singleRole}
                  onChange={(e) => {
                    const nextRole = e.target.value;
                    setSingleRole(nextRole);
                    if (nextRole === 'Admin' || nextRole === 'Super Admin') {
                      setSingleCollegeId('');
                      setSingleCustomCollegeName('');
                    }
                  }}
                >
                  <option value="TPO">TPO (Assigned College Only)</option>
                  <option value="Admin">Admin (Admin Portal Only · .env required)</option>
                  {user?.role === 'Super Admin' && (
                    <option value="Super Admin">
                      Super Admin (Full Portal · .env required)
                    </option>
                  )}
                </select>
              </label>
              {isSingleAdminRole ? (
                <div className="alert alert-info" style={{ textAlign: 'left', margin: 0 }}>
                  <strong>{singleRole}</strong> has role-scoped portal access without single-college
                  binding, and must be listed in <code>backend/.env</code> to sign in.
                </div>
              ) : (
                <label className="mgmt-field-label" htmlFor="singleCollegeSearchInput">
                  Institution *
                  <CollegeSearchSelect
                    id="singleCollegeSearchInput"
                    colleges={colleges}
                    value={singleCollegeId}
                    onChange={(val) => {
                      setSingleCollegeId(val);
                      if (val !== '__OTHER__') {
                        setSingleCustomCollegeName('');
                      }
                    }}
                    customValue={singleCustomCollegeName}
                    onCustomChange={setSingleCustomCollegeName}
                    customPlaceholder="Type full college / institution name to add"
                    allowOther
                    otherLabel="Others (Not listed — enter college name)"
                    placeholder="Search college or institution..."
                    required
                  />
                </label>
              )}
              <div className="confirm-modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={addingSingle}
                  onClick={() => {
                    setSingleModalOpen(false);
                    setSingleCollegeId('');
                    setSingleCustomCollegeName('');
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={addingSingle}>
                  {addingSingle ? 'Adding Mail...' : 'Add Mail'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {bulkModalOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => !addingBulk && setBulkModalOpen(false)}
        >
          <div
            className="confirm-modal mgmt-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="addBulkMailTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="addBulkMailTitle" className="confirm-modal-title">
              Add Bulk Mails via Excel
            </h2>
            <p className="confirm-modal-text">
              Upload an Excel (<code>.xlsx</code>) or <code>.csv</code> file with email, college
              (e.g. <code>Email ID</code>, <code>Name of the College</code>,{' '}
              <code>Name of the TPO</code>, <code>Contact # of the TPO</code>, or{' '}
              <code>email</code>, <code>role</code>, <code>college</code>). Unlisted institutions
              are added automatically.
            </p>
            <form onSubmit={handleAddBulkMails} className="mgmt-modal-form">
              <label className="mgmt-field-label">
                Excel / CSV Sheet *
                <input
                  type="file"
                  accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  className="mgmt-input"
                  onChange={(e) => setBulkFile(e.target.files?.[0] || null)}
                  required
                />
              </label>
              <label className="mgmt-field-label">
                Default Role (if sheet has no role column)
                <select
                  className="mgmt-input"
                  value={bulkDefaultRole}
                  onChange={(e) => setBulkDefaultRole(e.target.value)}
                >
                  <option value="TPO">TPO (Assigned College Only)</option>
                  <option value="Admin">Admin (.env allowlist required)</option>
                </select>
              </label>
              <label className="mgmt-field-label" htmlFor="bulkCollegeSearchInput">
                Default Institution (fallback if sheet has no college column)
                <CollegeSearchSelect
                  id="bulkCollegeSearchInput"
                  colleges={colleges}
                  value={bulkCollegeId}
                  onChange={setBulkCollegeId}
                  allowOther={false}
                  allowClear
                  clearLabel="None (use college column from sheet)"
                  placeholder="Search fallback college (optional)..."
                />
              </label>

              {bulkSummary && (
                <div className="alert alert-info" style={{ textAlign: 'left', margin: 0 }}>
                  <div>
                    Added: <strong>{bulkSummary.addedCount}</strong> · Skipped duplicates:{' '}
                    <strong>{bulkSummary.skippedCount}</strong> · Invalid:{' '}
                    <strong>{bulkSummary.invalidCount}</strong>
                    {bulkSummary.customCollegesAddedCount > 0 && (
                      <>
                        {' '}
                        · New institutions: <strong>{bulkSummary.customCollegesAddedCount}</strong>
                      </>
                    )}
                  </div>
                  {(bulkSummary.invalid?.length > 0 || bulkSummary.skipped?.length > 0) && (
                    <div
                      style={{
                        marginTop: 8,
                        maxHeight: 130,
                        overflowY: 'auto',
                        fontSize: 12,
                        lineHeight: 1.45
                      }}
                    >
                      {bulkSummary.invalid?.slice(0, 15).map((item, idx) => (
                        <div key={`inv-${idx}`}>
                          Row {item.row} ({item.email || 'blank'}): {item.reason}
                        </div>
                      ))}
                      {bulkSummary.skipped?.slice(0, 10).map((item, idx) => (
                        <div key={`skip-${idx}`}>
                          Row {item.row} ({item.email}): {item.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="confirm-modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={addingBulk}
                  onClick={() => setBulkModalOpen(false)}
                >
                  Close
                </button>
                <button type="submit" className="btn btn-primary" disabled={addingBulk}>
                  {addingBulk ? 'Uploading & Adding...' : 'Add Mails'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDeleteOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => !deleting && setConfirmDeleteOpen(false)}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="deleteMailsDialogTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="deleteMailsDialogTitle" className="confirm-modal-title">
              Permanently Delete Selected Mails?
            </h2>
            <p className="confirm-modal-text">
              This will permanently delete <strong>{selectedEmails.length}</strong> selected
              account(s) from the database and terminate their active sessions.
            </p>
            <div className="confirm-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn confirm-signout-btn"
                disabled={deleting}
                onClick={handleConfirmDeleteSelected}
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {accessChangeTarget && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => !togglingEmail && setAccessChangeTarget(null)}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="removeMailAccessDialogTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="removeMailAccessDialogTitle" className="confirm-modal-title">
              Remove Portal Access?
            </h2>
            <p className="confirm-modal-text">
              Remove portal access for <strong>{accessChangeTarget.email}</strong>? The mail
              account will remain in the directory.
            </p>
            <div className="confirm-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={Boolean(togglingEmail)}
                onClick={() => setAccessChangeTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn confirm-signout-btn"
                disabled={Boolean(togglingEmail)}
                onClick={() => handleToggleAccess(accessChangeTarget, false)}
              >
                {togglingEmail === accessChangeTarget.email ? 'Removing...' : 'Remove Access'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
