// Weather: fog banks that come and go with the song, mist breathed out by creatures
// and islands, and the odd shooting star. Everything is drawn as soft, matt puffs that
// thin out near the runner, so nothing glares and obstacles stay readable.
import * as THREE from 'three';
import { BEND, ON_PATH, shared } from './shared.js';

const LENGTH = 170; // stretch of road the fog banks repeat over
const BANKS = 30;
const WISPS = 7; // thin ones lying across the road
const PUFFS = 150;
// How misty each kind of section is, from calm (0) to the loudest (3).
const MIST = [0.9, 0.85, 0.4, 0.2];

const at = new THREE.Vector3();
const tint = new THREE.Color();
const spread = (n) => (Math.random() - 0.5) * 2 * n;

// A lumpy cloud, soft to nothing at the edges.
function cloudTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d');
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4;
    const d = 26 * Math.sqrt(i / 22);
    const r = 34 - i * 0.6;
    const x = size / 2 + Math.cos(a) * d;
    const y = size / 2 + Math.sin(a) * d;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.2)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

const FRAGMENT = `uniform sampler2D uCloud; varying vec2 vUv; varying vec4 vColor;
  void main(){ gl_FragColor = vec4(vColor.rgb, vColor.a * texture2D(uCloud, vUv).a); }`;

// Turns a unit quad to face the camera, spun by `angle` and stretched sideways.
const BILLBOARD = `
  vec2 face(vec2 p, float angle, float size, float stretch){
    float s = sin(angle), c = cos(angle);
    return mat2(c, s, -s, c) * p * size * vec2(stretch, 1.0);
  }`;

function quads(count, attributes) {
  const plane = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.attributes.position);
  g.setAttribute('uv', plane.attributes.uv);
  g.instanceCount = count;
  for (const [name, size] of Object.entries(attributes)) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count * size), size));
  }
  return g;
}

export class Atmosphere {
  constructor(scene) {
    this.scene = scene;
    this.mist = 0;
    this.next = 0;
    const cloud = { value: cloudTexture() };
    const soft = (uniforms, vertexShader) => new THREE.ShaderMaterial({
      uniforms: { uCloud: cloud, uTime: shared.uTime, uBend: shared.uBend, uPath: shared.uPath, uRoll: shared.uRoll, ...uniforms },
      vertexShader: `uniform vec2 uBend; uniform float uTime; varying vec2 vUv; varying vec4 vColor; ${BILLBOARD}\n${vertexShader}`,
      fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    });
    const add = (geometry, material, order) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      scene.add(mesh);
      return mesh;
    };

    // Fog banks: fixed places along the road, scrolling past with the islands.
    const banks = quads(BANKS + WISPS, { aPlace: 4, aLook: 3 });
    for (let i = 0; i < BANKS + WISPS; i++) {
      const wisp = i >= BANKS;
      const side = i % 2 ? 1 : -1;
      const out = Math.random();
      const z = ((i % (wisp ? WISPS : BANKS)) / (wisp ? WISPS : BANKS)) * LENGTH;
      banks.attributes.aPlace.setXYZW(i, wisp ? spread(3) : side * (9 + out * 30), wisp ? 0.7 : -7 + Math.random() * 8 + out * 3, z, wisp ? 4 : 13 + out * 12);
      banks.attributes.aLook.setXYZ(i, wisp ? spread(0.1) : spread(0.5), wisp ? 3 : 1.7, wisp ? 0.3 : 0.5); // spin, stretch, strength
    }
    this.bankUniforms = { uDistance: { value: 0 }, uMist: { value: 0 }, uShift: { value: new THREE.Vector2() }, uColor: { value: new THREE.Color() } };
    add(banks, soft(this.bankUniforms, `
      ${ON_PATH}
      attribute vec4 aPlace; attribute vec3 aLook; uniform float uDistance, uMist; uniform vec2 uShift; uniform vec3 uColor;
      void main(){
        vUv = uv;
        vec3 p = aPlace.xyz;
        p.z = mod(p.z + uDistance * 0.85, ${LENGTH.toFixed(1)}) - ${(LENGTH - 12).toFixed(1)};
        p.x += sin(uTime * 0.17 + aPlace.z) * 2.0;
        p.xy -= uShift;
        vec4 mvPosition = viewMatrix * vec4(onPath(p), 1.0);
        float depth = -mvPosition.z;
        vColor = vec4(uColor, uMist * aLook.z * smoothstep(8.0, 30.0, depth) * smoothstep(158.0, 110.0, depth));
        mvPosition.xy += face(position.xy, aLook.x, aPlace.w, aLook.y);
        ${BEND}
        gl_Position = vColor.a < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mvPosition;
      }`), 4);

