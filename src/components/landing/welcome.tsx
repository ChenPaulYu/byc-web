/**
 * The click browsers require before audio may start. Name and a way in — this is a personal
 * site, not a sampler running a self-test.
 *
 * Lives outside the Canvas on purpose: importing this file must not pull three.js. Home shows
 * this first, then keeps it in place while the instrument loads behind it. Only a rendered
 * room (or usable error fallback) starts the fade. Navigation is available before and during entry.
 * Its sky follows the visitor's clock (entrySky.ts).
 */

import React, { useState } from 'react';
import { INK, skyBackground, skyNow } from './entrySky';
import { SceneNavigation } from './fallback';

export const WelcomeScreen: React.FC<{ onEnter: () => void; onIntent?: () => void; fadeOut?: boolean; loading?: boolean }> = ({ onEnter, onIntent, fadeOut, loading }) => {
  const [sky] = useState(skyNow); // one visit, one sky
  const ink = INK[sky.ink];
  return (
  <div
    data-sky={sky.name}
    style={{ background: skyBackground(sky) }}
    data-entry-screen
    data-scene-loading={loading ? '' : undefined}
    inert={fadeOut}
    aria-hidden={fadeOut}
    className={`absolute inset-0 z-30 flex flex-col items-center justify-center select-none transition-opacity duration-500 motion-reduce:transition-none ${loading ? '' : 'cursor-pointer'} ${fadeOut ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
    onClick={loading ? undefined : onEnter}
  >
    <h1 className={`text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight mb-3 ${ink.title}`}>
      Bo-Yu Chen
    </h1>
    <p className={`font-mono text-sm sm:text-base tracking-wide mb-10 ${ink.sub}`}>
      Researcher // Engineer // Builder
    </p>

    <button
      onPointerEnter={onIntent}
      onFocus={onIntent}
      onPointerDown={onIntent}
      onClick={onEnter}
      disabled={loading}
      aria-label="Enter the interactive scene"
      className={`group flex items-center gap-3 px-6 py-3 rounded-full border focus-visible:outline-none focus-visible:ring-2 transition-all duration-300 ${ink.button}`}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" className="group-hover:scale-110 transition-transform" aria-hidden="true">
        <polygon points="3,1 13,8 3,15" />
      </svg>
      <span role={loading ? 'status' : undefined} className="text-sm font-medium tracking-wide uppercase">{loading ? 'Loading studio…' : 'Power on'}</span>
    </button>
    <div className="absolute bottom-10 inset-x-6"><SceneNavigation ink={sky.ink} /></div>
  </div>
  );
};
