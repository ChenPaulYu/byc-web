/**
 * RoomToys — the chair that turns and the ball that rolls in the baked room.
 *
 * Blender left both out of the room's pictures: the chair has its own, lit at four quarter turns,
 * and the ball takes its light from where it lies (roomPictures.ts). A drag spins the chair or pulls
 * the ball, and both go on by themselves when let go. A tap pushes the chair, and flies to the ball.
 * Used by BakedRoom.tsx.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useDrag } from '@use-gesture/react';
import * as THREE from 'three';
import { BALL_HOME, BALL_RADIUS, ground, kick, roll, type Ball } from './ballPhysics';
import { pointerCursor, requestFocus, type FocusHandler } from './CameraDirector';
import { kickSound } from './footsteps';
import { holdView } from './holdView';
import type { RoomPictures } from './roomPictures';
import type { Visitor } from './walk';

const FLOOR_Y = -18.04;
/** Where the chair's column stands. */
export const CHAIR_AXIS = new THREE.Vector3(-7.2, 0, 15.2);
const CHAIR_FACES = 0.3; // Blender set it down turned a little

interface ToyProps { pictures: RoomPictures; onDragChange: (dragging: boolean) => void }

const Chair: React.FC<ToyProps & { turn: THREE.Object3D }> = ({ pictures, turn, onDragChange }) => {
  const spin = useRef({ angle: 0, speed: 0, held: false, at: 0 });
  const grips = useRef<THREE.Group>(null);
  const reach = () => { pictures.loadTurned().catch(() => {}); };
  const pull = useDrag(({ delta: [dx], event, first, last, tap, timeStamp }) => {
    event?.stopPropagation();
    const state = spin.current;
    if (first) state.held = true;
    if (tap) { state.speed += state.speed < 0 ? -4.5 : 4.5; return; }
    if (last) return; // letting go is not a movement; it would only slow the spin
    // The side facing us follows the finger, from wherever we look.
    const step = dx * 0.0085;
    state.angle += step;
    const seconds = THREE.MathUtils.clamp(timeStamp - state.at, 8, 100) / 1000;
    state.at = timeStamp;
    state.speed += (THREE.MathUtils.clamp(step / seconds, -14, 14) - state.speed) * 0.4;
  }, { filterTaps: true, eventOptions: { passive: false } });

  useFrame((_, delta) => {
    const state = spin.current, step = Math.min(delta, 0.1);
    if (state.held) state.speed *= Math.exp(-3 * step); // a hand that rests stops it
    else if (state.speed) {
      state.angle += state.speed * step;
      state.speed *= Math.exp(-0.7 * step);
      state.speed -= Math.sign(state.speed) * Math.min(Math.abs(state.speed), 0.35 * step);
    } else if (turn.rotation.y === state.angle) return;
    turn.rotation.y = state.angle;
    grips.current!.rotation.y = state.angle + CHAIR_FACES;
    pictures.turnChair(state.angle);
  });

  return (
    <group ref={grips} position={[CHAIR_AXIS.x, FLOOR_Y, CHAIR_AXIS.z]} rotation={[0, CHAIR_FACES, 0]} name="chair-grip"
      {...pointerCursor} onPointerEnter={reach} {...holdView(pull() as object, { onDragChange, reach, letGo: () => { spin.current.held = false; } })}
      onClick={event => event.stopPropagation()}>
      {/* Never drawn, but still hit: the pointer's ray asks for shapes, not for what is visible. */}
      <mesh visible={false} position={[0, 9.3, 0]}><boxGeometry args={[10, 3, 9.6]} /></mesh>
      <mesh visible={false} position={[0, 17, 6]}><boxGeometry args={[9.6, 13, 2.2]} /></mesh>
      <mesh visible={false} position={[0, 25, 7.6]}><boxGeometry args={[6.4, 3.2, 1.6]} /></mesh>
      {[-6.5, 6.5].map(x => <mesh key={x} visible={false} position={[x, 12, 0]}><boxGeometry args={[2.2, 3.4, 5.6]} /></mesh>)}
    </group>
  );
};

