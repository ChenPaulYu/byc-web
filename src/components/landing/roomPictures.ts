/**
 * The baked room's pictures: loading them, and blending two times of day in the shader.
 *
 * Every material samples the same place in a `from` and a `to` picture, which works because Blender
 * lit one packed room three times. The share of light left under the lowered blind (`*-shade`) is
 * applied to each before they are mixed. Used by BakedRoom.tsx; timeOfDay.ts says what to show.
 */
import * as THREE from 'three';
import type { RoomLight, RoomTime } from './timeOfDay';

export const PICTURES = ['wall', 'desk', 'gear', 'rest', 'back', 'blind', 'out'] as const;
export type PictureName = typeof PICTURES[number];
/** Pictures that lose light when the blind comes down. */
const SHADED: readonly PictureName[] = ['wall', 'desk', 'gear', 'rest', 'back'];
/** What the eye is on first gets sharp first. */
const SHARPEN: readonly PictureName[] = ['gear', 'desk', 'wall', 'out', 'rest', 'back', 'blind'];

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

const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.needsUpdate = true;

interface Shown { size: Size; map: THREE.Texture }
/** One time of day, as far as it has been loaded. */
interface LightSet { maps: Map<PictureName, Shown>; shades: Map<PictureName, THREE.Texture> }
type Slot<T> = { value: T };
interface Slots { mapA: Slot<THREE.Texture>; mapB: Slot<THREE.Texture>; shadeA: Slot<THREE.Texture>; shadeB: Slot<THREE.Texture> }

export class RoomPictures {
  /** 0 while the blind is up, 1 when the room shows all of its shade. */
  readonly dim: Slot<number> = { value: 0 };
  private readonly mix: Slot<number> = { value: 0 };
  private readonly sets = new Map<RoomTime, LightSet>();
  private readonly slots: Record<PictureName, Slots>;
  private light: RoomLight;
  private shading = false;
  private disposed = false;
  /** Loads run one after another, so an older one never overwrites a newer one. */
  private work: Promise<void> = Promise.resolve();

  private constructor(private readonly gl: THREE.WebGLRenderer, light: RoomLight) {
    this.light = light;
    const slot = () => ({ value: white as THREE.Texture });
    this.slots = Object.fromEntries(PICTURES.map(name =>
      [name, { mapA: slot(), mapB: slot(), shadeA: slot(), shadeB: slot() }])) as Record<PictureName, Slots>;
  }

  /** Resolves with small pictures, enough to open the room with. */
  static async open(gl: THREE.WebGLRenderer, light: RoomLight): Promise<RoomPictures> {
    const pictures = new RoomPictures(gl, light);
    await Promise.all(pictures.times().flatMap(time => PICTURES.map(name => pictures.fetch(time, name, 'small'))));
    pictures.show();
    return pictures;
  }

