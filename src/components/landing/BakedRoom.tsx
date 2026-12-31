/**
 * BakedRoom — the still room by day, at dusk or at night, with its light already in the pictures.
 *
 * Blender built the room once and lit it three times. public/room holds one model and, for each
 * time of day, one picture per group plus the photograph outside the window. roomPictures.ts loads
 * and blends them; nothing here is lit at runtime. Parts that move are separate meshes that
 * follow the live scene: `pad00..15` the MPC's pads, `fader0..1` the mixer's caps. `blind` and
 * `knob` belong to WindowBlind.tsx. Stage and
 * DeskGear stay mounted but unseen, because they still own every click, drag and focus flight.
 *
 * Reads: the live MPC group, `userData.pad` (primitives.tsx) and `userData.fader` (DeskGear.tsx).
 * Loading failures reject, and LandingScene then shows the live-lit room instead.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DeskPals, PALS, PALS_RISE } from './DeskPals';
import { PartTable } from './partMotion';
import { PICTURES, RoomPictures, type PictureName } from './roomPictures';
import type { FocusHandler } from './CameraDirector';
import { RoomThings } from './RoomThings';
import type { RoomLight } from './timeOfDay';
import { CHAIR_AXIS, RoomToys } from './RoomToys';
import type { Visitor } from './walk';
import { WindowBlind, foldable, type BlindState } from './WindowBlind';

const LIT = new THREE.Color('#ffffff');
const DIMMED = new THREE.Color('#6a6a86');
const PAD_REST_Y = 0.1;

type PadMaterial = THREE.MeshBasicMaterial & { userData: { hit: { value: THREE.Color } } };

/** A pad keeps its baked light and adds the colour of whoever is playing it. */
function padMaterial(pictures: RoomPictures): PadMaterial {
  const hit = { value: new THREE.Color(0, 0, 0) };
  const material = pictures.material('gear', {}, shader => {
    shader.uniforms.uHit = hit;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uHit;\nvoid main() {')
      .replace('#include <opaque_fragment>', `
        float hit = max(uHit.r, max(uHit.g, uHit.b));
        outgoingLight = outgoingLight * (1. - .55 * hit) + uHit * (.62 + outgoingLight * 1.6);
        #include <opaque_fragment>`);
  }) as PadMaterial;
  material.userData.hit = hit;
  return material;
}

/** Groups whose geometry carries the numbers of its movable things (partMotion.ts). */
const NUMBERED: readonly string[] = ['wall', 'gear', 'rest', 'back'];

/** What `loadBakedRoom` leaves in the group's `userData`. */
interface RoomData { pictures: RoomPictures; parts: PartTable; blind: BlindState; chair: THREE.Object3D; pals: THREE.Object3D[]; ballSkin: THREE.Texture }

export async function loadBakedRoom(gl: THREE.WebGLRenderer, light: RoomLight): Promise<THREE.Group> {
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  draco.preload(); // alongside the room, not after it
  const [gltf, pictures, ballSkin] = await Promise.all([
    new GLTFLoader().setDRACOLoader(draco).loadAsync('/room/room.glb'),
    RoomPictures.open(gl, light),
    new THREE.TextureLoader().loadAsync('/room/ball-skin.webp'),
  ]);
  draco.dispose(); // its workers are not needed again
  ballSkin.colorSpace = THREE.SRGBColorSpace;
  ballSkin.anisotropy = 4;
  const drop = { value: 0 };
  const parts = new PartTable();
  const chair = new THREE.Group();
  chair.position.copy(CHAIR_AXIS);
  const pals = PALS.map(({ name, at }) => { const pal = new THREE.Group(); pal.name = name; pal.position.copy(at); return pal; });
  gltf.scene.userData = { pictures, parts, chair, pals, ballSkin, blind: { drop, dim: pictures.dim, loadShades: () => pictures.loadShades(), shaded: () => pictures.shaded } } satisfies RoomData;
  const shared = new Map<PictureName, THREE.MeshBasicMaterial>();
  const material = (name: PictureName) => {
    if (!(PICTURES as readonly string[]).includes(name)) throw new Error(`public/room/room.glb: no picture for "${name}"`);
    if (!shared.has(name)) shared.set(name, pictures.material(name, {}, NUMBERED.includes(name) ? parts.movable : undefined));
    return shared.get(name)!;
  };
  gltf.scene.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.raycast = () => {}; // the unseen originals take the clicks
    if (mesh.name.startsWith('pad')) mesh.material = padMaterial(pictures);
    else if (mesh.name.startsWith('fader')) mesh.material = material('gear');
    else if (mesh.name.startsWith('pal')) mesh.material = material('pals');
    else if (mesh.name === 'chair') mesh.material = pictures.chairMaterial();
    else if (mesh.name === 'net') {
      mesh.material = pictures.chairMaterial({ transparent: true, opacity: 0.8 });
      mesh.renderOrder = 1;
    } else if (mesh.name === 'knob') mesh.material = material('blind');
    else if (mesh.name === 'blind') mesh.material = pictures.material('blind', {}, foldable(mesh, drop));
    else mesh.material = material(mesh.name as PictureName);
  });
  // What moves hangs from the point it moves about.
  const hang = (name: string, from: THREE.Object3D) => {
    const part = gltf.scene.getObjectByName(name);
    if (!part) throw new Error(`public/room/room.glb: no "${name}"`);
    from.attach(part);
  };
  gltf.scene.updateMatrixWorld(true);
  for (const name of NUMBERED) { // pivots are given in room units
    const mesh = gltf.scene.getObjectByName(name) as THREE.Mesh;
    mesh.geometry.applyMatrix4(mesh.matrixWorld);
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    mesh.frustumCulled = false;
  }
  chair.updateMatrixWorld();
  hang('chair', chair); // seat, back and arms; the foot belongs to the still room
  hang('net', chair);
  gltf.scene.add(chair);
  pals.forEach((pal, i) => { // modelled asleep, so their feet are below the grass
    pal.position.y -= PALS_RISE;
    pal.updateMatrixWorld();
    hang(PALS[i].name, pal);
    gltf.scene.add(pal);
  });
  return gltf.scene;
}

