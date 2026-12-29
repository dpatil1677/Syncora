import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter } from 'react-router';
import App from './App.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import './index.css';
import { store } from './lib/store.js';

// Set by the server on the staging copy only.
const { stage } = document.documentElement.dataset;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {stage && (
      <p className="pointer-events-none fixed top-0 left-1/2 z-50 -translate-x-1/2 rounded-b-lg bg-[#8a4b00] px-3 text-xs font-semibold text-white capitalize">
        {stage}<span className="sr-only"> copy, for testing only</span>
      </p>
    )}
    <Provider store={store}>
      <BrowserRouter>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </BrowserRouter>
    </Provider>
  </StrictMode>,
);
