// The hero: a hooded star courier, built from primitives and animated to the beat.
import * as THREE from 'three';
import { build, part, worldMaterial } from './shared.js';

const CLOAK = 0x4a3fd0;
const CLOAK_DARK = 0x2c2590;
const GOLD = 0xffcf70;
const SKIN = 0x2a1f4a;
const SEGMENTS = 14;
const HURT = new THREE.Color(0xc0392f);

export class Runner {
  constructor(scene) {
    this.root = new THREE.Group();
    this.pose = new THREE.Group();
    this.root.add(this.pose);
    scene.add(this.root);
    const material = worldMaterial({ glow: 0.2, rim: 0.28, rimColor: 0xa9b8e0, roughness: 0.7 });
    this.material = material;
    this.rim = material.userData.uniforms.uRim.value.clone();
    this.hurt = 0;
    const mesh = (parts, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(build(parts), material);
      m.position.set(x, y, z);
      m.frustumCulled = false;
      parent.add(m);
      return m;
    };

    this.hips = new THREE.Group();
    this.hips.position.y = 0.78;
    this.pose.add(this.hips);

    this.torso = mesh([
      part(new THREE.CylinderGeometry(0.17, 0.4, 0.74, 10), CLOAK, { at: [0, 0.3, 0] }),
      part(new THREE.CylinderGeometry(0.405, 0.43, 0.08, 10), GOLD, { at: [0, -0.07, 0], boost: 1.2 }),
      part(new THREE.CylinderGeometry(0.28, 0.3, 0.07, 10), GOLD, { at: [0, 0.28, 0], boost: 1.1 }),
      part(new THREE.OctahedronGeometry(0.13), 0xfff0b0, { at: [0, 0.4, 0.27], scale: [0.8, 1, 0.5], boost: 2.6 }),
    ], this.hips);

    this.head = mesh([
      part(new THREE.SphereGeometry(0.3, 14, 10), SKIN, { at: [0, 0, -0.06] }),
      part(new THREE.SphereGeometry(0.37, 14, 10, 0, Math.PI * 2, 0, 2.1), CLOAK, { at: [0, 0.02, 0.05], rot: [0.5, 0, 0] }),
      part(new THREE.ConeGeometry(0.33, 0.7, 10), CLOAK, { at: [0, 0.42, 0.16], rot: [0.4, 0, 0] }),
      part(new THREE.TorusGeometry(0.33, 0.035, 6, 16), GOLD, { at: [0, 0.16, 0.06], rot: [1.97, 0, 0], boost: 1.2 }),
      part(new THREE.OctahedronGeometry(0.12), 0xfff0b0, { at: [0, 0.8, 0.32], boost: 3.5 }),
      part(new THREE.SphereGeometry(0.055, 8, 6), 0xbff8ff, { at: [0.12, 0.02, -0.34], boost: 5 }),
      part(new THREE.SphereGeometry(0.055, 8, 6), 0xbff8ff, { at: [-0.12, 0.02, -0.34], boost: 5 }),
    ], this.torso, 0, 0.86, 0);

    const limb = (r, len, c) => part(new THREE.CapsuleGeometry(r, len, 3, 8), c, { at: [0, -len / 2, 0] });
    this.arms = [1, -1].map((s) => {
      const upper = mesh([limb(0.085, 0.26, CLOAK_DARK)], this.torso, s * 0.25, 0.56, 0);
      const fore = mesh([limb(0.075, 0.22, CLOAK_DARK), part(new THREE.SphereGeometry(0.1, 8, 6), GOLD, { at: [0, -0.3, 0], boost: 1.1 })], upper, 0, -0.3, 0);
      return { upper, fore, s };
    });
    this.legs = [1, -1].map((s) => {
      const upper = mesh([limb(0.11, 0.3, SKIN)], this.hips, s * 0.15, 0, 0);
      const fore = mesh([
        limb(0.09, 0.26, SKIN),
        part(new THREE.CylinderGeometry(0.13, 0.12, 0.2, 8), GOLD, { at: [0, -0.2, 0], boost: 1.1 }),
        part(new THREE.BoxGeometry(0.2, 0.13, 0.36), 0x9ff2ff, { at: [0, -0.36, -0.06], boost: 1.8 }),
      ], upper, 0, -0.36, 0);
      return { upper, fore, s };
    });

    this.scarves = [makeScarf(scene, 0xc8607e, -0.1), makeScarf(scene, 0xc98a52, 0.1)];

    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color() }, uLift: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform vec3 uColor; uniform float uLift;
        void main(){ float r = length(vUv); float disc = smoothstep(0.55, 0.1, r) * 0.6 * (1.0 - uLift * 0.6); float ring = smoothstep(0.06, 0.0, abs(r - 0.62 - uLift * 0.25)); gl_FragColor = vec4(uColor * ring * 0.8, max(disc, ring * 0.8)); }`,
    }));
    this.shadow.renderOrder = 3;
    scene.add(this.shadow);
    this.slide = 0;
    this.lean = 0;
    this.flip = 0;
  }

  setAccent(c) { this.shadow.material.uniforms.uColor.value.copy(c); }

  /** `heading` is how sharply the road is turning under the runner. */
  update(dt, time, beat, sim, t, heading = 0) {
    const x = sim.xAt(t);
    const y = sim.heightAt(t);
    const sliding = sim.slidingAt(t);
    const ease = (rate) => 1 - Math.exp(-dt * rate);
    this.slide += ((sliding ? 1 : 0) - this.slide) * ease(26);
    const vx = dt > 0 ? (x - this.root.position.x) / dt : 0;
    this.lean += (Math.max(-1, Math.min(1, vx / 14)) - this.lean) * ease(16);

    // One full stride per beat puts a footfall on every half beat.
    const phase = beat * Math.PI * 2;
    const air = Math.min(1, y / 0.5);
    const ground = (1 - air) * (1 - this.slide);
    this.root.position.set(x, y, 0);
    this.pose.position.set(0, Math.abs(Math.sin(phase)) * 0.13 * ground + this.slide * 0.12, -this.slide * 0.8);
    this.pose.rotation.set(-0.14 * (1 - this.slide) + this.slide * 1.12, -this.lean * 0.45 - Math.atan(heading), -this.lean * 0.4 - heading * 0.35);
    this.torso.rotation.set(this.slide * -0.35, Math.sin(phase) * 0.16 * ground, 0);
    this.head.rotation.set(0.12 - this.slide * 0.6, -this.torso.rotation.y * 0.8, 0);

    for (const { upper, fore, s } of this.legs) {
      const swing = Math.sin(phase + (s > 0 ? 0 : Math.PI));
      const lift = Math.max(0, Math.cos(phase + (s > 0 ? 0 : Math.PI)));
      upper.rotation.x = swing * 0.95 * ground + air * (s > 0 ? 1.25 : 0.2) + this.slide * (s > 0 ? 0.5 : 0.15);
      fore.rotation.x = -(0.25 + lift * 1.35) * ground - air * (s > 0 ? 1.5 : 1.1) - this.slide * (s > 0 ? 0.1 : 0.7);
    }
    for (const { upper, fore, s } of this.arms) {
      const swing = Math.sin(phase + (s > 0 ? Math.PI : 0));
      upper.rotation.set(swing * 0.9 * ground - air * 0.4 - this.slide * 0.7, 0, s * (0.18 + air * 1.1 + this.slide * 0.8));
      fore.rotation.x = 0.35 + 1.0 * ground;
    }

    // A steady warm tint, not a blink, while briefly invulnerable after a hit.
    this.hurt += ((!sim.dead && t < sim.safeUntil ? 1 : 0) - this.hurt) * ease(9);
    this.material.userData.uniforms.uRim.value.copy(this.rim).lerp(HURT, this.hurt);
    this.shadow.position.set(x, 0.05, 0);
    this.shadow.material.uniforms.uLift.value = Math.min(1, y / 2.3);

    this.root.updateMatrixWorld(true);
    const neck = this.torso.localToWorld(new THREE.Vector3(0, 0.64, 0.12));
    for (const s of this.scarves) s.update(dt, time, neck, beat);
  }

  worldCenter(target) { return target.copy(this.root.position).add(new THREE.Vector3(0, 1 - this.slide * 0.5, 0)); }
}

const clamp = (v, around, reach) => Math.min(around + reach, Math.max(around - reach, v));

function makeScarf(scene, tint, side) {
  const positions = new Float32Array((SEGMENTS + 1) * 6);
  const index = [];
  for (let i = 0; i < SEGMENTS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: tint, side: THREE.DoubleSide, fog: false }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  const pts = Array.from({ length: SEGMENTS + 1 }, () => ({ x: 0, y: 1.5 }));
  return { mesh, update(dt, time, neck, beat) {
    const follow = 1 - Math.exp(-dt * 38);
    pts[0].x = neck.x + side;
    pts[0].y = neck.y;
    for (let i = 0; i <= SEGMENTS; i++) {
      const u = i / SEGMENTS;
      if (i) {
        pts[i].x += (pts[i - 1].x - pts[i].x) * follow;
        pts[i].y += (pts[i - 1].y - pts[i].y) * follow;
        // Trail behind a sidestep without stretching across the road.
        pts[i].x = clamp(pts[i].x, pts[i - 1].x, 0.075);
        pts[i].y = clamp(pts[i].y, pts[i - 1].y, 0.06);
      }
      const flutter = Math.sin(beat * Math.PI * 2 - u * 7 + side * 9) * 0.17 * u;
      const px = pts[i].x + flutter + side * u * 2.2;
      const py = pts[i].y + Math.sin(time * 9 - u * 6 + side * 20) * 0.09 * u - u * u * 0.2;
      const pz = neck.z + u * 1.75;
      const w = 0.11 * (1 - u * 0.55);
      positions.set([px - w, py, pz, px + w, py + 0.05, pz], i * 6);
    }
    g.attributes.position.needsUpdate = true;
  } };
}
