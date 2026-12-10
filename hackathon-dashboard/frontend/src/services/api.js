const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
const AUTH_TOKEN_KEY = 'hd_auth_token';
const DEFAULT_CACHE_TTL_MS = 30000;
const responseCache = new Map();
const inFlightRequests = new Map();

function clearResponseCache() {
  responseCache.clear();
  inFlightRequests.clear();
}

function cachedGet(
  key,
  endpoint,
  { refresh = false, ttlMs = DEFAULT_CACHE_TTL_MS, scoped = true, signal = null } = {}
) {
  const authToken = scoped ? getStoredAuthToken() || 'cookie-session' : 'public';
  const cacheKey = `${authToken}:${key}`;
  const cached = responseCache.get(cacheKey);

  if (!refresh && cached && Date.now() - cached.cachedAt < ttlMs) {
    return Promise.resolve(cached.data);
  }
  if (!refresh && !signal && inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const request = apiRequest(endpoint, signal ? { signal } : {})
    .then((data) => {
      if (!scoped || (getStoredAuthToken() || 'cookie-session') === authToken) {
        responseCache.set(cacheKey, { data, cachedAt: Date.now() });
        if (responseCache.size > 32) {
          const oldestKey = responseCache.keys().next().value;
          if (oldestKey !== cacheKey) responseCache.delete(oldestKey);
        }
      }
      return data;
    })
    .finally(() => {
      if (inFlightRequests.get(cacheKey) === request) {
        inFlightRequests.delete(cacheKey);
      }
    });

  inFlightRequests.set(cacheKey, request);
  return request;
}

async function mutatingRequest(endpoint, options = {}) {
  const res = await apiRequest(endpoint, options);
  clearResponseCache();
  return res;
}

export function getStoredAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || sessionStorage.getItem(AUTH_TOKEN_KEY) || '';
  } catch (_err) {
    return '';
  }
}

