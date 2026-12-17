// Runners share a stride and collision profile. Accessories move with the beat.
import * as THREE from 'three';
import { build, part, worldMaterial } from './shared.js';

export const HEROES = {
  courier: { name: 'Star Courier', colors: [0x4a3fd0, 0x2c2590, 0xffcf70, 0xc8607e, 0xc98a52] },
  fox: { name: 'Ember Fox', colors: [0xc74922, 0x542234, 0xffdc98, 0xff7330, 0xffda84] },
  moth: { name: 'Luna Moth', colors: [0x148b86, 0x153455, 0xb4ffdd, 0x65cce8, 0x91efbe] },
  bolt: { name: 'Volt Bot', colors: [0x263452, 0x101a36, 0x42ffff, 0xff417e, 0xe0faff] },
  hare: { name: 'Petal Hare', colors: [0xffb2cd, 0xac3862, 0xffebc4, 0xfff4ee, 0xf36491] },
  sun: { name: 'Sun Keeper', colors: [0x117976, 0x123249, 0xffbd42, 0xffed93, 0x3affe3] },
};

const SKIN = 0x2a1f4a;
const SEGMENTS = 14;
const HURT = new THREE.Color(0xc0392f);

export class Runner {
  constructor(scene, hero = 'courier') {
    const [CLOAK, CLOAK_DARK, GOLD, left, right] = HEROES[hero].colors;
    this.root = new THREE.Group();
    this.pose = new THREE.Group();
    this.root.add(this.pose);
    scene.add(this.root);
    const material = worldMaterial({ glow: 0.2, rim: 0.42, rimColor: 0xa9b8e0, roughness: 0.52 });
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

    const crown = hero === 'fox' ? [-1, 1].flatMap((s) => [
      part(new THREE.ConeGeometry(0.19, 0.48, 4), CLOAK_DARK, { at: [s * 0.25, 0.39, 0.08], rot: [0, 0, -s * 0.28] }),
      part(new THREE.ConeGeometry(0.13, 0.34, 4), GOLD, { at: [s * 0.25, 0.36, 0.15], rot: [0, 0, -s * 0.28] }),
      part(new THREE.ConeGeometry(0.16, 0.32, 5), GOLD, { at: [s * 0.32, -0.08, 0.08], rot: [0, 0, -s * 1.9] }),
    ]) : hero === 'moth' ? [-1, 1].flatMap((s) => [
      part(new THREE.CylinderGeometry(0.018, 0.032, 0.47, 6), GOLD, { at: [s * 0.2, 0.44, 0], rot: [0, 0, -s * 0.55] }),
      part(new THREE.IcosahedronGeometry(0.075), GOLD, { at: [s * 0.32, 0.64, 0], boost: 3 }),
    ]) : hero !== 'courier' ? [] : [
      part(new THREE.ConeGeometry(0.33, 0.7, 10), CLOAK, { at: [0, 0.42, 0.16], rot: [0.4, 0, 0] }),
      part(new THREE.TorusGeometry(0.33, 0.035, 6, 16), GOLD, { at: [0, 0.16, 0.06], rot: [1.97, 0, 0], boost: 1.2 }),
      part(new THREE.OctahedronGeometry(0.12), 0xfff0b0, { at: [0, 0.8, 0.32], boost: 3.5 }),
    ];
    this.head = mesh([
      ...crown,
      part(new THREE.SphereGeometry(0.3, 14, 10), SKIN, { at: [0, 0, -0.06] }),
      part(new THREE.SphereGeometry(0.37, 14, 10, 0, Math.PI * 2, 0, 2.1), CLOAK, { at: [0, 0.02, 0.05], rot: [0.5, 0, 0] }),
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

    this.scarves = hero === 'courier' ? [makeScarf(scene, left, -0.1), makeScarf(scene, right, 0.1)] : [];
    if (hero === 'fox') {
      this.tail = mesh([
        part(new THREE.SphereGeometry(1, 12, 8), CLOAK, { at: [0, 0.05, 0.42], scale: [0.18, 0.2, 0.52], rot: [-0.34, 0, 0] }),
        part(new THREE.ConeGeometry(0.18, 0.5, 10), GOLD, { at: [0, 0.29, 0.94], rot: [1.04, 0, 0] }),
      ], this.hips, 0, 0, 0.21);
    }
    if (hero === 'moth') {
      this.wings = [-1, 1].map((s) => mesh([
        part(new THREE.SphereGeometry(1, 12, 8), left, { at: [s * 0.36, 0.2, 0], scale: [0.2, 0.48, 0.055], rot: [0, 0, -s * 0.91] }),
        part(new THREE.SphereGeometry(1, 12, 8), right, { at: [s * 0.28, -0.17, 0], scale: [0.18, 0.34, 0.05], rot: [0, 0, s * 0.86] }),
        part(new THREE.TorusGeometry(0.095, 0.024, 6, 16), CLOAK_DARK, { at: [s * 0.48, 0.29, 0.05] }),
        part(new THREE.OctahedronGeometry(0.06), GOLD, { at: [s * 0.48, 0.29, 0.06], boost: 3 }),
      ], this.torso, s * 0.06, 0.35, 0.3));
    }

    const sides = [-1, 1];
    if (hero === 'bolt') {
      mesh([
        part(new THREE.BoxGeometry(0.77, 0.52, 0.64), CLOAK, { at: [0, 0.04, 0.04] }),
        part(new THREE.BoxGeometry(0.65, 0.075, 0.04), GOLD, { at: [0, 0.07, 0.37], boost: 3 }),
        ...sides.flatMap((s) => [
          part(new THREE.CylinderGeometry(0.18, 0.18, 0.14, 12), left, { at: [s * 0.4, 0, 0.04], rot: [0, 0, Math.PI / 2] }),
          part(new THREE.BoxGeometry(0.055, 0.37, 0.06), right, { at: [s * 0.32, 0.39, 0], rot: [0, 0, -s * 0.35] }),
        ]),
      ], this.head);
      this.jets = sides.map((s) => {
        const pod = mesh([
          part(new THREE.CylinderGeometry(0.105, 0.13, 0.42, 8), CLOAK_DARK),
          part(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 8), left, { at: [0, -0.17, 0] }),
        ], this.torso, s * 0.22, 0.35, 0.31);
        return mesh([part(new THREE.ConeGeometry(0.105, 0.36, 8), GOLD, { at: [0, -0.18, 0], rot: [Math.PI, 0, 0], boost: 4 })], pod, 0, -0.21);
      });
    }
    if (hero === 'hare') {
      this.ears = sides.map((s) => mesh([
        part(new THREE.CapsuleGeometry(0.11, 0.43, 4, 10), left, { at: [0, 0.27, 0] }),
        part(new THREE.CapsuleGeometry(0.062, 0.34, 4, 8), right, { at: [0, 0.29, 0.055] }),
      ], this.head, s * 0.135, 0.25, 0.06));
      mesh([
        ...sides.map((s) => part(new THREE.SphereGeometry(1, 10, 6), CLOAK_DARK,
          { at: [s * 0.16, 0.46, 0.29], scale: [0.19, 0.13, 0.08], rot: [0, 0, s * 0.32] })),
        part(new THREE.OctahedronGeometry(0.115), GOLD, { at: [0, 0.46, 0.38], boost: 2 }),
        part(new THREE.IcosahedronGeometry(0.19, 2), left, { at: [0, 0, 0.42] }),
      ], this.torso);
    }
    if (hero === 'sun') {
      mesh([
        part(new THREE.CylinderGeometry(0.36, 0.38, 0.1, 16), GOLD, { at: [0, 0.13, 0.06] }),
        ...sides.map((s) => part(new THREE.CylinderGeometry(0.075, 0.14, 0.68, 5), GOLD,
          { at: [s * 0.33, -0.15, 0.12], rot: [0, 0, s * 0.29] })),
      ], this.head);
      this.halo = mesh([
        part(new THREE.TorusGeometry(0.47, 0.034, 6, 32), left, { boost: 2 }),
        ...Array.from({ length: 12 }, (_, i) => {
          const a = i * Math.PI / 6;
          return part(new THREE.OctahedronGeometry(0.1), i % 2 ? right : GOLD,
            { at: [0.55 * Math.sin(a), 0.55 * Math.cos(a), 0], rot: [0, 0, -a], scale: [0.56, i % 2 ? 1 : 1.8, 0.55], boost: 2 });
        }),
      ], this.head, 0, 0.06, -0.13);
    }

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
    this.size = 1; // grows for the giant power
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
    if (this.tail) this.tail.rotation.y = 0.48 * Math.sin(phase) - this.lean * 0.4;
    this.wings?.forEach((wing, i) => { wing.rotation.y = (i ? -1 : 1) * (0.48 + 0.39 * Math.sin(phase * 2)); });
    const air = Math.min(1, y / 0.5);
    this.ears?.forEach((ear, i) => {
      ear.rotation.x = 0.32 + 0.21 * Math.sin(phase * 2 + i * 0.6) + air * 0.42;
      ear.rotation.z = (i ? -1 : 1) * 0.28 - this.lean * 0.32;
    });
    this.jets?.forEach((jet, i) => { jet.scale.y = 0.8 + air * 0.65 + 0.3 * Math.cos(phase + i * Math.PI); });
    if (this.halo) this.halo.rotation.z = beat * Math.PI / 6;
    const ground = (1 - air) * (1 - this.slide);
    // Breathes gently through the last two beats as a giant, as a warning.
    const left = (sim.until.giant - t) / sim.spb;
    const ending = left > 0 && left < 2 ? 0.12 * Math.sin(left * Math.PI * 2) : 0;
    this.size += ((left > 0 ? 1.9 + ending : 1) - this.size) * ease(9);
    this.root.scale.setScalar(this.size);
    this.shadow.scale.setScalar(this.size);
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

  worldCenter(target) { return target.copy(this.root.position).add(new THREE.Vector3(0, (1 - this.slide * 0.5) * this.size, 0)); }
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
