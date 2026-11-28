import { Component, type ReactNode } from 'react';

/** Keeps the rest of the app usable if the map (WebGL, tiles) throws. */
export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('FireWatch map error', error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