/** The MPC Sample prints symbols on these keys, not words. */
function drawSign(name: string): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = ctx.strokeStyle = '#f2f2f0';
  ctx.lineWidth = 9;
  if (name === 'STOP') ctx.fillRect(110, 14, 36, 36);
  else if (name === 'PLAY') {
    ctx.beginPath(); ctx.moveTo(110, 10); ctx.lineTo(152, 32); ctx.lineTo(110, 54); ctx.fill();
  } else {
    ctx.beginPath(); ctx.moveTo(108, 32); ctx.lineTo(148, 32);
    if (name === 'NXT') { ctx.moveTo(128, 12); ctx.lineTo(128, 52); }
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const SIGNAL: Record<string, string> = { PLAY: '#2bff5a', STOP: '#ffffff' };

/** The transport keys and knobs stay live, but were coloured for a white room and another machine. */
function dressLiveParts(live: THREE.Object3D): () => void {
  const undo: (() => void)[] = [];
  live.traverse(object => {
    const mesh = object as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!material?.color || (object as THREE.SkinnedMesh).isSkinnedMesh) return;
    let key = '';
    for (let at: THREE.Object3D | null = object; at; at = at.parent) {
      if (at.name.startsWith('transport-')) key = at.name.slice('transport-'.length);
    }
    const colour = material.color.getHexString();
    if (key && material.map) {
      const word = material.map, sign = drawSign(key);
      material.map = sign;
      material.needsUpdate = true;
      undo.push(() => { material.map = word; material.needsUpdate = true; sign.dispose(); });
      return;
    }
    if (colour === '9ca3af' && !key) { // knob tick marks: printed on the baked face already
      mesh.visible = false;
      undo.push(() => { mesh.visible = true; });
      return;
    }
    const isCap = colour === 'ffffff';
    let next: string | null = null;
    if (key) next = isCap ? '#8d867d' : SIGNAL[key] ?? '#5b5c60';
    else if (isCap && mesh.geometry.type === 'BoxGeometry' && !material.transparent) next = '#3a3a3e';
    if (!next) return;
    const was = material.color.clone();
    material.color.set(next);
    undo.push(() => { material.color.copy(was); });
    if (key && !isCap) { // the key's light becomes a bar along its front edge
      const z = mesh.position.z, scale = mesh.scale.clone();
      mesh.position.z = 0.115;
      mesh.scale.set(2.5, 2.6, 1);
      undo.push(() => { mesh.position.z = z; mesh.scale.copy(scale); });
    }
  });
  return () => undo.forEach(step => step());
}

interface Follower { live: THREE.Object3D; baked: THREE.Object3D; from: THREE.Vector3; rest: THREE.Vector3 }
const scratch = new THREE.Vector3();

