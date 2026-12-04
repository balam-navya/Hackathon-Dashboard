import React from 'react';
import { Navigate } from 'react-router-dom';
import { getHomePathForRole, useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ allowedRoles = null, children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="auth-page">
        <div className="loading-state" style={{ minWidth: 280 }}>
          <span className="spinner" /> Verifying session...
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login?reason=session_expired" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getHomePathForRole(user.role)} replace />;
  }

  return children;
}
