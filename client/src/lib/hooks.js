import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from './api.js';

/** Loads a GET endpoint. Pass null to skip it. Keeps showing old data while reloading. A new revision loads it again. */
export function useResource(path, revision = 0) {
  const [state, setState] = useState({ data: null, error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    api
      .get(path, { signal: controller.signal })
      .then(({ data }) => setState({ data, error: null }))
      .catch((err) => {
        if (!controller.signal.aborted) setState((s) => ({ ...s, error: describeError(err) }));
      });
    return () => controller.abort();
  }, [path, version, revision]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, loading: Boolean(path) && !state.data && !state.error, reload };
}

/** After a refused form, moves to the first field that needs fixing. Its message is read out with it. */
const focusProblem = () =>
  setTimeout(() => (document.querySelector('dialog[open]') ?? document).querySelector('[aria-invalid="true"]')?.focus(), 50);

/** Tracks one submission: busy flag, message, and errors by field name. */
export function useAction() {
  const [state, setState] = useState({ busy: false, error: null });
  const run = useCallback(async (fn) => {
    setState({ busy: true, error: null });
    try {
      const result = await fn();
      setState({ busy: false, error: null });
      return { ok: true, result };
    } catch (err) {
      const error = describeError(err);
      setState({ busy: false, error });
      focusProblem();
      return { ok: false, error };
    }
  }, []);
  const clear = useCallback(() => setState({ busy: false, error: null }), []);
  return { ...state, fields: state.error?.fields ?? {}, run, clear };
}

export const formValues = (event) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};

/** Reads #token=... from an email link. */
export const useLinkToken = () => useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'))[0];

export const formatDate = (value, timeZone, withTime = false) => {
  const options = { dateStyle: 'medium', ...(withTime && { timeStyle: 'short' }), ...(timeZone && { timeZone }) };
  return new Intl.DateTimeFormat(undefined, options).format(new Date(value));
};

/** Returns the value once it has stopped changing, for search boxes. */
export function useDebounced(value, delay = 250) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

export const query = (params) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
