// What an accurate hit looks like: a ripple of light at the runner's feet, a soft star behind
// them, music notes floating up, and for a run of perfect hits a wave of light down the road.
// Everything fades in as well as out and covers little of the screen, so nothing flashes.
import * as THREE from 'three';
import { build, instanced, part, shared, worldMaterial } from './shared.js';

const LIGHTS = 8; // ripples and stars alive at once
const NOTES = 16;
const WAVE_SECONDS = 1.3;
const WAVE_BEATS = 7; // further out it would be too small to see

const dummy = new THREE.Object3D();
const color = new THREE.Color();
const PAPER = new THREE.Color(0xfff4d6);

export class HitShow {
  constructor(scene) {
    const plane = new THREE.PlaneGeometry(2, 2);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(LIGHTS * 3), 3).setUsage(THREE.DynamicDrawUsage); // age 0-1, strength, 1 for a star
    plane.setAttribute('aLook', this.look);
    this.lights = instanced(plane, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3,
      vertexShader: `attribute vec3 aLook; varying vec2 vP; varying vec3 vLook, vColor;
        void main(){ vP = uv * 2.0 - 1.0; vLook = aLook; vColor = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vP; varying vec3 vLook, vColor;
        void main(){
          float u = vLook.x, r = length(vP), a;
          if (vLook.z > 0.5) {
            vec2 q = abs(vP);
            a = smoothstep(1.0, 0.1, sqrt(q.x) + sqrt(q.y)) + 0.35 * smoothstep(0.55, 0.0, r);
          } else {
            float at = 0.2 + 0.74 * (1.0 - (1.0 - u) * (1.0 - u)), wide = mix(0.085, 0.03, u);
            a = smoothstep(wide, 0.0, abs(r - at)) + 0.45 * smoothstep(wide, 0.0, abs(r - at * 0.66));
            a += 0.1 * smoothstep(at, 0.0, r);
          }
          a *= vLook.y * smoothstep(0.0, 0.14, u) * (1.0 - u);
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor, min(a, 0.85));
        }`,
    }), LIGHTS);
    this.lights.setColorAt(0, PAPER);
    this.lights.renderOrder = 3;
    this.lights.count = LIGHTS;
    this.slots = Array.from({ length: LIGHTS }, () => ({ born: -100, life: 1, strength: 0, size: 1, star: 0 }));
    this.nextLight = 0;

    this.notes = instanced(noteGeometry(), worldMaterial({ glow: 0.35, rim: 0.1 }), NOTES);
    this.notes.setColorAt(0, PAPER);
    this.flights = Array.from({ length: NOTES }, () => ({ born: -100, life: 1, x: 0, y: 0, z: 0, dx: 0, dy: 0, spin: 0 }));
    this.nextNote = 0;
    this.waveAt = -100;
    scene.add(this.lights, this.notes);
  }

  light(hex, { life, strength, size, star = 0 }) {
    const i = this.nextLight;
    this.nextLight = (i + 1) % LIGHTS;
    Object.assign(this.slots[i], { born: shared.uTime.value, life, strength, size, star });
    this.lights.setColorAt(i, color.set(hex).lerp(PAPER, star ? 0.75 : 0.35));
    this.lights.instanceColor.needsUpdate = true;
  }

  /** `streak` counts perfect hits in a row; `big` marks a milestone. */
  hit(grade, hex, runner, { streak, big }, calm) {
    if (grade === 'good') return;
    const perfect = grade === 'perfect';
    this.light(hex, { life: perfect ? 0.55 : 0.4, strength: perfect ? 0.8 : 0.6, size: perfect ? (big ? 4.4 : 3.1) : 1.9 });
    if (!perfect) return;
    this.light(hex, { life: 0.5, strength: 0.8, size: big ? 4 : 3.2, star: 1 });
    if (calm) return;
    if (big) this.waveAt = shared.uTime.value;
    const count = big ? 6 : 1 + Math.min(2, Math.floor(streak / 4));
    for (let n = 0; n < count; n++) {
      const i = this.nextNote;
      this.nextNote = (i + 1) % NOTES;
      const side = (i % 2 ? 1 : -1) * (0.8 + Math.random() * 0.9);
      Object.assign(this.flights[i], {
        born: shared.uTime.value + n * 0.05, life: 0.8 + Math.random() * 0.35, x: runner.x + side * 0.7, y: runner.y + 1.1 + Math.random() * 0.5, z: -0.4,
        dx: side * 1.3, dy: 2.1 + Math.random() * 1.1, spin: side * 0.5,
      });
      this.notes.setColorAt(i, color.set(hex).lerp(PAPER, 0.45));
    }
    this.notes.instanceColor.needsUpdate = true;
  }

  update(runner, size, calm) {
    const now = shared.uTime.value;
    this.slots.forEach((s, i) => {
      const u = Math.min(1, Math.max(0, (now - s.born) / s.life));
      const live = u < 1;
      this.look.setXYZ(i, calm ? 0.35 + u * 0.65 : u, live ? s.strength : 0, s.star);
      // Ripples stay on the road; stars stay behind the runner, even in a jump.
      dummy.position.set(runner.x, s.star ? runner.y + 1.35 * size : 0.06, s.star ? -0.9 : 0);
      dummy.rotation.set(s.star ? 0 : -Math.PI / 2, 0, s.star && !calm ? u * 0.5 : 0);
      dummy.scale.setScalar(live ? s.size * Math.min(size, 1.3) * (s.star && !calm ? 0.7 + 0.3 * u : 1) : 0);
      dummy.updateMatrix();
      this.lights.setMatrixAt(i, dummy.matrix);
    });
    this.look.needsUpdate = true;
    this.lights.instanceMatrix.needsUpdate = true;

    this.notes.count = NOTES;
    this.flights.forEach((f, i) => {
      const age = now - f.born;
      const u = age / f.life;
      dummy.position.set(f.x + f.dx * age, f.y + f.dy * age, f.z + age * 1.5);
      dummy.rotation.set(0, f.spin * 0.6, Math.sin(age * 7 + i) * 0.22);
      dummy.scale.setScalar(u > 0 && u < 1 ? Math.min(1, u * 6) * Math.min(1, (1 - u) * 2.5) : 0);
      dummy.updateMatrix();
      this.notes.setMatrixAt(i, dummy.matrix);
    });
    this.notes.instanceMatrix.needsUpdate = true;

    const w = (now - this.waveAt) / WAVE_SECONDS;
    shared.uWave.value.set(w > 0 ? w ** 1.4 * WAVE_BEATS : 0, w > 0 && w < 1 ? 0.5 * Math.min(1, w * 5) * Math.min(1, (1 - w) * 2) : 0);
  }
}

// An eighth note.
function noteGeometry() {
  return build([
    part(new THREE.SphereGeometry(0.15, 10, 8), 0xffffff, { scale: [1.25, 0.9, 0.7], rot: [0, 0, 0.4] }),
    part(new THREE.BoxGeometry(0.05, 0.62, 0.05), 0xffffff, { at: [0.155, 0.33, 0] }),
    part(new THREE.BoxGeometry(0.05, 0.32, 0.05), 0xffffff, { at: [0.245, 0.53, 0], rot: [0, 0, 0.75] }),
  ]);
}
