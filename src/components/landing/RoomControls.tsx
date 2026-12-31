/**
 * RoomControls — being in the room: looking about and walking, without pointer lock.
 * Drag turns the head, never the room. A tap on the floor walks there; wheel, pinch and the up and
 * down arrows walk along the view; left and right arrows turn. walk.ts decides where a body goes,
 * this puts the eyes on it: height, the sway of steps, a look up from the floor on the way.
 * Reads: roomCamera policy, walk.ts, R3F camera/canvas; exposes CameraDirector's small flight seam.
 * Input remains transient; no per-pointer React renders. Listeners are removed on unmount.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { ground } from './ballPhysics';
import { Footsteps } from './footsteps';
import { constrainEye, turnView, type RoomControlHandle } from './roomCamera';
import { BENT, EYE, settle, sightFrom, Walker, type Visitor } from './walk';

interface Props {
  controlsRef: React.RefObject<RoomControlHandle | null>;
  target: [number, number, number];
  bounds: THREE.Box3;
  floorY: number;
  enabled: boolean;
  /** False during the game: one may look about, but stays at the desk. */
  canWalk: boolean;
  reducedMotion: boolean;
  /** Told where the visitor stands, so that things can be bumped into. */
  visitor: React.RefObject<Visitor | null>;
  onExplore: () => void;
  /** The visitor sets off on foot: whatever was being looked at closely is left behind. */
  onWalk: () => void;
  wasADrag: (event: { clientX: number; clientY: number }) => boolean;
}

/** Things that hide the floor behind them. A tap on them is not a tap on the floor. */
const SCREENS = [
  new THREE.Box3(new THREE.Vector3(-13.7, -2.8, -6.85), new THREE.Vector3(13.7, -1.9, 6.85)), // the desk
  new THREE.Box3(new THREE.Vector3(14.1, -18, 15.4), new THREE.Vector3(21.2, -6.4, 37.6)), // the cabinet
  new THREE.Box3(new THREE.Vector3(-17.8, -18, 34.6), new THREE.Vector3(-2.6, -2.8, 39.7)), // the bookcase
  new THREE.Box3(new THREE.Vector3(13.4, -18, -9.7), new THREE.Vector3(21.2, -2, -1.4)), // the side table
];
/** Radians a second the head follows a drag, and turns by itself on the way somewhere. */
const FOLLOW = 22, TURN = 2.4;
/** Where people look while walking: a little down. */
const AHEAD = -0.2;

