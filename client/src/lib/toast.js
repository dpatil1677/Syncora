/** Shows a short message. The app shell listens and displays it. Tone 'error' is for things that did not work. */
export const toast = (message, tone = 'good') => window.dispatchEvent(new CustomEvent('syncora:toast', { detail: { message, tone } }));
