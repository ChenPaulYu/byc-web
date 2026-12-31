/**
 * partMotion — moving single things inside the baked room without giving each a draw call of its own.
 *
 * A vertex knows the number of the thing it belongs to (`uv1.x` times 256, 0 for what stands still);
 * the shader looks up that thing's shift, turn and pivot in a small table. Used by BakedRoom.tsx,
 * which puts `movable` into the materials, and by RoomThings.tsx, which moves the things.
 */
import * as THREE from 'three';
import { PARTS } from './roomParts';

const WIDTH = 128;

export class PartTable {
  private readonly data = new Float32Array(WIDTH * 3 * 4);
  private readonly texture = new THREE.DataTexture(this.data, WIDTH, 3, THREE.RGBAFormat, THREE.FloatType);
  private readonly quaternion = new THREE.Quaternion();

  constructor() {
    if (PARTS.length >= WIDTH) throw new Error('partMotion: the table is too small');
    PARTS.forEach(({ pivot }, i) => {
      this.data.set([0, 0, 0, 1], (WIDTH + i + 1) * 4);
      this.data.set(pivot, (WIDTH * 2 + i + 1) * 4);
    });
    this.texture.needsUpdate = true;
  }

  /** Shift thing `index` (as in PARTS) and turn it about its pivot. */
  set(index: number, shift: THREE.Vector3, turn: THREE.Euler) {
    const { x, y, z, w } = this.quaternion.setFromEuler(turn);
    this.data.set([shift.x, shift.y, shift.z, 0], (index + 1) * 4);
    this.data.set([x, y, z, w], (WIDTH + index + 1) * 4);
    this.texture.needsUpdate = true;
  }

  /** Shader addition for materials whose geometry is in room units and carries the numbers. */
  readonly movable: THREE.Material['onBeforeCompile'] = shader => {
    shader.uniforms.uParts = { value: this.texture };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute vec2 uv1;\nuniform highp sampler2D uParts;\nvoid main() {')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        int part = int(uv1.x * 256. + .5);
        if (part > 0) {
          vec4 turn = texelFetch(uParts, ivec2(part, 1), 0);
          vec3 pivot = texelFetch(uParts, ivec2(part, 2), 0).xyz, arm = transformed - pivot;
          transformed = pivot + arm + 2. * cross(turn.xyz, cross(turn.xyz, arm) + turn.w * arm) + texelFetch(uParts, ivec2(part, 0), 0).xyz;
        }`);
  };

  dispose() { this.texture.dispose(); }
}
