/** Shows a short confirmation. The app shell listens and displays it. */
export const toast = (message) => window.dispatchEvent(new CustomEvent('syncora:toast', { detail: message }));
