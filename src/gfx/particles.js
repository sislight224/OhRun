import * as THREE from 'three';
import { shared } from './shared.js';

const MAX = 900;

/** Burst particles. Motion is computed on the GPU from birth time and velocity. */
export class Sparks {
  constructor(scene) {
    const g = new THREE.BufferGeometry();
    const attr = (name, size) => {
      const a = new THREE.BufferAttribute(new Float32Array(MAX * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.position = attr('position', 3);
    this.velocity = attr('aVelocity', 3);
    this.tint = attr('aTint', 3);
    this.life = attr('aLife', 3); // birth, lifetime, size
    this.life.array.fill(-100);
    this.next = 0;
    this.scale = { value: 600 };
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uScale: this.scale },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aVelocity, aTint, aLife; uniform float uTime, uScale; varying vec4 vColor;
        void main(){
          float age = uTime - aLife.x; float u = age / max(aLife.y, 0.001);
          vec3 p = position + aVelocity * age * (1.0 - 0.35 * u) + vec3(0.0, -3.5, 0.0) * age * age;
          vColor = vec4(aTint, 1.0 - u);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = (u < 0.0 || u > 1.0) ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
          gl_PointSize = aLife.z * (1.0 - u * 0.6) * uScale / max(0.5, -mv.z);
        }`,
      fragmentShader: `varying vec4 vColor;
        void main(){ vec2 p = abs(gl_PointCoord * 2.0 - 1.0); float s = max(0.0, 1.0 - (sqrt(p.x) + sqrt(p.y))) * 2.2 + smoothstep(0.5, 0.0, length(p)) * 0.7; gl_FragColor = vec4(vColor.rgb * s * vColor.a * 1.6, 1.0); }`,
    }));
    points.frustumCulled = false;
    points.renderOrder = 5;
    scene.add(points);
  }

  burst(at, color, count, { speed = 4, size = 0.28, life = 0.6, back = 4 } = {}) {
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (this.next + 1) % MAX;
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * 1.4 - 0.4;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.position.setXYZ(k, at.x, at.y, at.z);
      this.velocity.setXYZ(k, Math.cos(a) * s, up * s, Math.sin(a) * s * 0.6 + back);
      this.tint.setXYZ(k, color.r, color.g, color.b);
      this.life.setXYZ(k, shared.uTime.value, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8));
    }
    for (const a of [this.position, this.velocity, this.tint, this.life]) a.needsUpdate = true;
  }
}

/** Star dust that streams past and sells the speed. */
export class Dust {
  constructor(scene) {
    const n = 420;
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 5 + Math.random() * 26;
      p.set([Math.cos(a) * r, 2 + Math.sin(a) * r * 0.7, Math.random() * 140], i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.uniforms = { uDistance: { value: 0 }, uScale: { value: 600 }, uColor: { value: new THREE.Color() }, uPulse: shared.uPulse };
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uDistance, uScale, uPulse; varying float vA;
        void main(){ vec3 p = position; p.z = mod(p.z + uDistance * 1.25, 140.0) - 130.0; vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vA = smoothstep(-130.0, -80.0, p.z) * (0.35 + 0.5 * uPulse); gl_PointSize = clamp(0.1 * uScale / max(1.0, -mv.z), 1.0, 9.0); }`,
      fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uColor * smoothstep(0.5, 0.0, d) * vA, 1.0); }',
    }));
    points.frustumCulled = false;
    scene.add(points);
  }
}
