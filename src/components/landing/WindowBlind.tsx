/**
 * WindowBlind — the wooden blind of the baked room, and what it does to the light.
 *
 * Blender baked the room twice, blind up and blind down. `*-shade.webp` keeps the share of each
 * picture's light that is left when it is down; `shadeable` blends towards it, so the dusk leaves
 * the room as the slats arrive. The slats are one mesh: `uv1.x` numbers them from the top (0) to
 * the bottom rail (1), and the vertex shader gathers them on the rail the way a real blind does.
 *
 * A pull on the cord sets the blind by hand; a tap on the cord or the window sends it all the way.
 * Used by BakedRoom.tsx. The measures below repeat the ones the blind was modelled with.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useDrag } from '@use-gesture/react';
import * as THREE from 'three';
import { BlindSound } from './blindSound';
import { pointerCursor } from './CameraDirector';

/** Slats below the head rail, their distance when let down, and when gathered. */
const SLATS = 27, PITCH = 0.82, GATHERED = 0.1;
const WINDOW = { x: -20.3, y: 6, z: 5.5, height: 23.4, width: 22.6 };
const CORD = { x: -19.45, top: 17.4, z: -4.95, travel: 7 };
/** Screen pixels of pull for the whole way, close to the cord's own travel at the usual distance. */
const PULL = 260;

const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.needsUpdate = true;

/** 0..1, one value shared by every material of a room. */
export type Drop = { value: number };
/** `drop` is how far down the blind hangs, `dim` how much of its shade the room shows. */
export interface BlindState { drop: Drop; dim: Drop; loadShades: () => Promise<void> }
type Shade = { value: THREE.Texture };

/** Let a baked material lose the window's light. Returns where its shade picture goes. */
export function shadeable(material: THREE.MeshBasicMaterial, drop: Drop, shade: Shade) {
  const before = material.onBeforeCompile;
  // three.js tells programs apart by this function's text, which is the same with or without `before`.
  const key = `shade:${before.toString()}`;
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uDrop = drop;
    shader.uniforms.uShade = shade;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uDrop;\nuniform sampler2D uShade;\nvoid main() {')
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb *= mix(vec3(1.), texture2D(uShade, vMapUv).rgb, uDrop);`);
  };
}

export const newShade = (): Shade => ({ value: white });

/** Fold the slats: each hangs from its ladder until the rising rail and those on it reach it. */
export function foldable(mesh: THREE.Mesh, material: THREE.MeshBasicMaterial, drop: Drop) {
  const scale = mesh.scale.y; // packed positions are not in room units
  material.onBeforeCompile = shader => {
    shader.uniforms.uDrop = drop;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute vec2 uv1;\nuniform float uDrop;\nvoid main() {')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float above = ${SLATS.toFixed(1)} * (1. - uv1.x);
        transformed.y += max(0., (1. - uDrop) * ${SLATS.toFixed(1)} - above) * ${((PITCH - GATHERED) / scale).toFixed(6)};`);
  };
  mesh.frustumCulled = false; // the shader moves it out of its own bounds
}

export const WindowBlind: React.FC<{
  room: THREE.Group;
  state: BlindState;
  reducedMotion: boolean;
  onDragChange: (dragging: boolean) => void;
  wasADrag: (event: { clientX: number; clientY: number }) => boolean;
}> = ({ room, state, reducedMotion, onDragChange, wasADrag }) => {
  const { drop, dim, loadShades } = state;
  const goal = useRef(drop.value);
  // The blind never waits for its shades: the light catches up when they arrive.
  const shade = useRef({ ready: false, amount: 0 });
  const sound = useMemo(() => new BlindSound(SLATS), []);
  // Fetched with the room, not on first reach: a finger gives no warning before it taps.
  useEffect(() => { sound.load().catch(() => {}); return () => sound.stop(); }, [sound]);
  const running = useRef(false);
  const reach = () => { if (!shade.current.ready) loadShades().then(() => { shade.current.ready = true; }, () => {}); };
  const held = useRef(false);
  const handle = useRef<THREE.Group>(null);
  const cord = useRef<THREE.Mesh>(null);
  const knob = useRef<{ mesh: THREE.Object3D; y: number } | null>(null);
  const toggle = () => {
    reach();
    goal.current = goal.current > 0.5 ? 0 : 1;
    running.current = true;
    sound.start(goal.current === 1, Math.abs(goal.current - drop.value));
  };

  const pull = useDrag(({ delta: [, dy], event, first, last, tap }) => {
    event?.stopPropagation();
    if (first) { held.current = true; running.current = false; sound.stop(); }
    if (last) { onDragChange(false); held.current = false; if (!tap) sound.stop(); }
    if (tap) toggle();
    else goal.current = THREE.MathUtils.clamp(goal.current + dy / PULL, 0, 1);
  }, { filterTaps: true, eventOptions: { passive: false } });

  const pulling = pull() as { onPointerDown?: (event: unknown) => void };

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1), before = drop.value;
    if (reducedMotion) drop.value = goal.current;
    else if (held.current) drop.value += (goal.current - drop.value) * (1 - Math.exp(-18 * step));
    else { // let go: it runs down at an even pace and settles softly
      const left = goal.current - drop.value;
      drop.value += Math.sign(left) * Math.min(Math.abs(left), step * Math.min(0.85, 0.06 + Math.abs(left) * 5));
    }
    if (held.current) sound.pull(drop.value, drop.value - before, step);
    if (running.current && Math.abs(goal.current - drop.value) < 0.004) { running.current = false; sound.land(goal.current === 1); }
    if (shade.current.ready) shade.current.amount = Math.min(1, shade.current.amount + step * 2.5);
    dim.value = drop.value * shade.current.amount;
    if (!knob.current) {
      const mesh = room.getObjectByName('knob')!;
      knob.current = { mesh, y: mesh.position.y };
    }
    const lowered = drop.value * CORD.travel;
    knob.current.mesh.position.y = knob.current.y - lowered;
    if (handle.current) handle.current.position.y = 5.6 - lowered;
    if (cord.current) {
      const length = CORD.top - 6.1 + lowered;
      cord.current.scale.y = length;
      cord.current.position.y = CORD.top - length / 2;
    }
  });

  return (
    <>
      <mesh ref={cord} position={[CORD.x, 12, CORD.z]} raycast={() => null}>
        <cylinderGeometry args={[0.055, 0.055, 1, 6]} />
        <meshBasicMaterial color="#5f4c36" toneMapped={false} />
      </mesh>
      {/* Drawn as nothing but still hit by the pointer; visible={false} would switch both off. */}
      <group ref={handle} position={[CORD.x, 5.6, CORD.z]}>
        <mesh name="blind-cord" position={[0, 1.4, 0]} {...(pulling as object)} {...pointerCursor} onPointerEnter={reach}
          // Hold the view from the first touch: the gesture itself only starts after a few pixels.
          onPointerDown={event => { reach(); if (event.button === 0) onDragChange(true); pulling.onPointerDown?.(event); }}
          onClick={event => event.stopPropagation()}>
          <boxGeometry args={[1.1, 5, 1.6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>
      <mesh name="blind-window" position={[WINDOW.x, WINDOW.y, WINDOW.z]} rotation={[0, Math.PI / 2, 0]} {...pointerCursor}
        onPointerEnter={reach}
        onClick={event => { event.stopPropagation(); if (!wasADrag(event.nativeEvent)) toggle(); }}>
        <planeGeometry args={[WINDOW.width, WINDOW.height]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
    </>
  );
};
