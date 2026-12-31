/**
 * The baked room's pictures: loading them, and blending two times of day in the shader.
 *
 * Every material samples the same place in a `from` and a `to` picture, which works because Blender
 * lit one packed room three times. The share of light left under the lowered blind (`*-shade`) is
 * applied to each before they are mixed. Used by BakedRoom.tsx; timeOfDay.ts says what to show.
 */
import * as THREE from 'three';
import { LAMP_TINT } from './lampTint';
import type { RoomLight, RoomTime } from './timeOfDay';

/** `chair0` is the chair as it stands. `ball` holds the light on a white ball by direction, `floor` by place. */
export const PICTURES = ['wall', 'desk', 'gear', 'rest', 'back', 'blind', 'out', 'chair0', 'pals', 'ball', 'floor'] as const;
/** The chair lit after a quarter, half and three-quarter turn; fetched once someone turns it. */
const TURNED = ['chair1', 'chair2', 'chair3'] as const;
export type PictureName = typeof PICTURES[number] | typeof TURNED[number];
const CHAIR = ['chair0', ...TURNED] as const;
/** So small that they come in one size. */
const TINY: readonly string[] = ['ball', 'floor'];
/** The floor picture covers this rectangle of the room: x, z, width, depth. */
const FLOOR = new THREE.Vector4(-21.12, -9.62, 42.24, 49.24);
/** Pictures that lose light when the blind comes down. */
const SHADED: readonly PictureName[] = ['wall', 'desk', 'gear', 'rest', 'back', 'chair0', 'pals', 'ball', 'floor'];
/** What the eye is on first gets sharp first. */
const SHARPEN: readonly PictureName[] = ['gear', 'desk', 'wall', 'pals', 'out', 'rest', 'back', 'blind', 'chair0'];

/** Small pictures open the door, then the ones that suit this screen replace them. */
type Size = 'small' | 'medium' | 'full';