/** The dark spot under the ball; the baked floor was lit without it. */
function shadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  fade.addColorStop(0, 'rgba(0,0,0,.92)');
  fade.addColorStop(0.28, 'rgba(0,0,0,.62)');
  fade.addColorStop(0.62, 'rgba(0,0,0,.2)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

const Football: React.FC<ToyProps & { skin: THREE.Texture; onFocus?: FocusHandler; focusDistance: number; visitor: React.RefObject<Visitor | null> }> = ({ pictures, skin, visitor, onDragChange, onFocus, focusDistance }) => {
  const ball = useRef<Ball>({ ...BALL_HOME, vx: 0, vz: 0 });
  const hand = useRef<{ x: number; z: number } | null>(null);
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Mesh>(null);
  const at = useMemo(() => ({ value: new THREE.Vector2(BALL_HOME.x, BALL_HOME.z) }), []);
  const material = useMemo(() => pictures.ballMaterial(skin, at, new THREE.Vector2(BALL_HOME.x, BALL_HOME.z)), [pictures, skin, at]);
  const shadow = useMemo(shadowTexture, []);
  useEffect(() => () => { material.dispose(); shadow.dispose(); }, [material, shadow]);
  const grip = useRef({ plane: new THREE.Plane(new THREE.Vector3(0, 1, 0)), hit: new THREE.Vector3(), dx: 0, dz: 0 });
  const roller = useRef({ axis: new THREE.Vector3(), turn: new THREE.Quaternion() });

  const pull = useDrag(({ event, first, last, tap }) => {
    const { ray, nativeEvent } = event as unknown as ThreeEvent<PointerEvent>;
    event?.stopPropagation();
    if (tap) {
      if (root.current) requestFocus(onFocus, root.current.getWorldPosition(new THREE.Vector3()), focusDistance, { stopPropagation() {}, nativeEvent }, 'football');
      return;
    }
    if (last || !ray) return;
    const { plane, hit } = grip.current;
    plane.constant = -(FLOOR_Y + BALL_RADIUS);
    // Looking level or up, the ray meets the floor nowhere near: leave the ball where it was pulled to.
    if (ray.direction.y > -0.05 || !ray.intersectPlane(plane, hit)) return;
    if (first) { grip.current.dx = ball.current.x - hit.x; grip.current.dz = ball.current.z - hit.z; }
    hand.current = { x: hit.x + grip.current.dx, z: hit.z + grip.current.dz };
  }, { filterTaps: true, eventOptions: { passive: false } });

  useFrame((_, delta) => {
    const state = ball.current, foot = visitor.current;
    if (foot && (foot.vx || foot.vz) && !hand.current) { const hard = kick(state, foot); if (hard > 1.5) kickSound(Math.min(1, hard / 12)); }
    if (!hand.current && !state.vx && !state.vz) return;
    const { x, z } = state;
    roll(state, Math.min(delta, 0.05), hand.current);
    const dx = state.x - x, dz = state.z - z, distance = Math.hypot(dx, dz);
    if (distance > 1e-5) {
      const { axis, turn } = roller.current;
      body.current!.quaternion.premultiply(turn.setFromAxisAngle(axis.set(dz, 0, -dx).divideScalar(distance), distance / BALL_RADIUS));
    }
    at.value.set(state.x, state.z);
    root.current!.position.set(state.x, FLOOR_Y + ground(state.x, state.z), state.z);
  });

  return (
    <group ref={root} name="football" position={[BALL_HOME.x, FLOOR_Y + ground(BALL_HOME.x, BALL_HOME.z), BALL_HOME.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0]} renderOrder={1} raycast={() => null}>
        <planeGeometry args={[BALL_RADIUS * 3.4, BALL_RADIUS * 3.4]} />
        <meshBasicMaterial map={shadow} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
      <mesh ref={body} position={[0, BALL_RADIUS, 0]} rotation={[0.5, 1.9, -0.25]} material={material} {...pointerCursor}
        {...holdView(pull() as object, { onDragChange, letGo: () => { hand.current = null; } })} onClick={event => event.stopPropagation()}>
        <sphereGeometry args={[BALL_RADIUS, 48, 32]} />
      </mesh>
    </group>
  );
};

export const RoomToys: React.FC<ToyProps & { turn: THREE.Object3D; skin: THREE.Texture; onFocus?: FocusHandler; focusDistance: number; visitor: React.RefObject<Visitor | null> }> = ({ turn, skin, onFocus, focusDistance, visitor, ...toy }) => (
  <>
    <Chair {...toy} turn={turn} />
    <Football {...toy} skin={skin} onFocus={onFocus} focusDistance={focusDistance} visitor={visitor} />
  </>
);
