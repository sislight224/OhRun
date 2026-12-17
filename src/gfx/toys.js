// Looks of the fun items, and what they do around the runner: the bubble and the party.
import * as THREE from 'three';
import { TOY_COLORS, build, instanced, part, starGeometry, worldMaterial } from './shared.js';

const CREAM = 0xf0e8d2;
const FRIENDS = [[-5.4, -5], [5.4, -5], [-6.2, -12], [6.2, -12]]; // x, z beside the road
const dummy = new THREE.Object3D();

export const TOY_GEOMETRY = {
  magnet() {
    const c = TOY_COLORS.magnet;
    const leg = (s) => [
      part(new THREE.CylinderGeometry(0.15, 0.15, 0.4, 10), c, { at: [s * 0.36, -0.12, 0] }),
      part(new THREE.CylinderGeometry(0.155, 0.155, 0.2, 10), CREAM, { at: [s * 0.36, -0.42, 0] }),
    ];
    return build([part(new THREE.TorusGeometry(0.36, 0.15, 10, 18, Math.PI), c, { at: [0, 0.08, 0] }), ...leg(-1), ...leg(1)], true);
  },
  bubble() {
    return build([
      part(new THREE.SphereGeometry(0.46, 18, 14), TOY_COLORS.bubble),
      part(new THREE.SphereGeometry(0.12, 8, 6), 0xffffff, { at: [-0.2, 0.22, 0.34], scale: [1, 0.7, 0.5] }),
      part(new THREE.SphereGeometry(0.12, 8, 6), 0xffffff, { at: [0.2, 0.22, -0.34], scale: [1, 0.7, 0.5] }),
    ], true);
  },
  giant() {
    const dots = [[0, 0.5, 0], [0.34, 0.26, 0.2], [-0.34, 0.26, 0.2], [0.3, 0.26, -0.26], [-0.3, 0.26, -0.26], [0, 0.28, 0.4]];
    return build([
      part(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 10), CREAM, { at: [0, -0.28, 0] }),
      part(new THREE.SphereGeometry(0.54, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), TOY_COLORS.giant, { at: [0, -0.04, 0] }),
      part(new THREE.CylinderGeometry(0.54, 0.4, 0.08, 16), CREAM, { at: [0, -0.07, 0] }),
      ...dots.map((at) => part(new THREE.SphereGeometry(0.11, 8, 6), CREAM, { at })),
    ], true);
  },
  party() {
    const c = TOY_COLORS.party;
    const note = (s) => [
      part(new THREE.SphereGeometry(0.2, 12, 8), c, { at: [s * 0.3 - 0.1, -0.42, 0], scale: [1.2, 0.85, 0.8], rot: [0, 0, 0.3] }),
      part(new THREE.CylinderGeometry(0.05, 0.05, 0.95, 8), c, { at: [s * 0.3 + 0.08, 0.04, 0] }),
    ];
    return build([...note(-1), ...note(1), part(new THREE.BoxGeometry(0.72, 0.2, 0.12), c, { at: [0.08, 0.45, 0] })]);
  },
  gift() {
    const bow = (s) => part(new THREE.TorusGeometry(0.16, 0.055, 6, 14), CREAM, { at: [s * 0.16, 0.46, 0], rot: [0, 0, s * 0.5], scale: [1.2, 0.8, 1] });
    return build([
      part(new THREE.BoxGeometry(0.8, 0.62, 0.8), TOY_COLORS.gift, { at: [0, -0.12, 0] }),
      part(new THREE.BoxGeometry(0.9, 0.16, 0.9), TOY_COLORS.gift, { at: [0, 0.24, 0], boost: 1.4 }),
      part(new THREE.BoxGeometry(0.18, 0.82, 0.92), CREAM, { at: [0, -0.07, 0] }),
      part(new THREE.BoxGeometry(0.92, 0.82, 0.18), CREAM, { at: [0, -0.07, 0] }),
      bow(-1), bow(1),
    ]);
  },
};

export class ToyShow {
  constructor(scene) {
    // Drawn from the start at no size, so its shader never compiles mid-run.
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(TOY_COLORS.bubble) } },
      vertexShader: 'varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform vec3 uColor; varying vec3 vN, vV;
        void main(){
          vec3 n = normalize(vN); float rim = pow(1.0 - abs(dot(n, normalize(vV))), 2.2);
          float shine = smoothstep(0.975, 0.992, dot(n, normalize(vec3(-0.45, 0.6, 0.65))));
          gl_FragColor = vec4(mix(uColor, vec3(1.0), shine * 0.4), 0.05 + rim * 0.55 + shine * 0.2);
        }`,
    }));
    this.bubble.frustumCulled = false;
    this.bubble.renderOrder = 4;
    this.bubbleSize = 0;

    const leg = (s) => part(new THREE.CapsuleGeometry(0.09, 0.22, 3, 8), 0x8a6f3a, { at: [s * 0.22, -0.62, 0] });
    const eye = (s) => part(new THREE.SphereGeometry(0.07, 8, 6), 0x2a1f4a, { at: [s * 0.16, 0.06, 0.27], scale: [1, 1.5, 0.6] });
    this.friends = instanced(build([part(starGeometry(0.75, 0.42, 0.3), TOY_COLORS.party), eye(-1), eye(1), leg(-1), leg(1)]), worldMaterial({ glow: 0.3, rim: 0.1 }), FRIENDS.length);
    this.friendSize = 0;
    scene.add(this.bubble, this.friends);
  }

  update(dt, time, beat, sim, t, runner, calm) {
    const ease = 1 - Math.exp(-dt * 8);
    this.bubbleSize += ((sim.has('bubble', t) ? 1 : 0) - this.bubbleSize) * ease;
    const size = runner.size;
    const wobble = calm ? 0 : Math.sin(time * 3) * 0.02;
    this.bubble.position.set(runner.root.position.x, runner.root.position.y + size, 0);
    this.bubble.scale.set(1 + wobble, 1 - wobble, 1).multiplyScalar(Math.max(0.0001, 1.35 * size * this.bubbleSize));

    // Star friends hop along beside the road, one hop a beat.
    this.friendSize += ((sim.has('party', t) ? 1 : 0) - this.friendSize) * ease;
    this.friends.count = this.friendSize > 0.02 ? FRIENDS.length : 0;
    if (!this.friends.count) return;
    FRIENDS.forEach(([x, z], i) => {
      const hop = calm ? 0 : Math.abs(Math.sin(beat * Math.PI + (i % 2) * (Math.PI / 2)));
      dummy.position.set(x, 1.1 + hop * 0.45, z);
      dummy.rotation.set(0, -Math.sign(x) * 0.35, calm ? 0 : Math.sin(beat * Math.PI + i) * 0.22);
      dummy.scale.setScalar(this.friendSize);
      dummy.updateMatrix();
      this.friends.setMatrixAt(i, dummy.matrix);
    });
    this.friends.instanceMatrix.needsUpdate = true;
  }
}