/** AVIF is a third smaller at the same error. Browsers without it get WebP, no larger than medium. */
let avif = true;
const pictureUrl = (time: RoomTime, name: string, size: Size) => {
  const shown = TINY.includes(name) ? 'full' : !avif && size === 'full' && !EXTRA.test(name) ? 'medium' : size;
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

/** `-shade`, `-desk` and `-globe` pictures come in one size. */
const EXTRA = /-(shade|desk|globe)$/;
/** Seconds that unused light is kept, in case someone is playing with a switch. */
const KEEP = 20;
const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.needsUpdate = true;

interface Shown { size: Size; map: THREE.Texture }
/** One time of day, as far as it has been loaded. */
interface LightSet { maps: Map<PictureName, Shown>; shades: Map<PictureName, THREE.Texture>; lamps: Record<Lamp, Map<PictureName, THREE.Texture>> }
type Slot<T> = { value: T };

/** The lamp by the desk and the round one on the cabinet. */
export type Lamp = 'desk' | 'globe';
const LAMPS: readonly Lamp[] = ['desk', 'globe'];
/** Pictures baked again with either lamp the other way round; the rest is only tinted. */
const LAMPED: readonly PictureName[] = ['wall', 'desk', 'gear', 'rest', 'back'];
/** By day the lamps are off until someone turns them on; else on until someone turns them off. */
const BURNS: Record<RoomTime, boolean> = { day: false, dusk: true, night: true };
interface LampSlots { deskA: Slot<THREE.Texture>; deskB: Slot<THREE.Texture>; globeA: Slot<THREE.Texture>; globeB: Slot<THREE.Texture> }
interface Slots { mapA: Slot<THREE.Texture>; mapB: Slot<THREE.Texture>; shadeA: Slot<THREE.Texture>; shadeB: Slot<THREE.Texture> }

const newSlots = (): Slots => ({ mapA: { value: white }, mapB: { value: white }, shadeA: { value: white }, shadeB: { value: white } });
const copySlots = (to: Slots, from: Slots) => { for (const key of ['mapA', 'mapB', 'shadeA', 'shadeB'] as const) to[key].value = from[key].value; };

const ROOM_LIGHT = `
  uniform sampler2D uMapA, uMapB, uShadeA, uShadeB;
  uniform float uMix, uDim;
  uniform vec3 uTintA, uTintB;
  vec3 lightOf(sampler2D picture, sampler2D shade, vec2 at) {
    return texture2D(picture, at).rgb * mix(vec3(1.), texture2D(shade, at).rgb, uDim);
  }
  vec3 roomLight(vec2 at) { return mix(lightOf(uMapA, uShadeA, at) * uTintA, lightOf(uMapB, uShadeB, at) * uTintB, uMix); }
`;

export class RoomPictures {
  /** 0 while the blind is up, 1 when the room shows all of its shade. */
  readonly dim: Slot<number> = { value: 0 };
  private readonly mix: Slot<number> = { value: 0 };
  private readonly sets = new Map<RoomTime, LightSet>();
  private readonly slots: Record<PictureName, Slots>;
  private light: RoomLight;
  private shading = false;
  /** Seconds since the shades, and each lamp's pictures, last showed. */
  private readonly unused = { shades: 0, desk: 0, globe: 0 };
  /** What the visitor made of each lamp; null leaves it to the time of day. */
  private readonly lampOn: Record<Lamp, boolean | null> = { desk: null, globe: null };
  private readonly lampSlots: Record<string, LampSlots>;
  /** How far each picture is turned to the other state of a lamp: desk `from` and `to`, globe `from` and `to`. */
  private readonly lampMix = { value: new THREE.Vector4() };
  private readonly tintA = { value: new THREE.Color(1, 1, 1) };
  private readonly tintB = { value: new THREE.Color(1, 1, 1) };
  private turned = false;
  /** The two quarter turns the chair stands between, and how far it is from the first to the second. */
  private readonly chairNear = newSlots();
  private readonly chairNext = newSlots();
  private readonly chairTurn: Slot<number> = { value: 0 };
  private chairAngle = 0;
  private disposed = false;
  /** Loads run one after another, so an older one never overwrites a newer one. */
  private work: Promise<void> = Promise.resolve();

  private constructor(private readonly gl: THREE.WebGLRenderer, light: RoomLight) {
    this.light = light;
    this.slots = Object.fromEntries([...PICTURES, ...TURNED].map(name => [name, newSlots()])) as Record<PictureName, Slots>;
    this.lampSlots = Object.fromEntries(LAMPED.map(name => [name, { deskA: { value: white }, deskB: { value: white }, globeA: { value: white }, globeB: { value: white } }]));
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
    const lamps = this.lampSlots[name];
    if (!lamps) return this.lit(this.slots[name], 'diffuseColor.rgb *= roomLight(vMapUv);', options, extend);
    return this.lit(this.slots[name], `
      vec3 lampsA = mix(vec3(1.), texture2D(uDeskA, vMapUv).rgb * 2., uLamps.x) * mix(vec3(1.), texture2D(uGlobeA, vMapUv).rgb * 2., uLamps.z);
      vec3 lampsB = mix(vec3(1.), texture2D(uDeskB, vMapUv).rgb * 2., uLamps.y) * mix(vec3(1.), texture2D(uGlobeB, vMapUv).rgb * 2., uLamps.w);
      diffuseColor.rgb *= mix(lightOf(uMapA, uShadeA, vMapUv) * lampsA, lightOf(uMapB, uShadeB, vMapUv) * lampsB, uMix);`, options, (shader, renderer) => {
      Object.assign(shader.uniforms, { uDeskA: lamps.deskA, uDeskB: lamps.deskB, uGlobeA: lamps.globeA, uGlobeB: lamps.globeB, uLamps: this.lampMix });
      shader.fragmentShader = `uniform sampler2D uDeskA, uDeskB, uGlobeA, uGlobeB;\nuniform vec4 uLamps;\n${shader.fragmentShader}`;
      extend?.call(shader, shader, renderer);
    }, `lamps:${extend?.toString() ?? ''}`);
  }

  /** The chair keeps the room's light where it is while it turns under it. See `turnChair`. */
  chairMaterial(options: THREE.MeshBasicMaterialParameters = {}) {
    const next = this.chairNext, turn = this.chairTurn;
    return this.lit(this.chairNear, `
      vec3 nextA = lightOf(uNextA, uNextShadeA, vMapUv), nextB = lightOf(uNextB, uNextShadeB, vMapUv);
      diffuseColor.rgb *= mix(roomLight(vMapUv), mix(nextA * uTintA, nextB * uTintB, uMix), uTurn);`, options, function chair(shader) {
      Object.assign(shader.uniforms, { uNextA: next.mapA, uNextB: next.mapB, uNextShadeA: next.shadeA, uNextShadeB: next.shadeB, uTurn: turn });
      shader.fragmentShader = `uniform sampler2D uNextA, uNextB, uNextShadeA, uNextShadeB;\nuniform float uTurn;\n${shader.fragmentShader}`;
    });
  }

  /** The ball: its own pattern, lit from the room's directions, brighter or darker by where it lies. */
  ballMaterial(skin: THREE.Texture, at: Slot<THREE.Vector2>, home: THREE.Vector2) {
    const floor = this.slots.floor;
    return this.lit(this.slots.ball, `
      vec3 facing = normalize(vFacing);
      vec2 direction = vec2(atan(facing.x, facing.z) / 6.2831853 + .5, asin(clamp(facing.y, -1., 1.)) / 3.1415927 + .5);
      vec3 here = floorLight(uAt), usual = floorLight(uHome);
      diffuseColor.rgb = texture2D(map, vMapUv).rgb * roomLight(vec2(direction.x, 1. - direction.y))
        * clamp((here + .02) / (usual + .02), .3, 1.9);`, { map: skin }, function ball(shader) {
      Object.assign(shader.uniforms, { uFloorA: floor.mapA, uFloorB: floor.mapB, uFloorShadeA: floor.shadeA, uFloorShadeB: floor.shadeB, uRoom: { value: FLOOR }, uAt: at, uHome: { value: home } });
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vFacing;\nvoid main() {\nvFacing = mat3(modelMatrix) * normal;');
      shader.fragmentShader = shader.fragmentShader.replace('vec3 roomLight(', `
        uniform sampler2D uFloorA, uFloorB, uFloorShadeA, uFloorShadeB;
        uniform vec4 uRoom;
        uniform vec2 uAt, uHome;
        varying vec3 vFacing;
        vec3 floorLight(vec2 place) {
          vec2 at = (place - uRoom.xy) / uRoom.zw;
          at.y = 1. - at.y;
          return mix(lightOf(uFloorA, uFloorShadeA, at), lightOf(uFloorB, uFloorShadeB, at), uMix);
        }
        vec3 roomLight(`);
    });
  }

  private lit(slots: Slots, light: string, options: THREE.MeshBasicMaterialParameters, extend?: THREE.Material['onBeforeCompile'], key = extend?.toString() ?? '') {
    const material = new THREE.MeshBasicMaterial({ map: white, side: THREE.DoubleSide, toneMapped: false, ...options });
    material.customProgramCacheKey = () => `room:${light}${key}`;
    material.onBeforeCompile = (shader, renderer) => {
      Object.assign(shader.uniforms, { uMapA: slots.mapA, uMapB: slots.mapB, uShadeA: slots.shadeA, uShadeB: slots.shadeB, uMix: this.mix, uDim: this.dim, uTintA: this.tintA, uTintB: this.tintB });
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${ROOM_LIGHT}\nvoid main() {`)
        .replace('#include <map_fragment>', light);
      extend?.call(material, shader, renderer);
    };
    return material;
  }

  /** `angle` in radians from where Blender put the chair, counter-clockwise from above. */
  turnChair(angle: number) {
    this.chairAngle = angle;
    const quarter = ((angle / (Math.PI / 2)) % 4 + 4) % 4, first = Math.floor(quarter) % 4;
    copySlots(this.chairNear, this.slots[CHAIR[first]]);
    copySlots(this.chairNext, this.slots[CHAIR[(first + 1) % 4]]);
    this.chairTurn.value = quarter - Math.floor(quarter);
  }

  /** Is this lamp burning now? */
  burns(lamp: Lamp): boolean {
    return this.lampOn[lamp] ?? BURNS[this.light.mix > 0.5 ? this.light.to : this.light.from];
  }

  /** Turn a lamp over. The switch works at once; the room follows as soon as its pictures are here. */
  turnLamp(lamp: Lamp): boolean {
    const on = this.lampOn[lamp] = !this.burns(lamp);
    void this.loadLamp(lamp).catch(() => {});
    return on;
  }

  loadLamp(lamp: Lamp): Promise<void> {
    return this.queue(async () => {
      await Promise.all(this.times().flatMap(time => this.fetchLamp(time, lamp)));
      if (!this.disposed) this.show();
    });
  }

  /** Whether the light under the blind is here to be shown. */
  get shaded(): boolean {
    return this.shading && this.times().every(time => SHADED.every(name => this.sets.get(time)?.shades.has(name)));
  }

  /** Let go of what nobody sees any more; it comes back from the browser's cache when it is wanted. */
  private rest(seconds: number) {
    const { unused } = this, any = (held: (set: LightSet) => number) => [...this.sets.values()].some(set => held(set) > 0);
    unused.shades = this.dim.value < 0.001 && any(set => set.shades.size) ? unused.shades + seconds : 0;
    if (unused.shades > KEEP) {
      unused.shades = 0;
      this.drop(set => set.shades, () => this.dim.value < 0.001, () => { this.shading = false; });
    }
    for (const lamp of LAMPS) {
      const natural = () => this.lampOn[lamp] === null || this.times().every(time => this.lampOn[lamp] === BURNS[time]);
      unused[lamp] = natural() && any(set => set.lamps[lamp].size) ? unused[lamp] + seconds : 0;
      if (unused[lamp] <= KEEP) continue;
      unused[lamp] = 0;
      this.drop(set => set.lamps[lamp], natural, () => { this.lampOn[lamp] = null; });
    }
  }

  private drop(of: (set: LightSet) => Map<PictureName, THREE.Texture>, still: () => boolean, done: () => void) {
    void this.queue(async () => {
      if (!still()) return;
      done();
      const gone = [...this.sets.values()].flatMap(set => { const held = of(set), pictures = [...held.values()]; held.clear(); return pictures; });
      this.show();
      gone.forEach(picture => picture.dispose());
    });
  }

  /** Every frame: a filament takes a moment to warm and to die. */
  tick(seconds: number) {
    this.rest(seconds);
    const ease = 1 - Math.exp(-16 * seconds), { x, y, z, w } = this.lampMix.value, { from, to } = this.light;
    const wish = (lamp: Lamp, time: RoomTime) => {
      const on = this.lampOn[lamp];
      return on !== null && on !== BURNS[time] && this.sets.get(time)?.lamps[lamp].size === LAMPED.length ? 1 : 0;
    };
    const goal = [wish('desk', from), wish('desk', to), wish('globe', from), wish('globe', to)];
    this.lampMix.value.set(x + (goal[0] - x) * ease, y + (goal[1] - y) * ease, z + (goal[2] - z) * ease, w + (goal[3] - w) * ease);
    const tint = (colour: THREE.Color, time: RoomTime, desk: number, globe: number) => {
      const a = LAMP_TINT[time].desk, b = LAMP_TINT[time].globe;
      colour.setRGB((1 + (a[0] - 1) * desk) * (1 + (b[0] - 1) * globe), (1 + (a[1] - 1) * desk) * (1 + (b[1] - 1) * globe), (1 + (a[2] - 1) * desk) * (1 + (b[2] - 1) * globe));
    };
    tint(this.tintA.value, from, this.lampMix.value.x, this.lampMix.value.z);
    tint(this.tintB.value, to, this.lampMix.value.y, this.lampMix.value.w);
  }

  /** The chair's light at its other three sides. Until it is here, the chair takes its first light with it. */
  loadTurned(): Promise<void> {
    if (this.turned) return Promise.resolve();
    this.turned = true;
    return this.queue(async () => {
      await Promise.all(this.times().flatMap(time => this.fetchTurned(time)));
      if (!this.disposed) this.show();
    });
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
    const missing = () => needed.filter(time => !PICTURES.every(name => this.sets.get(time)?.maps.has(name)));
    const samePair = light.from === this.light.from && light.to === this.light.to;
    if (samePair && !missing().length) { this.light = light; this.mix.value = light.mix; return; }
    void this.queue(async () => {
      try {
        await Promise.all(missing().flatMap(time =>
          [...PICTURES.map(name => this.fetch(time, name, 'medium')),
            ...LAMPS.filter(lamp => this.lampOn[lamp] !== null).flatMap(lamp => this.fetchLamp(time, lamp)),
            ...this.turned ? this.fetchTurned(time) : [], ...this.shading ? this.fetchShades(time) : []]));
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

  /** Full size costs about 190 MB of graphics memory: too much for an older phone, or for two lights at once. */
  private size(): Size {
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 768;
    return phone || this.light.mix > 0 ? 'medium' : 'full';
  }

  private show() {
    const from = this.sets.get(this.light.from)!, to = this.sets.get(this.light.to) ?? from;
    const turned = TURNED.every(name => from.maps.has(name) && to.maps.has(name));
    for (const name of [...PICTURES, ...TURNED]) {
      const slot = this.slots[name], shown = !turned && (CHAIR as readonly string[]).includes(name) ? 'chair0' : name;
      slot.mapA.value = from.maps.get(shown)!.map;
      slot.mapB.value = to.maps.get(shown)!.map;
      slot.shadeA.value = from.shades.get(shown) ?? white;
      slot.shadeB.value = to.shades.get(shown) ?? white;
    }
    for (const name of LAMPED) {
      const slot = this.lampSlots[name];
      slot.deskA.value = from.lamps.desk.get(name) ?? white;
      slot.deskB.value = to.lamps.desk.get(name) ?? white;
      slot.globeA.value = from.lamps.globe.get(name) ?? white;
      slot.globeB.value = to.lamps.globe.get(name) ?? white;
    }
    this.mix.value = this.light.mix;
    this.turnChair(this.chairAngle);
  }

  private setOf(time: RoomTime): LightSet {
    let set = this.sets.get(time);
    if (!set) this.sets.set(time, set = { maps: new Map(), shades: new Map(), lamps: { desk: new Map(), globe: new Map() } });
    return set;
  }

  private async fetch(time: RoomTime, name: PictureName, size: Size) {
    const map = await this.load(time, name, size);
    if (this.disposed) { map.dispose(); return; }
    const { maps } = this.setOf(time), old = maps.get(name);
    maps.set(name, { size, map });
    if (!old) return;
    // It may be on screen: hand its slots over before letting it go.
    for (const slot of [...Object.values(this.slots), this.chairNear, this.chairNext]) {
      for (const side of [slot.mapA, slot.mapB]) if (side.value === old.map) side.value = map;
    }
    old.map.dispose();
  }

  private fetchTurned(time: RoomTime): Promise<void>[] {
    const loads = TURNED.filter(name => !this.sets.get(time)?.maps.has(name)).map(name => this.fetch(time, name, 'medium'));
    return this.shading ? [...loads, ...this.fetchShades(time)] : loads;
  }

  private fetchShades(time: RoomTime): Promise<void>[] {
    const names = this.turned ? [...SHADED, ...TURNED] : SHADED;
    return names.filter(name => !this.sets.get(time)?.shades.has(name)).map(async name => {
      const shade = await this.load(time, `${name}-shade`, 'full');
      if (this.disposed) shade.dispose(); else this.setOf(time).shades.set(name, shade);
    });
  }

  private fetchLamp(time: RoomTime, lamp: Lamp): Promise<void>[] {
    return LAMPED.filter(name => !this.sets.get(time)?.lamps[lamp].has(name)).map(async name => {
      const picture = await this.load(time, `${name}-${lamp}`, 'full');
      if (this.disposed) picture.dispose(); else this.setOf(time).lamps[lamp].set(name, picture);
    });
  }

  private async load(time: RoomTime, name: string, size: Size): Promise<THREE.Texture> {
    const image = await decodePicture(time, name, size);
    const map = new THREE.Texture(image);
    map.needsUpdate = true;
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    // The street goes on past both ends of the photograph.
    if (name === 'out') map.wrapS = THREE.MirroredRepeatWrapping;
    this.gl.initTexture(map); // upload now, not on the first turn of the head
    image.close(); // the graphics card has its own copy, and this one is as large
    return map;
  }

  private release(set: LightSet) {
    set.maps.forEach(({ map }) => map.dispose());
    set.shades.forEach(shade => shade.dispose());
    for (const lamp of LAMPS) set.lamps[lamp].forEach(picture => picture.dispose());
  }
}
