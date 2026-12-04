import React from 'react';

export default function StatusBadge({ status }) {
  const normalized = String(status || '').toLowerCase();
  let cls = 'status-pending';
  if (normalized === 'confirmed') cls = 'status-confirmed';
  else if (normalized === 'shortlisted') cls = 'status-shortlisted';
  else if (normalized === 'waitlisted') cls = 'status-waitlisted';

  return <span className={`status-badge ${cls}`}>{status || 'Unknown'}</span>;
}