export function setStoredAuthToken(token) {
  const clean = String(token || '').trim();
  clearResponseCache();
  try {
    if (clean) {
      localStorage.setItem(AUTH_TOKEN_KEY, clean);
      sessionStorage.setItem(AUTH_TOKEN_KEY, clean);
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      sessionStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch (_err) {
    // Ignore storage restriction errors
  }
}

export function clearStoredAuthToken() {
  setStoredAuthToken('');
}

export class ApiError extends Error {
  constructor(message, status, code, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      searchParams.set(key, String(value).trim());
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

async function apiRequest(endpoint, options = {}) {
  const { method = 'GET', body = null, signal = null } = options;
  const authToken = getStoredAuthToken();

  const fetchOptions = {
    method,
    credentials: 'include',
    cache: 'no-store',
    ...(signal ? { signal } : {}),
    headers: {
      Accept: 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    }
  };

  if (body !== null) {
    fetchOptions.headers['Content-Type'] = 'application/json';
    fetchOptions.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, fetchOptions);
  } catch (networkErr) {
    if (networkErr?.name === 'AbortError') {
      throw networkErr;
    }
    throw new ApiError(
      'Unable to reach the backend API server.',
      0,
      'NETWORK_ERROR'
    );
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (_parseErr) {
    payload = null;
  }

  if (!response.ok || (payload && payload.success === false)) {
    const errInfo = payload?.error || {};
    if (response.status === 401 && (errInfo.code === 'UNAUTHORIZED' || errInfo.code === 'SESSION_EXPIRED')) {
      clearStoredAuthToken();
    }
    throw new ApiError(
      errInfo.message || `Request failed with status ${response.status}.`,
      response.status,
      errInfo.code || 'API_ERROR',
      errInfo.details || null
    );
  }

  return payload?.data;
}

export const api = {
  getRegistrationColleges: ({ refresh = false } = {}) =>
    cachedGet(
      'auth:colleges',
      `/auth/colleges${buildQueryString({ refresh: refresh ? '1' : '' })}`,
      { refresh, ttlMs: 120000, scoped: false }
    ),
  getInviteDetails: (token) =>
    apiRequest(`/auth/invite${buildQueryString({ token })}`),
  registerSendOtp: (payload) =>
    apiRequest('/auth/register/send-otp', {
      method: 'POST',
      body: payload
    }),
  registerVerifyOtp: (email, otp) =>
    apiRequest('/auth/register/verify-otp', {
      method: 'POST',
      body: { email, otp }
    }),
  registerVerify2fa: (email, code) =>
    apiRequest('/auth/register/verify-2fa', {
      method: 'POST',
      body: { email, code }
    }),
  sendOtp: (email, { forceEmailOtp = false } = {}) =>
    apiRequest('/auth/send-otp', {
      method: 'POST',
      body: { email, forceEmailOtp }
    }),
  verifyOtp: (email, otp) =>
    apiRequest('/auth/verify-otp', {
      method: 'POST',
      body: { email, otp }
    }),
  verifyLoginEmailOtp: (email, otp) =>
    apiRequest('/auth/login/verify-email-otp', {
      method: 'POST',
      body: { email, otp }
    }),
  confirmLogin2fa: (email, code) =>
    apiRequest('/auth/login/confirm-2fa', {
      method: 'POST',
      body: { email, code }
    }),
  logout: () =>
    apiRequest('/auth/logout', {
      method: 'POST'
    }),
  getSession: () => apiRequest('/auth/session'),
  getMe: () => apiRequest('/auth/me'),
  getDashboardSummary: (collegeId = '', { refresh = false } = {}) => {
    if (refresh) clearResponseCache();
    return cachedGet(
      `dashboard:summary:${collegeId || 'self'}`,
      `/dashboard/summary${buildQueryString({ collegeId, refresh: refresh ? '1' : '' })}`,
      { refresh, ttlMs: 30000 }
    );
  },
  getLeaderboard: (params = {}, requestOptions = {}) =>
    apiRequest(`/leaderboard${buildQueryString(params)}`, requestOptions),
  exportLeaderboard: async (params = {}) => {
    const authToken = getStoredAuthToken();
    let response;
    try {
      response = await fetch(
        `${API_BASE_URL}/leaderboard/export${buildQueryString(params)}`,
        {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );
    } catch (_networkErr) {
      throw new ApiError(
        'Unable to reach the backend API server.',
        0,
        'NETWORK_ERROR'
      );
    }

    if (!response.ok) {
      let payload = null;
      try {
        payload = await response.json();
      } catch (_err) {
        payload = null;
      }
      const errInfo = payload?.error || {};
      throw new ApiError(
        errInfo.message || `Export failed with status ${response.status}.`,
        response.status,
        errInfo.code || 'EXPORT_ERROR'
      );
    }

    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);
    const ext = params.format === 'csv' ? 'csv' : 'xlsx';
    const filename = match ? match[1] : `institutional-rank-table.${ext}`;
    const blob = await response.blob();
    return { blob, filename };
  },
  getTopThree: () => apiRequest('/leaderboard/top-three'),
  getStudents: (params = {}, requestOptions = {}) =>
    apiRequest(`/students${buildQueryString(params)}`, requestOptions),
  getStudentById: (id) =>
    apiRequest(`/students/${encodeURIComponent(id)}`),
  getColleges: (params = {}, requestOptions = {}) => {
    const qs = buildQueryString(params);
    return cachedGet(`colleges:${qs}`, `/colleges${qs}`, {
      refresh: params?.refresh === '1',
      ttlMs: 60000,
      signal: requestOptions?.signal || null
    });
  },
  getCollegeById: (id, { refresh = false } = {}) => {
    const cleanId = String(id || '').trim();
    return cachedGet(
      `college:${cleanId}`,
      `/colleges/${encodeURIComponent(cleanId)}${buildQueryString({ refresh: refresh ? '1' : '' })}`,
      { refresh, ttlMs: 30000 }
    );
  },
  getAdminSummary: ({ refresh = false } = {}) => {
    if (refresh) clearResponseCache();
    return cachedGet(
      'admin:summary',
      `/admin/summary${buildQueryString({ refresh: refresh ? '1' : '' })}`,
      { refresh, ttlMs: 30000 }
    );
  },
  deleteAdminCollege: (id) =>
    mutatingRequest(`/admin/colleges/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),
  getAdminMails: (params = {}, requestOptions = {}) => {
    const { refresh, ...query } = params;
    const qs = buildQueryString(query);
    return cachedGet(`admin:mails:${qs}`, `/admin/mails${qs}`, {
      refresh: Boolean(refresh === '1' || refresh === true || requestOptions?.refresh),
      ttlMs: 20000,
      signal: requestOptions?.signal || null
    });
  },
  addSingleMail: (payload) =>
    mutatingRequest('/admin/mails', {
      method: 'POST',
      body: payload
    }),
  addBulkMails: (payload) =>
    mutatingRequest('/admin/mails/bulk', {
      method: 'POST',
      body: payload
    }),
  deleteAdminMails: (payload) =>
    mutatingRequest('/admin/mails', {
      method: 'DELETE',
      body: payload
    }),
  sendMailInvitations: (payload) =>
    mutatingRequest('/admin/mails/send-invitation', {
      method: 'POST',
      body: payload
    }),
  setMailAccess: (idOrEmail, isActive) =>
    mutatingRequest(`/admin/mails/${encodeURIComponent(idOrEmail)}/access`, {
      method: 'PATCH',
      body: { isActive }
    }),
  getSuperAdminUsers: (params = {}, requestOptions = {}) => {
    const { refresh, ...query } = params;
    const qs = buildQueryString(query);
    return cachedGet(`super-admin:users:${qs}`, `/super-admin/users${qs}`, {
      refresh: Boolean(refresh === '1' || refresh === true || requestOptions?.refresh),
      ttlMs: 20000,
      signal: requestOptions?.signal || null
    });
  },
  updateSuperAdminUser: (idOrEmail, payload) =>
    mutatingRequest(`/super-admin/users/${encodeURIComponent(idOrEmail)}`, {
      method: 'PATCH',
      body: payload
    }),
  deleteSuperAdminUser: (idOrEmail) =>
    mutatingRequest(`/super-admin/users/${encodeURIComponent(idOrEmail)}`, {
      method: 'DELETE'
    }),
  bulkDeleteSuperAdminUsers: (payload) =>
    mutatingRequest('/super-admin/users', {
      method: 'DELETE',
      body: payload
    })
};

export function formatDate(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}