const near = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function RoomControls({ controlsRef, target, bounds, floorY, enabled, canWalk, reducedMotion, visitor, onExplore, onWalk, wasADrag }: Props) {
  const { camera, gl } = useThree();
  const live = useRef({ enabled, canWalk, onExplore, onWalk });
  live.current = { enabled, canWalk, onExplore, onWalk };
  const ring = useRef<THREE.Mesh>(null);
  const mark = useRef({ shown: 0, going: false, pulse: 0 });
  const feet = useMemo(() => new Footsteps(), []);
  useEffect(() => { feet.load(); }, [feet]);

  /** The body, and the head on it. `yaw`/`pitch` run after `toYaw`/`toPitch`. */
  const body = useMemo(() => ({
    walker: new Walker(0, 0), height: EYE, yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, reach: 20,
    awake: false, afoot: false, sight: null as { yaw: number; pitch: number } | null, keys: new Set<string>(), looked: 0,
  }), []);

  const control = useMemo(() => {
    const listeners = { start: new Set<() => void>(), walk: new Set<() => void>() };
    const handle: RoomControlHandle & { start(): void; setOff(): void } = {
      target: new THREE.Vector3(...target),
      constrain: eye => constrainEye(eye, bounds),
      // Someone else placed the camera: the body goes with it, and the eyes keep that height until it walks.
      update: () => {
        constrainEye(camera.position, bounds);
        camera.lookAt(handle.target);
        camera.updateMatrixWorld();
        const ray = handle.target.clone().sub(camera.position);
        body.reach = Math.max(1, ray.length());
        body.yaw = body.toYaw = Math.atan2(ray.x, -ray.z);
        body.pitch = body.toPitch = Math.asin(THREE.MathUtils.clamp(ray.y / body.reach, -1, 1));
        body.height = camera.position.y;
        body.walker.place(camera.position.x, camera.position.z);
        body.awake = body.afoot = false;
        body.sight = null;
      },
      addEventListener: (type, listener) => { listeners[type].add(listener); },
      removeEventListener: (type, listener) => { listeners[type].delete(listener); },
      start: () => { listeners.start.forEach(listener => listener()); live.current.onExplore(); },
      setOff: () => {
        handle.start();
        body.awake = true;
        body.sight = null;
        if (body.afoot) return;
        body.afoot = true;
        body.reach = Math.max(body.reach, 20); // close looks shorten it, and the page hides itself then
        const { x, z } = settle(camera.position);
        body.walker.bend = 0;
        if (Math.hypot(x - camera.position.x, z - camera.position.z) > 0.01) body.walker.goTo({ x, z });
        listeners.walk.forEach(listener => listener());
        live.current.onWalk();
      },
    };
    return handle;
  }, [camera, target, bounds, body]);

  useEffect(() => { visitor.current = body.walker; return () => { visitor.current = null; }; }, [visitor, body]);

  useEffect(() => {
    controlsRef.current = control;
    control.update();
    const canvas = gl.domElement;
    const oldTabIndex = canvas.getAttribute('tabindex');
    const oldLabel = canvas.getAttribute('aria-label');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Studio view. Drag or use the left and right arrow keys to look around; tap the floor, scroll or use the up and down arrow keys to walk.');
    const pointers = new Map<number, { x: number; y: number; startX: number; startY: number }>();
    let dragging = false;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const look = (yaw: number, pitch: number) => {
      body.toYaw += yaw;
      body.toPitch = THREE.MathUtils.clamp(body.toPitch + pitch, -1.15, 1.15);
      body.awake = true;
      body.sight = null;
      body.looked = 1.6; // seconds during which the head is the visitor's own, even on the way
    };
    const down = (event: PointerEvent) => {
      if (!live.current.enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY });
    };
    const move = (event: PointerEvent) => {
      const p = pointers.get(event.pointerId);
      if (!p) return;
      if (!live.current.enabled) { pointers.clear(); dragging = false; return; }
      const previousSpread = spread();
      const dx = event.clientX - p.x, dy = event.clientY - p.y;
      p.x = event.clientX; p.y = event.clientY;
      if (!dragging && pointers.size === 1 && Math.hypot(p.x - p.startX, p.y - p.startY) <= 6) return;
      if (!dragging) { control.start(); dragging = true; }
      if (pointers.size > 1) {
        if (!live.current.canWalk) return;
        control.setOff();
        body.walker.nudge((spread() - previousSpread) * 0.05);
      } else {
        // One canvas-width drag is about half a turn; vertical sensitivity matches horizontal.
        const sensitivity = Math.PI / Math.max(480, canvas.clientWidth);
        look(-dx * sensitivity, dy * sensitivity);
      }
    };
    const up = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (!pointers.size) dragging = false;
    };
    const wheel = (event: WheelEvent) => {
      if (!live.current.enabled) return;
      event.preventDefault();
      if (!live.current.canWalk) return;
      control.setOff();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
      body.walker.nudge(THREE.MathUtils.clamp(-pixels * 0.024, -3.2, 3.2));
    };
    const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    const keyDown = (event: KeyboardEvent) => {
      if (!live.current.enabled || !ARROWS.includes(event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        if (!live.current.canWalk) return;
        control.setOff();
      } else control.start();
      body.keys.add(event.key);
      body.awake = true;
    };
    const keyUp = (event: KeyboardEvent) => { body.keys.delete(event.key); };
    const blur = () => { pointers.clear(); body.keys.clear(); dragging = false; };
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', blur);
    canvas.addEventListener('blur', blur);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    return () => {
      if (controlsRef.current === control) controlsRef.current = null;
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', blur);
      canvas.removeEventListener('blur', blur);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      if (oldTabIndex === null) canvas.removeAttribute('tabindex'); else canvas.setAttribute('tabindex', oldTabIndex);
      if (oldLabel === null) canvas.removeAttribute('aria-label'); else canvas.setAttribute('aria-label', oldLabel);
    };
  }, [camera, gl, control, controlsRef, body]);

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.05);
    const { walker, keys } = body, spot = ring.current!, at = mark.current;
    // The ring on the floor: faint under the mouse, a pulse where one is going.
    at.pulse = Math.max(0, at.pulse - step * 1.6);
    if (at.going && !walker.heading) at.going = false;
    const wish = at.going ? 0.75 : at.shown;
    const paint = spot.material as THREE.MeshBasicMaterial;
    paint.opacity += (wish - paint.opacity) * (1 - Math.exp(-9 * step));
    spot.visible = paint.opacity > 0.01;
    spot.scale.setScalar(1 + at.pulse * at.pulse * 0.9);

    if (!body.awake) return;
    body.looked = Math.max(0, body.looked - step);
    const turning = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    if (turning) body.toYaw += turning * TURN * 0.75 * step;

    if (body.afoot) {
      const bound = walker.heading;
      const stride = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      const down = walker.move(step, { x: Math.sin(body.yaw), z: -Math.cos(body.yaw) }, stride);
      if (down) feet.fall(ground(walker.x, walker.z) > 0.14 ? 'rug' : 'wood', walker.sway);
      const heading = walker.heading;
      if (heading && !body.looked) { // look where one is going, and up from the floor
        const away = Math.hypot(heading.x - walker.x, heading.z - walker.z);
        const turn = near(body.toYaw, Math.atan2(heading.x - walker.x, -(heading.z - walker.z)));
        if (away > 1.5) body.toYaw += THREE.MathUtils.clamp(turn * 3.2, -TURN, TURN) * walker.sway * step;
        body.toPitch += (AHEAD - body.toPitch) * (1 - Math.exp(-1.7 * step));
      }
      if (bound && !heading && !body.looked) body.sight = sightFrom(walker, body.toYaw);
      if (body.sight) {
        const turn = near(body.toYaw, body.sight.yaw), ease = 1 - Math.exp(-2.6 * step);
        body.toYaw += turn * ease;
        body.toPitch += (body.sight.pitch - body.toPitch) * ease;
        if (Math.abs(turn) < 0.004) body.sight = null;
      }
      const height = THREE.MathUtils.lerp(EYE, BENT, walker.bend * walker.bend * (3 - 2 * walker.bend));
      body.height += (height - body.height) * (1 - Math.exp(-5 * step));
    }
    const follow = reducedMotion ? 1 : 1 - Math.exp(-FOLLOW * step);
    body.yaw += (body.toYaw - body.yaw) * follow;
    body.pitch += (body.toPitch - body.pitch) * follow;

    let { height } = body, side = 0;
    if (body.afoot && !reducedMotion) { // the head dips as a foot lands, and leans over the standing leg
      const phase = walker.steps * Math.PI;
      height -= (1 - Math.abs(Math.sin(phase))) * 0.34 * walker.sway;
      side = Math.sin(phase) * 0.17 * walker.sway;
    }
    if (body.afoot) camera.position.set(walker.x + Math.cos(body.yaw) * side, height, walker.z + Math.sin(body.yaw) * side);
    control.target.set(
      Math.sin(body.yaw) * Math.cos(body.pitch), Math.sin(body.pitch), -Math.cos(body.yaw) * Math.cos(body.pitch),
    ).multiplyScalar(body.reach).add(camera.position);
    camera.lookAt(control.target);
    camera.updateMatrixWorld();

    const settled = Math.abs(body.toYaw - body.yaw) + Math.abs(body.toPitch - body.pitch) < 1e-4;
    const level = !body.afoot || (!walker.busy && Math.abs(body.height - THREE.MathUtils.lerp(EYE, BENT, walker.bend * walker.bend * (3 - 2 * walker.bend))) < 1e-3);
    if (settled && level && !keys.size && !walker.busy && !body.sight) body.awake = false;
  });

  const onFloor = (event: ThreeEvent<PointerEvent | MouseEvent>) => {
    const { ray, distance, point } = event, hit = new THREE.Vector3();
    if (point.x < -21 || point.x > 21 || point.z < -9.6 || point.z > 39.6) return null;
    return SCREENS.some(box => ray.intersectBox(box, hit) && hit.distanceTo(ray.origin) < distance - 0.1) ? null : point;
  };

  return (
    <>
      {/* The floor as something to step on. Never drawn, but still hit. */}
      <mesh name="walk-floor" visible={false} rotation={[-Math.PI / 2, 0, 0]} position={[0, floorY + 0.1, 15]}
        onPointerMove={event => {
          if (event.pointerType !== 'mouse' || mark.current.going) return;
          const first = document.body.style.cursor !== 'pointer'; // something else is under the mouse
          const point = live.current.enabled && live.current.canWalk && !event.buttons && first ? onFloor(event) : null;
          mark.current.shown = point ? 0.34 : 0;
          if (!point) return;
          const { x, z } = settle(point);
          ring.current!.position.set(x, floorY + 0.36, z);
        }}
        onPointerLeave={() => { mark.current.shown = 0; }}
        // Whatever can be used and is nearer has stopped the click before it gets here.
        onClick={event => {
          if (!live.current.enabled || !live.current.canWalk || wasADrag(event.nativeEvent)) return;
          const point = onFloor(event);
          if (!point) return;
          event.stopPropagation();
          control.setOff();
          const end = body.walker.goTo(point);
          body.looked = 0;
          if (!end) return;
          ring.current!.position.set(end.x, floorY + 0.36, end.z);
          mark.current = { shown: 0, going: true, pulse: 1 };
        }}>
        <planeGeometry args={[42, 49.2]} />
      </mesh>
      <mesh ref={ring} name="walk-ring" rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} raycast={() => null} visible={false}>
        <ringGeometry args={[1.02, 1.26, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  );
}
