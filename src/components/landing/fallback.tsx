/** Lightweight scene recovery and navigation, available even when the 3D bundle fails. */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { INK, skyBackground, skyNow, type EntrySky } from './entrySky';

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

export const SceneNavigation = ({ ink }: { ink: EntrySky['ink'] }) => {
  return (
    <nav aria-label="Site navigation" onClick={event => event.stopPropagation()} className="flex flex-wrap gap-4 justify-center">
      {['About', 'Projects', 'Blog', 'CV'].map(page => (
        <Link key={page} to={`/${page.toLowerCase()}`}
          className={`text-lg rounded-sm focus-visible:outline-none focus-visible:ring-2 transition-colors touch-manipulation ${INK[ink].link}`}>
          {page}
        </Link>
      ))}
    </nav>
  );
};

export const StaticFallback = () => {
  const [sky] = useState(skyNow);
  const ink = INK[sky.ink];
  return (
    <div style={{ background: skyBackground(sky) }} className="w-full h-screen flex flex-col items-center justify-center px-6">
      <h1 className={`text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight mb-3 text-center ${ink.title}`}>
        Bo-Yu Chen
      </h1>
      <p className={`font-mono text-sm sm:text-base tracking-wide mb-12 ${ink.sub}`}>
        Researcher // Engineer // Builder
      </p>
      <SceneNavigation ink={sky.ink} />
    </div>
  );
};
