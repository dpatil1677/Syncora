import { Component } from 'react';
import { buttonClass } from './ui.jsx';

/** Shown in place of a page that crashed. The rest of the app keeps working, and moving to another page tries again. */
export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error('A page crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="grid min-h-[60vh] place-items-center px-6 text-center">
        <div>
          <h1 className="text-2xl font-semibold">This page stopped working</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-muted">Everything you saved is safe. Reload the page to continue. If it happens again, tell your administrator what you were doing.</p>
          <button type="button" className={buttonClass('primary', 'mt-5')} onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
