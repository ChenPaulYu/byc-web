/** Lightweight scene recovery and navigation, available even when the 3D bundle fails. */
import React from 'react';
import { Link } from 'react-router-dom';

// Error boundary for 3D canvas failures (e.g., WebGL not supported)
export class CanvasErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback: React.ReactNode; onError?: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; fallback: React.ReactNode; onError?: () => void }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    this.props.onError?.();
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export const SceneNavigation = () => {
  return (
    <nav aria-label="Site navigation" onClick={event => event.stopPropagation()} className="flex flex-wrap gap-4 justify-center">
      {['About', 'Projects', 'Blog', 'CV'].map(page => (
        <Link key={page} to={`/${page.toLowerCase()}`}
          className="text-lg text-white/85 hover:text-[#ffc48a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffc48a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1b1a2b] transition-colors touch-manipulation">
          {page}
        </Link>
      ))}
    </nav>
  );
};

export const StaticFallback = () => {
  return (
    <div className="w-full h-screen bg-[#1b1a2b] flex flex-col items-center justify-center px-6">
      <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight text-white mb-3 text-center">
        Bo-Yu Chen
      </h1>
      <p className="text-white/70 font-mono text-sm sm:text-base tracking-wide mb-12">
        Researcher // Engineer // Builder
      </p>
      <SceneNavigation />
    </div>
  );
};