  /** A material that shows one picture. Pass `extend` to add to its shader; its text tells programs apart. */
  material(name: PictureName, options: THREE.MeshBasicMaterialParameters = {}, extend?: THREE.Material['onBeforeCompile']) {
    const material = new THREE.MeshBasicMaterial({ map: white, side: THREE.DoubleSide, toneMapped: false, ...options });
    const { mapA, mapB, shadeA, shadeB } = this.slots[name];
    material.customProgramCacheKey = () => `room:${extend?.toString() ?? ''}`;
    material.onBeforeCompile = (shader, renderer) => {
      Object.assign(shader.uniforms, { uMapA: mapA, uMapB: mapB, uShadeA: shadeA, uShadeB: shadeB, uMix: this.mix, uDim: this.dim });
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `
          uniform sampler2D uMapA, uMapB, uShadeA, uShadeB;
          uniform float uMix, uDim;
          vec3 roomLight(sampler2D picture, sampler2D shade) {
            return texture2D(picture, vMapUv).rgb * mix(vec3(1.), texture2D(shade, vMapUv).rgb, uDim);
          }
          void main() {`)
        .replace('#include <map_fragment>', `
          diffuseColor.rgb *= mix(roomLight(uMapA, uShadeA), roomLight(uMapB, uShadeB), uMix);`);
      extend?.call(material, shader, renderer);
    };
    return material;
  }

  /** Replace the opening pictures one by one. A picture that fails simply stays as it is. */
  sharpen(): Promise<void> {
    return this.queue(async () => {
      const times = this.times(), size = this.size();
      for (const name of SHARPEN) {
        await Promise.all(times.map(async time => {
          if (this.sets.get(time)?.maps.get(name)?.size !== size) await this.fetch(time, name, size).catch(() => {});
        }));
        if (this.disposed) return;
        this.show();
      }
    });
  }

  /** Turn to another light. Pictures it still needs are fetched first; until then the old light stays. */
  follow(light: RoomLight): void {
    const needed = light.mix > 0 ? [light.from, light.to] : [light.from];
    const missing = () => needed.filter(time => this.sets.get(time)?.maps.size !== PICTURES.length);
    const samePair = light.from === this.light.from && light.to === this.light.to;
    if (samePair && !missing().length) { this.light = light; this.mix.value = light.mix; return; }
    void this.queue(async () => {
      try {
        await Promise.all(missing().flatMap(time =>
          [...PICTURES.map(name => this.fetch(time, name, 'medium')), ...this.shading ? this.fetchShades(time) : []]));
      } catch { return; } // the next turn of the clock tries again
      if (this.disposed) return;
      this.light = light;
      this.show();
      for (const [time, set] of this.sets) if (!needed.includes(time)) { this.release(set); this.sets.delete(time); }
      void this.sharpen();
    });
  }

  /** The light under the blind: some 0.5 MB that only matter once someone reaches for it. */
  loadShades(): Promise<void> {
    this.shading = true;
    return this.queue(async () => {
      await Promise.all(this.times().flatMap(time => this.fetchShades(time)));
      if (!this.disposed) this.show();
    });
  }

  dispose() {
    this.disposed = true;
    this.sets.forEach(set => this.release(set));
    this.sets.clear();
  }

  private queue(job: () => Promise<void>): Promise<void> {
    const run = this.work.then(() => this.disposed ? undefined : job());
    this.work = run.catch(() => {});
    return run;
  }

  private times(): RoomTime[] {
    return this.light.mix > 0 ? [this.light.from, this.light.to] : [this.light.from];
  }

  /** Full size costs about 330 MB of graphics memory: too much for an older phone, or for two lights at once. */
  private size(): Size {
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 768;
    return phone || this.light.mix > 0 ? 'medium' : 'full';
  }

  private show() {
    const from = this.sets.get(this.light.from)!, to = this.sets.get(this.light.to) ?? from;
    for (const name of PICTURES) {
      const slot = this.slots[name];
      slot.mapA.value = from.maps.get(name)!.map;
      slot.mapB.value = to.maps.get(name)!.map;
      slot.shadeA.value = from.shades.get(name) ?? white;
      slot.shadeB.value = to.shades.get(name) ?? white;
    }
    this.mix.value = this.light.mix;
  }

  private setOf(time: RoomTime): LightSet {
    let set = this.sets.get(time);
    if (!set) this.sets.set(time, set = { maps: new Map(), shades: new Map() });
    return set;
  }

  private async fetch(time: RoomTime, name: PictureName, size: Size) {
    const map = await this.load(time, name, size);
    if (this.disposed) { map.dispose(); return; }
    const { maps } = this.setOf(time), old = maps.get(name);
    maps.set(name, { size, map });
    if (!old) return;
    // It may be on screen: hand its slots over before letting it go.
    const slot = this.slots[name];
    for (const side of [slot.mapA, slot.mapB]) if (side.value === old.map) side.value = map;
    old.map.dispose();
  }

  private fetchShades(time: RoomTime): Promise<void>[] {
    return SHADED.filter(name => !this.sets.get(time)?.shades.has(name)).map(async name => {
      const shade = await this.load(time, `${name}-shade`, 'full');
      if (this.disposed) shade.dispose(); else this.setOf(time).shades.set(name, shade);
    });
  }

  private async load(time: RoomTime, name: string, size: Size): Promise<THREE.Texture> {
    const image = await decodePicture(time, name, size);
    const map = new THREE.Texture(image);
    map.addEventListener('dispose', () => image.close());
    map.needsUpdate = true;
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    // The street goes on past both ends of the photograph.
    if (name === 'out') map.wrapS = THREE.MirroredRepeatWrapping;
    this.gl.initTexture(map); // upload now, not on the first turn of the head
    return map;
  }

  private release(set: LightSet) {
    set.maps.forEach(({ map }) => map.dispose());
    set.shades.forEach(shade => shade.dispose());
  }
}
