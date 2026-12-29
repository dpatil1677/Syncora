import axios from 'axios';
import { sessionEnded, sessionStarted, sessionUnavailable, store } from './store.js';
import { brand } from '../brand.js';

// Kept in memory only. After a reload, the httpOnly refresh cookie restores the session.
let accessToken = null;
let refreshing = null;

export const api = axios.create({ baseURL: '/api', withCredentials: true });

/** Stores a session returned by login, refresh, invitation acceptance or a workspace switch. */
export function startSession({ accessToken: token, ...session }) {
  accessToken = token;
  store.dispatch(sessionStarted(session));
}

export function endSession() {
  accessToken = null;
  store.dispatch(sessionEnded());
}

/** Renews the session. Simultaneous callers share one request. */
export function refreshSession() {
  refreshing ??= api
    .post('/auth/refresh', null, { skipRefresh: true })
    .then(({ data }) => {
      const current = store.getState().session.organization?.id;
      if (current && data.organization?.id !== current) {
        // Another tab switched workspace. Start clean so no page mixes two companies' data.
        window.location.assign('/app');
        return new Promise(() => {});
      }
      startSession(data);
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export const restoreSession = () =>
  refreshSession().catch((err) => {
    if (err.response?.status === 401) endSession();
    else store.dispatch(sessionUnavailable());
  });

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

api.interceptors.response.use(undefined, async (error) => {
  const { config, response } = error;
  const code = response?.data?.error?.code;
  if (response?.status === 401 && accessToken && !config.skipRefresh && !config.retried) {
    try {
      await refreshSession();
    } catch (refreshError) {
      if (refreshError.response?.status === 401) endSession();
      throw error;
    }
    return api({ ...config, retried: true });
  }
  if (['ORGANIZATION_SUSPENDED', 'NOT_A_MEMBER'].includes(code) && !config.url.startsWith('/auth/')) restoreSession();
  throw error;
});

/** Sent with an edit, so the server can refuse it when someone else saved in the meantime. */
export const editing = (record) => ({ headers: { 'If-Match': String(record.version) } });

/** Turns any request failure into { message, code, fields } for display. */
export function describeError(error) {
  const body = error.response?.data?.error;
  if (!body) return { message: `Could not reach ${brand.name}. Check your connection and try again.`, fields: {} };
  const fields = Array.isArray(body.details)
    ? Object.fromEntries(body.details.map((d) => [d.field, d.message]))
    : {};
  return { message: body.message, code: body.code, fields };
}
