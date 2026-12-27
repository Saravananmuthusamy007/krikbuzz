import axios from 'axios';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export const api = axios.create({
  baseURL: API_BASE ? `${API_BASE}/api` : '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

const TOKEN_KEY = 'krikbuzz_auth_token';
const USER_KEY = 'krikbuzz_auth_user';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function persistAuth(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredAuth() {
  persistAuth(null, null);
}

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const code = error.response?.data?.code;
      if (code === 'TOKEN_EXPIRED' || code === 'INVALID_TOKEN') {
        clearStoredAuth();
        window.dispatchEvent(new CustomEvent('krikbuzz:auth-expired'));
      }
    }
    return Promise.reject(error);
  }
);

export const aiService = {
  chat: (payload) => api.post('/ai/chat', payload).then((r) => r.data),
};

export const authService = {
  signup: (payload) => api.post('/auth/signup', payload).then((r) => r.data),
  login: (payload) => api.post('/auth/login', payload).then((r) => r.data),
  me: () => api.get('/auth/me').then((r) => r.data),
  getWsTicket: () => api.post('/auth/ws-ticket').then((r) => r.data),
};

export const matchService = {
  listMatches: () => api.get('/matches').then((r) => r.data),
  getMatch: (id) => api.get(`/matches/${id}`).then((r) => r.data),
  getBalls: (id, since = 0) => api.get(`/matches/${id}/balls`, { params: { since } }).then((r) => r.data),
  getLeaderboard: (id) => api.get(`/matches/${id}/leaderboard`).then((r) => r.data),
  submitPrediction: (id, payload) => api.post(`/matches/${id}/predictions`, payload).then((r) => r.data),
  getMyPredictions: (id) => api.get(`/matches/${id}/predictions/me`).then((r) => r.data),
  getChat: (id, params = {}) =>
    api.get(`/matches/${id}/chat`, { params }).then((r) => r.data),
  sendChat: (id, text) => api.post(`/matches/${id}/chat`, { text }).then((r) => r.data),
  askMatch: (id, question, conversationId) => {
    const payload = { question };
    if (conversationId) payload.conversationId = conversationId;
    return api.post(`/matches/${id}/ask`, payload).then((r) => r.data);
  },
  simulate: (id, payload = { action: 'tick' }) => api.post(`/matches/${id}/simulate`, payload).then((r) => r.data),
};

export const realMatchService = {
  getStatus: () => api.get('/real-matches/status').then((r) => r.data),
  listCurrentMatches: (offset = 0) =>
    api.get('/real-matches', { params: { offset } }).then((r) => r.data),
  getMatchInfo: (externalId) =>
    api.get(`/real-matches/${encodeURIComponent(externalId)}/info`).then((r) => r.data),
  getScorecard: (externalId) =>
    api.get(`/real-matches/${encodeURIComponent(externalId)}/scorecard`).then((r) => r.data),
  getBallByBall: (externalId) =>
    api.get(`/real-matches/${encodeURIComponent(externalId)}/bbb`).then((r) => r.data),
  syncMatch: (externalId, force = false) =>
    api.post(`/real-matches/${encodeURIComponent(externalId)}/sync`, { force }).then((r) => r.data),
  trackMatch: (externalId, action = 'start', intervalMs) =>
    api
      .post(`/real-matches/${encodeURIComponent(externalId)}/track`, { action, intervalMs })
      .then((r) => r.data),
};

export const adminService = {
  getOverview: () => api.get('/admin/overview').then((r) => r.data),
  deleteChatMessage: (messageId) => api.delete(`/admin/chat/${messageId}`).then((r) => r.data),
};