    // Breath: puffs that leave a mouth, grow and fade. The motion runs on the graphics card.
    this.puffs = quads(PUFFS, { aFrom: 3, aVelocity: 3, aLife: 4, aTint: 4 });
    this.puffs.attributes.aLife.array.fill(-100);
    for (const name of ['aFrom', 'aVelocity', 'aLife', 'aTint']) this.puffs.attributes[name].setUsage(THREE.DynamicDrawUsage);
    add(this.puffs, soft({}, `
      attribute vec3 aFrom, aVelocity; attribute vec4 aLife, aTint; // life: birth, seconds, first and last size
      void main(){
        vUv = uv;
        float age = uTime - aLife.x;
        float u = age / max(aLife.y, 0.001);
        vec4 mvPosition = viewMatrix * vec4(aFrom + aVelocity * age, 1.0);
        float depth = -mvPosition.z;
        float a = u < 0.0 || u > 1.0 ? 0.0 : aTint.a * smoothstep(0.0, 0.12, u) * (1.0 - u);
        a *= smoothstep(5.0, 18.0, depth) * mix(0.6, 1.0, smoothstep(25.0, 60.0, depth));
        vColor = vec4(aTint.rgb, a);
        mvPosition.xy += face(position.xy, aLife.x * 7.0 + age * 0.25, mix(aLife.z, aLife.w, sqrt(clamp(u, 0.0, 1.0))), 1.25);
        ${BEND}
        gl_Position = a < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mvPosition;
      }`), 4);

    this.star = add(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: { uAlpha: { value: 0 } }, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform float uAlpha; void main(){ float w = 1.0 - abs(vUv.y * 2.0 - 1.0); gl_FragColor = vec4(1.0, 0.95, 0.84, uAlpha * pow(vUv.x, 2.5) * smoothstep(0.0, 1.0, w * (0.3 + vUv.x))); }',
    }), 0);
    this.star.scale.set(30, 0.9, 1);
    this.starWait = 4;
    this.starAge = 9;
  }

  setWorld(world) {
    this.color = new THREE.Color(world.theme.mist);
    this.bankUniforms.uColor.value.copy(this.color);
    this.owed = new Map(); // fractions of a puff still to come from each mouth
  }

  puff(from, velocity, { size, grow, life, strength, color = this.color }) {
    const k = this.next;
    this.next = (this.next + 1) % PUFFS;
    const { aFrom, aVelocity, aLife, aTint } = this.puffs.attributes;
    aFrom.setXYZ(k, from.x, from.y, from.z);
    aVelocity.setXYZ(k, ...velocity);
    aLife.setXYZW(k, shared.uTime.value, life * (0.8 + Math.random() * 0.4), size, grow * (0.8 + Math.random() * 0.4));
    aTint.setXYZW(k, color.r, color.g, color.b, strength);
    for (const a of [aFrom, aVelocity, aLife, aTint]) a.needsUpdate = true;
  }

  // Calls `emit` often enough to average `rate` times a second.
  steadily(key, rate, dt, emit) {
    let owed = (this.owed.get(key) ?? Math.random()) + rate * Math.min(dt, 0.1);
    for (; owed >= 1; owed--) emit();
    this.owed.set(key, owed);
  }

  /** `level` is how loud this part of the song is, 0-3; `shift` is the runner's offset onto a side road. */
  update(dt, { time, distance, beat, level, world, shift, speed, calm, upright }) {
    let target = MIST[level];

    // Creatures breathe out in time with the music.
    world.creature.mouths.forEach((m, i) => {
      const phase = (((beat - (m.offset || 0)) % m.every) + m.every) % m.every;
      // Mist from a big breath hangs over the road for a while.
      if (m.lingers && phase > m.beats && phase < m.beats + m.lingers) target += 0.35;
      if (phase >= m.beats) return;
      this.steadily(i, m.rate, dt, () => {
        m.node.updateWorldMatrix(true, false);
        m.node.localToWorld(at.set(...m.at));
        const [towards, up, along] = m.blow;
        this.puff(at, [-at.x * towards + spread(1.2), up + spread(0.8), along * speed + spread(1.5)], m);
      });
    });

    // Some islands puff gently too.
    const { vent } = world.theme;
    for (const s of world.slots) {
      if (s.mesh !== vent.mesh || !s.at || s.at.z > -22 || s.at.z < -120) continue;
      this.steadily(s, 1.3, dt, () => {
        at.set(s.at.x, s.at.y + vent.y * s.s, s.at.z);
        this.puff(at, [spread(0.5), 1.7 + spread(0.4), speed * 0.8], { size: 1.2 * s.s, grow: 4.5 * s.s, life: 3, strength: 0.4 });
      });
    }

    this.mist += (Math.min(1, target) - this.mist) * Math.min(1, dt * 0.5);
    this.bankUniforms.uMist.value = this.mist;
    this.bankUniforms.uDistance.value = distance;
    this.bankUniforms.uShift.value.set(shift.x, shift.y);
    this.scene.fog.near = 46 - 12 * this.mist;

    this.shootingStar(dt, calm || !upright);
  }

  shootingStar(dt, wait) {
    const { star } = this;
    this.starAge += dt;
    if (this.starAge > 1.5) {
      star.material.uniforms.uAlpha.value = 0;
      if (wait || (this.starWait -= dt) > 0) return;
      this.starWait = 6 + Math.random() * 9;
      this.starAge = 0;
      const dir = Math.random() < 0.5 ? -1 : 1;
      star.position.set(-dir * (20 + Math.random() * 70), 85 + Math.random() * 30, -245);
      star.rotation.z = dir > 0 ? -0.35 : Math.PI + 0.35;
    }
    star.material.uniforms.uAlpha.value = 0.65 * Math.sin((Math.PI * this.starAge) / 1.5);
    star.translateX(dt * 75);
  }
}
