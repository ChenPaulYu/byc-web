/**
 * BakedRoom — the still room by day, at dusk or at night, with its light already in the pictures.
 *
 * Blender built the room once and lit it three times. public/room holds one model and, for each
 * time of day, one picture per group plus the photograph outside the window; a visit loads one of
 * the three. Nothing here is lit at runtime. Parts that move are separate meshes that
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
import type { RoomTime } from './entrySky';
import { WindowBlind, foldable, newShade, shadeable, type BlindState, type Drop } from './WindowBlind';

const PICTURES = ['wall', 'desk', 'gear', 'rest', 'back', 'blind', 'out'] as const;
/** Pictures that lose light when the blind comes down. */
const SHADED = ['wall', 'desk', 'gear', 'rest', 'back'];
const LIT = new THREE.Color('#ffffff');
const DIMMED = new THREE.Color('#6a6a86');
/** Small pictures open the door, then the ones that suit this screen replace them. */
type Size = 'small' | 'medium' | 'full';
/** AVIF is a third smaller at the same error. Browsers without it get WebP, no larger than medium. */
let avif = true;
const pictureUrl = (time: RoomTime, name: string, size: Size) => {
  const shown = !avif && size === 'full' && !name.endsWith('-shade') ? 'medium' : size;
  return `/room/${time}/${name}${shown === 'full' ? '' : `-${shown}`}.${avif ? 'avif' : 'webp'}`;
};

/** Decoded off the main thread, so a large picture arriving late does not stop the room. */
async function decodePicture(time: RoomTime, name: string, size: Size): Promise<ImageBitmap> {
  const url = pictureUrl(time, name, size), wasAvif = avif;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const file = await response.blob();
  try {
    return await createImageBitmap(file, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch (error) {
    if (!wasAvif) throw error;
    avif = false;
    return decodePicture(time, name, size);
  }
}
const PAD_REST_Y = 0.1;

type PadMaterial = THREE.MeshBasicMaterial & { userData: { hit: { value: THREE.Color } } };

/** A pad keeps its baked light and adds the colour of whoever is playing it. */
function padMaterial(source: THREE.MeshBasicMaterial): PadMaterial {
  const material = source.clone() as PadMaterial;
  material.userData.hit = { value: new THREE.Color(0, 0, 0) };
  material.onBeforeCompile = shader => {
    shader.uniforms.uHit = material.userData.hit;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uHit;\nvoid main() {')
      .replace('#include <opaque_fragment>', `
        float hit = max(uHit.r, max(uHit.g, uHit.b));
        outgoingLight = outgoingLight * (1. - .55 * hit) + uHit * (.62 + outgoingLight * 1.6);
        #include <opaque_fragment>`);
  };
  return material;
}

async function loadPicture(gl: THREE.WebGLRenderer, time: RoomTime, name: string, size: Size): Promise<THREE.Texture> {
  const image = await decodePicture(time, name, size);
  const map = new THREE.Texture(image);
  map.addEventListener('dispose', () => image.close());
  map.needsUpdate = true;
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
  // The street goes on past both ends of the photograph.
  if (name === 'out') map.wrapS = THREE.MirroredRepeatWrapping;
  gl.initTexture(map); // upload now, not on the first turn of the head
  return map;
}

export async function loadBakedRoom(gl: THREE.WebGLRenderer, time: RoomTime): Promise<THREE.Group> {
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  draco.preload(); // alongside the room, not after it
  const [gltf, ...maps] = await Promise.all([
    new GLTFLoader().setDRACOLoader(draco).loadAsync('/room/room.glb'),
    ...PICTURES.map(name => loadPicture(gl, time, name, 'small')),
  ]);
  draco.dispose(); // its workers are not needed again
  const materials = new Map<string, THREE.MeshBasicMaterial>(PICTURES.map((name, i) => [
    name, new THREE.MeshBasicMaterial({ map: maps[i], side: THREE.DoubleSide, toneMapped: false }),
  ]));
  const drop: Drop = { value: 0 }, dim: Drop = { value: 0 };
  const shades = Object.fromEntries(SHADED.map(name => [name, newShade()]));
  // Nearly 1 MB that only matters once someone reaches for the blind.
  let shading: Promise<void> | undefined;
  const loadShades = () => shading ??= Promise.all(SHADED.map(async name => {
    shades[name].value = await loadPicture(gl, time, `${name}-shade`, 'full');
  })).then(() => {}, () => { shading = undefined; throw new Error('blind shades'); });
  gltf.scene.userData = { time, blind: { drop, dim, loadShades } satisfies BlindState };
  const picture = (name: string) => {
    const material = materials.get(name);
    if (!material) throw new Error(`public/room/room.glb: no picture for "${name}"`);
    return material;
  };
  for (const name of SHADED) shadeable(picture(name), dim, shades[name]);
  gltf.scene.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.raycast = () => {}; // the unseen originals take the clicks
    if (mesh.name.startsWith('pad')) {
      const pad = padMaterial(picture('gear'));
      shadeable(pad, dim, shades.gear);
      mesh.material = pad;
    }
    else if (mesh.name.startsWith('fader')) mesh.material = picture('gear');
    else if (mesh.name === 'net') {
      const net = picture('rest').clone();
      net.transparent = true;
      net.opacity = 0.8;
      shadeable(net, dim, shades.rest);
      mesh.material = net;
      mesh.renderOrder = 1;
    } else if (mesh.name === 'knob') mesh.material = picture('blind').clone();
    else {
      mesh.material = picture(mesh.name);
      if (mesh.name === 'blind') foldable(mesh, mesh.material as THREE.MeshBasicMaterial, drop);
    }
  });
  return gltf.scene;
}

/** Replace the opening pictures one by one, desk first. A picture that fails simply stays small. */
async function sharpenRoom(gl: THREE.WebGLRenderer, room: THREE.Group, isCurrent: () => boolean) {
  const users = new Map<THREE.Texture, Set<THREE.MeshBasicMaterial>>();
  room.traverse(object => {
    if (!(object as THREE.Mesh).isMesh) return;
    const material = (object as THREE.Mesh).material as THREE.MeshBasicMaterial;
    users.set(material.map!, (users.get(material.map!) ?? new Set()).add(material));
  });
  // Full size costs about 330 MB of graphics memory, too much for an older phone.
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 768;
  const size: Size = phone ? 'medium' : 'full';
  for (const name of ['gear', 'desk', 'wall', 'out', 'rest', 'back', 'blind']) {
    const mesh = room.getObjectByName(name) as THREE.Mesh;
    const small = (mesh.material as THREE.MeshBasicMaterial).map!;
    const map = await loadPicture(gl, room.userData.time, name, size).catch(() => null);
    if (!isCurrent()) { map?.dispose(); return; }
    if (!map) continue;
    for (const material of users.get(small)!) material.map = map;
    small.dispose();
  }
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
  lightsOn: boolean;
} & Omit<React.ComponentProps<typeof WindowBlind>, 'room' | 'state'>> = ({ room, live, lightsOn, ...blind }) => {
  const { scene, gl } = useThree();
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

  useEffect(() => {
    let current = true;
    void sharpenRoom(gl, room, () => current);
    return () => { current = false; };
  }, [gl, room]);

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
      <WindowBlind room={room} state={room.userData.blind} {...blind} />
      <pointLight ref={glow} position={[-2.2, 0.4, 0]} color="#ffb48a" distance={8} intensity={0} />
    </>
  );
};
