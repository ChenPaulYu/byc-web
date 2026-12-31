/**
 * DeskPals — the two toys on his desk: a block of earth each, with someone small asleep inside.
 *
 * Pulled by the leaf they stretch, pop out with a yelp and stand swaying on the grass; a tap or a
 * push sends them back in. Blender lit them standing outside, because asleep nearly all of them is
 * in the dark (`pals` in roomPictures.ts). Used by BakedRoom.tsx.
 */
import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useDrag } from '@use-gesture/react';
import * as THREE from 'three';
import { loadRoomSound, playRoomSound } from './audio';
import { pointerCursor } from './CameraDirector';
import { holdView } from './holdView';

/** Where each one's feet stand once out; `voice` is how fast its recordings play. */
export const PALS = [
  { name: 'pal0', at: new THREE.Vector3(4.55, -0.95, -2.75), voice: 1.32 },
  { name: 'pal1', at: new THREE.Vector3(5.75, -0.95, -1.75), voice: 1.08 },
];
/** How far they rise from sleep to standing. */
export const PALS_RISE = 0.62;
const OUT = PALS_RISE;
/** Pixels of pull that free them. Until then they give a little, ever less. */
const FREE = 46, GIVE = 0.17;

const FILE = '/sounds/pals.m4a';
/** [start, length] in seconds. */
const HELLO = [[0.12, 0.472], [0.712, 0.452], [1.284, 0.502], [1.906, 0.412], [2.438, 0.442]];
const BYE = [[3.0, 0.812], [3.932, 0.712], [4.764, 0.632], [5.516, 0.632]];
const POP = [[6.268, 0.112], [6.5, 0.092], [6.712, 0.102], [6.934, 0.162]];
const PLOP = [[7.216, 0.152], [7.488, 0.202], [7.81, 0.142], [8.072, 0.112]];

const any = (takes: number[][]) => takes[Math.floor(Math.random() * takes.length)];
const say = (takes: number[][], gain: number, rate: number) => {
  const [start, length] = any(takes);
  playRoomSound(FILE, { start, length, gain, rate: rate * (0.96 + Math.random() * 0.08) });
};

interface PalProps {
  body: THREE.Object3D;
  at: THREE.Vector3;
  voice: number;
  reducedMotion: boolean;
  onDragChange: (dragging: boolean) => void;
}

const Pal: React.FC<PalProps> = ({ body, at, voice, reducedMotion, onDragChange }) => {
  const state = useRef({ y: 0, speed: 0, out: false, held: false, pull: 0, acted: false, hello: 0, clock: Math.random() * 9 });

  const pop = () => {
    const pal = state.current;
    if (pal.out) return;
    pal.out = true;
    pal.speed = 3.4;
    pal.hello = 0.11; // the voice comes just after the pop
    say(POP, 0.5, 1);
  };
  const dive = () => {
    const pal = state.current;
    if (!pal.out) return;
    pal.out = false;
    pal.speed = 1.3; // a little hop first
    say(BYE, 0.5, voice);
  };

  const drag = useDrag(({ movement: [, my], event, first, tap }) => {
    event?.stopPropagation();
    const pal = state.current;
    if (tap) { if (pal.out) dive(); else pop(); return; }
    if (first) { pal.held = true; pal.acted = false; }
    if (pal.acted) return; // one pull, one pop
    pal.pull = pal.out ? 0 : Math.max(0, -my);
    if (!pal.out && -my > FREE) { pal.acted = true; pop(); }
    else if (pal.out && my > FREE * 0.7) { pal.acted = true; dive(); }
  }, { filterTaps: true, eventOptions: { passive: false } });

  useFrame((_, delta) => {
    const pal = state.current, step = Math.min(delta, 0.04);
    if (!pal.out && !pal.held && !pal.y && !pal.speed) return; // asleep
    pal.clock += step;
    if (pal.hello > 0 && (pal.hello -= step) <= 0) say(HELLO, 0.55, voice);
    const tugging = pal.held && !pal.acted && !pal.out; // a hand that pushed them in no longer holds them
    const tugged = tugging ? GIVE * (1 - Math.exp(-pal.pull / FREE)) : 0;
    if (reducedMotion) {
      if (!pal.out && pal.y > 0.3) say(PLOP, 0.6, 1);
      pal.y = pal.out ? OUT : tugged;
      pal.speed = 0;
    } else if (pal.out || tugging) { // a spring, loose enough to overshoot
      pal.speed += ((pal.out ? OUT : tugged) - pal.y) * 190 * step - pal.speed * 11 * step;
      pal.y += pal.speed * step;
    } else { // falls back in
      pal.speed -= 16 * step;
      pal.y += pal.speed * step;
      if (pal.y <= 0) {
        if (pal.speed < -1.2) say(PLOP, 0.6, 1);
        pal.y = 0;
        pal.speed = 0;
      }
    }
    const still = reducedMotion ? 0 : 1, standing = Math.min(1, Math.max(0, pal.y / OUT));
    const stretch = THREE.MathUtils.clamp(pal.speed * 0.045, -0.16, 0.2) * still + tugged * 0.5;
    const shiver = tugging ? Math.sin(pal.clock * 46) * 0.05 * Math.min(1, pal.pull / FREE) * still : 0;
    body.position.y = at.y - OUT + pal.y;
    body.rotation.z = (Math.sin(pal.clock * 2.6) * 0.085 * still) * standing + shiver;
    body.rotation.y = Math.sin(pal.clock * 0.9) * 0.4 * standing * still;
    const breath = Math.sin(pal.clock * 5.2) * 0.018 * standing * still;
    body.scale.set(1 - stretch * 0.5 - breath * 0.5, 1 + stretch + breath, 1 - stretch * 0.5 - breath * 0.5);
  });

  return (
    // Never drawn, but still hit. Wide enough for a finger: the toy is about fifty pixels on screen.
    <mesh visible={false} name={`${body.name}-grip`} position={[at.x, at.y - 0.1, at.z]} {...pointerCursor}
      {...holdView(drag() as object, { onDragChange, letGo: () => { state.current.held = false; state.current.pull = 0; } })}
      onClick={event => event.stopPropagation()}>
      <boxGeometry args={[1.2, 1.9, 1.2]} />
    </mesh>
  );
};

export const DeskPals: React.FC<{ bodies: THREE.Object3D[]; reducedMotion: boolean; onDragChange: (dragging: boolean) => void }> = ({ bodies, ...rest }) => {
  useEffect(() => { loadRoomSound(FILE).catch(() => {}); }, []);
  return <>{PALS.map(({ name, at, voice }, i) => <Pal key={name} body={bodies[i]} at={at} voice={voice} {...rest} />)}</>;
};
