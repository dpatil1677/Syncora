import { configureStore, createSlice } from '@reduxjs/toolkit';
import { useSelector } from 'react-redux';

const signedOut = { user: null, workspaces: [], organization: null, role: null, permissions: [] };

const session = createSlice({
  name: 'session',
  initialState: { status: 'loading', ...signedOut },
  reducers: {
    sessionStarted: (_state, { payload }) => ({ status: 'signedIn', ...payload }),
    sessionEnded: () => ({ status: 'signedOut', ...signedOut }),
    sessionUnavailable: () => ({ status: 'unavailable', ...signedOut }),
    profileChanged: (state, { payload }) => void Object.assign(state.user, payload),
    organizationChanged: (state, { payload }) => {
      state.organization = payload;
      const entry = state.workspaces.find((w) => w.id === payload.id);
      if (entry) entry.name = payload.name;
    },
  },
});

export const { sessionStarted, sessionEnded, sessionUnavailable, profileChanged, organizationChanged } = session.actions;
export const store = configureStore({ reducer: { session: session.reducer } });
export const useSession = () => useSelector((state) => state.session);
/** Hides controls the user cannot use. The API makes the actual access decision. */
export const useCan = () => {
  const { permissions } = useSession();
  return (permission) => permissions.includes(permission);
};
