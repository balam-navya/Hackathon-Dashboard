import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearStoredAuthToken, setStoredAuthToken } from '../services/api';

const AuthContext = createContext(null);
const PENDING_AUTH_KEY = 'hd_pending_auth';

export function getHomePathForRole(_role) {
  return '/dashboard';
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [college, setCollege] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pendingAuth, setPendingAuthState] = useState(() => {
    try {
      const raw = sessionStorage.getItem(PENDING_AUTH_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  });

  const setPendingAuth = useCallback((data) => {
    setPendingAuthState(data);
    if (data) {
      sessionStorage.setItem(PENDING_AUTH_KEY, JSON.stringify(data));
    } else {
      sessionStorage.removeItem(PENDING_AUTH_KEY);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getSession();
      if (data?.authenticated && data?.user) {
        setUser(data.user);
        setCollege(data.college || null);
      } else {
        clearStoredAuthToken();
        setUser(null);
        setCollege(null);
      }
      return data;
    } catch (_err) {
      clearStoredAuthToken();
      setUser(null);
      setCollege(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const completeLogin = useCallback(
    (authResult) => {
      if (authResult?.token) {
        setStoredAuthToken(authResult.token);
      }
      setUser(authResult.user);
      setCollege(authResult.college || null);
      setPendingAuth(null);
      setLoading(false);
    },
    [setPendingAuth]
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch (_err) {
      // Proceed to clear local session state
    } finally {
      clearStoredAuthToken();
      setUser(null);
      setCollege(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        college,
        loading,
        pendingAuth,
        setPendingAuth,
        refreshSession,
        completeLogin,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