export const BakedRoom: React.FC<{
  room: THREE.Group;
  live: React.RefObject<THREE.Group | null>;
  /** The time of day to show; it may change while the page stays open. */
  light: RoomLight;
  lightsOn: boolean;
  onFocus?: FocusHandler;
  ballDistance: number;
  visitor: React.RefObject<Visitor | null>;
} & Omit<React.ComponentProps<typeof WindowBlind>, 'room' | 'state'>> = ({ room, live, light, lightsOn, onFocus, ballDistance, visitor, ...blind }) => {
  const { scene } = useThree();
  const pads = useMemo(() => Array.from({ length: 16 }, (_, i) => {
    const mesh = room.getObjectByName(`pad${String(i).padStart(2, '0')}`) as THREE.Mesh;
    return { mesh, y: mesh.position.y, hit: (mesh.material as PadMaterial).userData.hit.value };
  }), [room]);
  const materials = useMemo(() => {
    const found = new Set<THREE.MeshBasicMaterial>();
    room.traverse(object => {
      if ((object as THREE.Mesh).isMesh && object.name !== 'out') found.add((object as THREE.Mesh).material as THREE.MeshBasicMaterial);
    });
    return [...found];
  }, [room]);
  const livePads = useRef<THREE.Mesh[]>([]);
  const faders = useRef<Follower[]>([]);
  const glow = useRef<THREE.PointLight>(null);

  const { pictures, parts, blind: blindState, chair, pals, ballSkin } = room.userData as RoomData;
  const leaving = useRef(0);
  useEffect(() => {
    window.clearTimeout(leaving.current); // StrictMode leaves and comes straight back
    void pictures.sharpen();
    return () => { leaving.current = window.setTimeout(() => { pictures.dispose(); parts.dispose(); }); };
  }, [pictures, parts]);
  useEffect(() => { pictures.follow(light); }, [pictures, light]);

  useEffect(() => {
    let restore = () => {};
    // The live parts finish building one tick after this effect.
    const id = window.setTimeout(() => { if (live.current) restore = dressLiveParts(live.current); }, 60);
    return () => { window.clearTimeout(id); restore(); };
  }, [live]);

  useFrame((_, delta) => {
    if (!livePads.current.length) {
      const found: THREE.Mesh[] = [];
      live.current?.traverse(object => { if (object.userData.pad !== undefined) found[object.userData.pad] = object as THREE.Mesh; });
      if (found.filter(Boolean).length === pads.length) livePads.current = found;
    }
    if (!faders.current.length) scene.traverse(object => {
      const channel = object.userData.fader;
      const baked = channel === undefined ? undefined : room.getObjectByName(`fader${channel}`);
      if (!baked) return;
      object.updateWorldMatrix(true, false);
      faders.current.push({ live: object, baked, from: object.getWorldPosition(new THREE.Vector3()), rest: baked.position.clone() });
    });
    for (const fader of faders.current) {
      fader.live.updateWorldMatrix(true, false);
      fader.baked.position.copy(fader.live.getWorldPosition(scratch).sub(fader.from).add(fader.rest));
    }
    let lit = 0;
    livePads.current.forEach((mesh, i) => {
      const material = mesh.material as THREE.MeshStandardMaterial;
      const { mesh: pad, y, hit } = pads[i];
      pad.position.y = y + mesh.position.y - PAD_REST_Y;
      hit.copy(material.emissive).multiplyScalar(material.emissiveIntensity);
      lit += Math.max(hit.r, hit.g, hit.b);
    });
    if (glow.current) glow.current.intensity = lit * 6;
    // The wall switch turns the whole picture down; the street outside keeps its own light.
    const ease = 1 - Math.exp(-7 * Math.min(delta, 0.1));
    for (const material of materials) material.color.lerp(lightsOn ? LIT : DIMMED, ease);
  });

  return (
    <>
      <primitive object={room} />
      <RoomToys pictures={pictures} turn={chair} skin={ballSkin} onDragChange={blind.onDragChange} onFocus={onFocus} focusDistance={ballDistance} visitor={visitor} />
      <RoomThings pictures={pictures} parts={parts} reducedMotion={blind.reducedMotion} wasADrag={blind.wasADrag} />
      <DeskPals bodies={pals} reducedMotion={blind.reducedMotion} onDragChange={blind.onDragChange} />
      <WindowBlind room={room} state={blindState} {...blind} />
      <pointLight ref={glow} position={[-2.2, 0.4, 0]} color="#ffb48a" distance={8} intensity={0} />
    </>
  );
};
