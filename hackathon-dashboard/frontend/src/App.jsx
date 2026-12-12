import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import VerifyOtpPage from './pages/VerifyOtpPage';
import DashboardPage from './pages/DashboardPage';
import CollegeProfilePage from './pages/CollegeProfilePage';
import CollegeStudentsPage from './pages/CollegeStudentsPage';
import AdminMailsPage from './pages/AdminMailsPage';
import SuperAdminUsersPage from './pages/SuperAdminUsersPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-otp" element={<VerifyOtpPage />} />

      {/* Backwards-compatible redirects */}
      <Route path="/pages/login.html" element={<Navigate to="/login" replace />} />
      <Route path="/pages/verify-otp.html" element={<Navigate to="/verify-otp" replace />} />
      <Route path="/pages/dashboard.html" element={<Navigate to="/dashboard" replace />} />
      <Route path="/pages/leaderboard.html" element={<Navigate to="/dashboard" replace />} />
      <Route path="/pages/students.html" element={<Navigate to="/dashboard" replace />} />
      <Route path="/pages/college-profile.html" element={<Navigate to="/college-profile" replace />} />
      <Route path="/leaderboard" element={<Navigate to="/dashboard" replace />} />
      <Route path="/students" element={<Navigate to="/dashboard" replace />} />
      <Route path="/students/*" element={<Navigate to="/dashboard" replace />} />

      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/college-profile/students"
        element={
          <ProtectedRoute>
            <Navigate to="/college-profile" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/college-profile"
        element={
          <ProtectedRoute>
            <CollegeProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/colleges/:id/students"
        element={
          <ProtectedRoute allowedRoles={['Admin', 'Super Admin']}>
            <CollegeStudentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/colleges/:id"
        element={
          <ProtectedRoute allowedRoles={['Admin', 'Super Admin']}>
            <CollegeProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/mails"
        element={
          <ProtectedRoute allowedRoles={['Admin', 'Super Admin']}>
            <AdminMailsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/super-admin/users"
        element={
          <ProtectedRoute allowedRoles={['Super Admin']}>
            <SuperAdminUsersPage />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
