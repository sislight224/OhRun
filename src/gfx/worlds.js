// Scenery for each world: sky, planet, floating islands and the creature.
import * as THREE from 'three';
import { VIEW, build, crystal, instanced, part, seeded, shared, worldMaterial } from './shared.js';

const THEMES = {
  meadow: {
    sky: { top: 0x0e1430, mid: 0x1f3a58, horizon: 0x4a8480, a: 0x47438a, b: 0x2f7a74 },
    fog: 0x2b5062, accent: 0x93c9b8, road: 0x17263f, sun: 0xfff0cc, hemi: [0x9fe8ff, 0x2a2f78],
    planet: { a: 0xc9c2ac, b: 0x749f8e, rim: 0x86b8aa, ring: 0xc4b48c, at: [-74, 46, -230], size: 34 },
    props: meadowProps, creature: whale,
  },
  citadel: {
    sky: { top: 0x1b1836, mid: 0x453660, horizon: 0xa87c80, a: 0x744a70, b: 0x46548a },
    fog: 0x5f4a68, accent: 0xcbb4c8, road: 0x241d3a, sun: 0xffd2b0, hemi: [0xffc4dc, 0x40307c],
    planet: { a: 0xcdbfb0, b: 0xb88e84, rim: 0xc4ac9c, ring: 0x98a2c0, at: [70, 52, -230], size: 26 },
    props: citadelProps, creature: fleet,
  },
  dragon: {
    sky: { top: 0x0f0c18, mid: 0x2e1f30, horizon: 0x8a5544, a: 0x5c3630, b: 0x3f2c4a },
    fog: 0x432d34, accent: 0xcdb283, road: 0x1f1822, sun: 0xffb27a, hemi: [0xd0a08a, 0x362638],
    planet: { a: 0x3a2228, b: 0xa8623f, rim: 0xa8704e, ring: 0xa87c5c, at: [-66, 50, -230], size: 38 },
    props: dragonProps, creature: dragon,
  },
};

const SPAN = 210;

export class World {
  constructor(id, renderer) {
    const theme = THEMES[id];
    this.theme = theme;
    this.accent = new THREE.Color(theme.accent);
    this.group = new THREE.Group();
    this.bakeSky(renderer);

    this.group.add(new THREE.HemisphereLight(...theme.hemi, 1.25));
    const sun = new THREE.DirectionalLight(theme.sun, 1.7);
    sun.position.set(theme.planet.at[0] < 0 ? -6 : 6, 9, 5);
    this.group.add(sun);

    this.planet = makePlanet(theme.planet);
    this.group.add(this.planet);

    // Islands, recycled as they pass the camera.
    const rnd = seeded(id.length * 977 + 5);
    const material = worldMaterial({ glow: 0.14, rim: 0.08, rimColor: theme.accent, roughness: 0.85 });
    const shapes = theme.props();
    this.props = shapes.map((shape) => {
      const mesh = instanced(shape, material, 8);
      mesh.count = 8;
      this.group.add(mesh);
      return mesh;
    });
    this.slots = [];
    const total = shapes.length * 8;
    for (let i = 0; i < total; i++) {
      const side = i % 2 ? 1 : -1;
      const near = rnd();
      this.slots.push({
        mesh: i % shapes.length,
        index: Math.floor(i / shapes.length),
        x: side * (11 + near * 38),
        y: -9 + rnd() * 9 + near * 7,
        z: (i / total) * SPAN,
        s: 0.8 + near * 1.5 + rnd() * 0.4,
        spin: rnd() * 6.28,
        phase: rnd() * 6.28,
      });
    }

    this.creature = theme.creature();
    this.group.add(this.creature.group);
  }

  bakeSky(renderer) {
    const { sky } = this.theme;
    const target = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
    const uniforms = Object.fromEntries(Object.entries(sky).map(([k, v]) => [`u_${k}`, { value: new THREE.Color(v) }]));
    const box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: SKY_FRAGMENT,
    }));
    const scene = new THREE.Scene();
    scene.add(box);
    const toneMapping = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    new THREE.CubeCamera(0.1, 50, target).update(renderer, scene);
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.environment = pmrem.fromCubemap(target.texture).texture;
    renderer.toneMapping = toneMapping;
    pmrem.dispose();
    box.geometry.dispose();
    box.material.dispose();
    this.background = target.texture;
  }

  apply(scene) {
    scene.background = this.background;
    scene.environment = this.environment;
    scene.environmentIntensity = 0.55;
    scene.fog = new THREE.Fog(this.theme.fog, 45, VIEW + 5);
    scene.add(this.group);
  }

  remove(scene) { scene.remove(this.group); }

  /** `view.x/y` is the runner's shift onto a side road; `view.clear(z)` is extra room needed there. */
  update(time, distance, beat, pulse, view) {
    for (const s of this.slots) {
      const z = ((s.z + distance * 0.8) % SPAN) - SPAN + 25;
      const x = s.x + Math.sign(s.x) * view.clear(z);
      dummy.position.set(x - view.x, s.y - view.y + Math.sin(time * 0.5 + s.phase) * 0.4, z);
      dummy.rotation.set(0, s.spin + time * 0.03, 0);
      dummy.scale.setScalar(s.s);
      dummy.updateMatrix();
      this.props[s.mesh].setMatrixAt(s.index, dummy.matrix);
    }
    for (const p of this.props) p.instanceMatrix.needsUpdate = true;
    this.planet.rotation.y = time * 0.01;
    this.creature.update(time, beat, pulse);
  }
}

const dummy = new THREE.Object3D();

// --- sky -------------------------------------------------------------------

const SKY_FRAGMENT = /* glsl */`
varying vec3 vDir;
uniform vec3 u_top, u_mid, u_horizon, u_a, u_b;
float hash(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++){ s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
float stars(vec3 d, float n, float cut){
  vec3 p = d * n; vec3 c = floor(p); float h = hash(c);
  if (h < cut) return 0.0;
  vec3 o = vec3(hash(c + 3.1), hash(c + 5.7), hash(c + 9.2)) * 0.5 + 0.25;
  return smoothstep(0.16, 0.0, length(p - c - o)) * (0.3 + 0.7 * hash(c + 1.3));
}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(u_mid, u_top, smoothstep(0.02, 0.7, h));
  col = mix(col, u_horizon, exp(-abs(h + 0.05) * 7.0) * 0.8);
  col = mix(col, mix(u_mid, u_top, 0.5), smoothstep(-0.1, -0.7, h));
  vec3 warp = vec3(fbm(d * 2.1 + 3.0), fbm(d * 2.1 + 11.0), fbm(d * 2.1 + 23.0));
  float n = fbm(d * 2.6 + warp * 1.9);
  float m = fbm(d * 4.2 - warp * 1.4 + 31.0);
  float ribbon = exp(-pow((h - 0.34 - 0.22 * sin(atan(d.x, -d.z) * 1.4 + 0.6)) * 3.0, 2.0));
  col += u_a * smoothstep(0.42, 0.85, n) * (0.35 + ribbon) * 1.1;
  col += u_b * smoothstep(0.48, 0.85, m) * (0.2 + ribbon) * 0.9;
  col *= 1.0 - 0.45 * smoothstep(0.5, 0.75, fbm(d * 5.0 + 50.0)) * ribbon;
  float dim = 1.0 - 0.75 * exp(-abs(h + 0.05) * 6.0);
  col += vec3(1.0, 0.96, 0.9) * (stars(d, 90.0, 0.94) * 0.6 + stars(d, 170.0, 0.96) * 0.35) * dim;
  col += (hash(d * 900.0) - 0.5) / 160.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

function makePlanet(p) {
  const group = new THREE.Group();
  const light = new THREE.Vector3(p.at[0] < 0 ? -0.5 : 0.5, 0.55, 0.65).normalize();
  const uniforms = {
    uA: { value: new THREE.Color(p.a) }, uB: { value: new THREE.Color(p.b) }, uRim: { value: new THREE.Color(p.rim) },
    uLight: { value: light }, uPulse: shared.uPulse,
  };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(p.size, 48, 32), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec3 vN, vO, vV; void main(){ vO = normalize(position); vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`
      varying vec3 vN, vO, vV; uniform vec3 uA, uB, uRim, uLight; uniform float uPulse;
      void main(){
        float swirl = sin(vO.y * 13.0 + sin(vO.x * 5.0 + vO.y * 7.0) * 0.8 + sin(vO.z * 9.0) * 0.35);
        vec3 base = mix(uA, uB, smoothstep(-0.7, 0.9, swirl));
        float lit = smoothstep(-0.25, 0.9, dot(normalize(vN), uLight));
        float rim = pow(1.0 - max(dot(normalize(vN), vV), 0.0), 3.0);
        gl_FragColor = vec4(base * (0.1 + 0.85 * lit) + uRim * rim * 0.3, 1.0);
      }`,
  }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(p.size * 1.35, p.size * 2.1, 96, 1), new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(p.ring) }, uIn: { value: p.size * 1.35 }, uOut: { value: p.size * 2.1 } },
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vP; uniform vec3 uColor; uniform float uIn, uOut; void main(){ float u = (length(vP) - uIn) / (uOut - uIn); float a = (0.45 + 0.35 * sin(u * 34.0) * sin(u * 11.0)) * smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.8, u); gl_FragColor = vec4(uColor * 0.8, a * 0.75); }',
  }));
  ring.rotation.set(-1.25, 0.32, 0);
  group.add(ball, ring);
  group.position.set(...p.at);
  return group;
}

// --- islands ---------------------------------------------------------------

function island(radius, top, rock, seed) {
  const g = new THREE.IcosahedronGeometry(1, 5);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const wobble = 1 + 0.16 * Math.sin(v.x * 3.1 + seed) + 0.13 * Math.sin(v.z * 4.3 + seed * 2.1);
    if (v.y > 0) {
      v.y = v.y * 0.16 + 0.03 * Math.sin(v.x * 5 + seed) * v.y;
    } else {
      const depth = -v.y;
      v.y = -(depth ** 1.25) * (1.25 + 0.35 * Math.sin(v.x * 7 + seed) * Math.cos(v.z * 6));
      const taper = 1 - 0.4 * depth;
      v.x *= taper;
      v.z *= taper;
    }
    pos.setXYZ(i, v.x * wobble * radius, v.y * radius, v.z * wobble * radius);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const cTop = new THREE.Color(top);
  const cRock = new THREE.Color(rock);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 / radius;
    if (y > -0.04) c.copy(cTop);
    else c.copy(cRock).multiplyScalar(1.1 + y * 0.45);
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function mushroom(x, z, h, cap, glow) {
  const r = h * 0.52;
  const dome = () => new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
  const parts = [
    part(new THREE.CylinderGeometry(h * 0.07, h * 0.12, h, 8), 0xe9e2ff, { at: [x, h / 2 + 0.2, z] }),
    part(dome(), cap, { at: [x, h, z], scale: [r, r * 0.72, r] }),
    part(new THREE.CylinderGeometry(r * 0.98, r * 0.2, h * 0.1, 14), glow, { at: [x, h - 0.02, z], boost: 2.4 }),
  ];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + x;
    parts.push(part(new THREE.SphereGeometry(r * 0.13, 6, 5), glow, {
      at: [x + Math.cos(a) * r * 0.62, h + r * 0.53, z + Math.sin(a) * r * 0.62], boost: 3,
    }));
  }
  return parts;
}

function meadowProps() {
  return [
    build([island(4.2, 0x43c78a, 0x5a4b8f, 1), ...mushroom(-1, 0.4, 4.6, 0x8b5cf0, 0x8dffd6), ...mushroom(1.5, -0.8, 2.8, 0xff7fa8, 0xffe9a0), ...mushroom(0.9, 1.5, 1.5, 0x5fa8ff, 0x8dffd6)]),
    build([island(3.2, 0x58d69a, 0x4c4684, 4), ...mushroom(0.2, 0, 5.8, 0xff6f91, 0xffe9a0), ...mushroom(-1.5, 0.8, 2, 0x8b5cf0, 0x8dffd6)]),
    build([
      island(3.6, 0x3fb9a0, 0x53478c, 8),
      ...[[-1.2, 0.2, 2.4], [0.8, -0.6, 3.2], [1.5, 1, 1.7], [-0.2, 1.4, 1.5]].flatMap(([x, z, h]) => [
        part(new THREE.CylinderGeometry(0.08, 0.14, h, 6), 0x6b4a6e, { at: [x, h / 2, z] }),
        part(new THREE.IcosahedronGeometry(h * 0.36, 1), 0x7ff0c0, { at: [x, h, z], boost: 1.5 }),
      ]),
    ]),
    build([island(1.7, 0x74e2a6, 0x5a4b8f, 11), ...mushroom(0, 0, 2.2, 0x5fa8ff, 0xffe9a0)]),
  ];
}

function tower(x, z, r, h, wall, roof, light) {
  const parts = [
    part(new THREE.CylinderGeometry(r, r * 1.12, h, 10), wall, { at: [x, h / 2, z] }),
    part(new THREE.CylinderGeometry(r * 1.28, r, r * 0.6, 10), wall, { at: [x, h, z], boost: 1.1 }),
    part(new THREE.ConeGeometry(r * 1.4, r * 3.6, 10), roof, { at: [x, h + r * 2.1, z] }),
    part(new THREE.OctahedronGeometry(r * 0.28), light, { at: [x, h + r * 4.1, z], boost: 4 }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i * 0.785 * 2;
    parts.push(part(new THREE.BoxGeometry(r * 0.28, r * 0.62, r * 0.28), light, {
      at: [x + Math.cos(a) * r, h * (0.35 + 0.4 * (i >> 2)), z + Math.sin(a) * r], rot: [0, -a, 0], boost: 3,
    }));
  }
  return parts;
}

function crystals(list, color, boost = 1.3) {
  return list.map(([x, z, r, h, tilt = 0]) => part(crystal(r, h), color, { at: [x, -0.1, z], rot: [tilt * 0.5, x, tilt], boost }));
}

function citadelProps() {
  const wall = 0xf3dfee;
  const light = 0xffd38a;
  return [
    build([
      island(5, 0xb7a6ec, 0x5d4590, 3),
      ...tower(0, 0, 0.95, 6.2, wall, 0x5a5fe0, light), ...tower(-2.2, 0.8, 0.65, 3.8, wall, 0x7d56d8, light),
      ...tower(2.1, 0.5, 0.7, 4.4, wall, 0x5a5fe0, light), ...tower(0.8, 2.1, 0.5, 2.6, wall, 0xe06a9a, light),
      part(new THREE.BoxGeometry(4.2, 1.7, 0.5), wall, { at: [0, 0.85, 0.7] }),
      part(new THREE.BoxGeometry(0.8, 1.1, 0.6), light, { at: [-0.7, 0.6, 0.72], boost: 2 }),
    ]),
    build([island(3.4, 0xa99af0, 0x64499a, 6), ...tower(0, 0, 0.9, 5, wall, 0xe06a9a, light), ...crystals([[1.8, 0.6, 0.35, 2.2, -0.3], [-1.7, 0.4, 0.3, 1.8, 0.35]], 0x9fd0ff)]),
    build([island(3, 0x9f8fe6, 0x5d4590, 9), ...crystals([[0, 0, 0.8, 6], [1.2, 0.4, 0.5, 3.8, -0.3], [-1.1, 0.5, 0.55, 4.2, 0.28], [0.3, 1.2, 0.35, 2.4, -0.1]], 0xa9c8ff, 1.5)]),
    build([island(1.6, 0xb7a6ec, 0x64499a, 13), ...crystals([[0, 0, 0.35, 2.6], [0.6, 0.3, 0.22, 1.5, -0.4]], 0xffb3e0, 1.5)]),
  ];
}

function spire(x, z, r, h, rock, tilt = 0) {
  return [
    part(new THREE.ConeGeometry(r, h, 6, 3), rock, { at: [x, h / 2 - 0.2, z], rot: [tilt * 0.4, x * 2, tilt] }),
    part(new THREE.TorusGeometry(r * 0.72, r * 0.07, 4, 6), 0xff6a1e, { at: [x - tilt * h * 0.25, h * 0.24, z], rot: [Math.PI / 2 + tilt * 0.4, tilt, 0], boost: 5 }),
  ];
}

function dragonProps() {
  const rock = 0x4a2a38;
  const lava = 0xff6a1e;
  return [
    build([island(4.6, 0x5c3240, 0x3a2030, 2), ...spire(0, 0, 1.6, 7.5, rock), ...spire(2.2, 0.6, 0.9, 4.2, rock, -0.25), ...spire(-2, 0.8, 1, 4.8, rock, 0.25)]),
    build([
      island(3.8, 0x57303c, 0x38202e, 5),
      part(new THREE.CylinderGeometry(1, 2.6, 2.6, 9), rock, { at: [0, 1.2, 0] }),
      part(new THREE.CylinderGeometry(0.85, 0.85, 0.3, 9), lava, { at: [0, 2.45, 0], boost: 6 }),
      ...[0, 2.1, 4.2].map((a) => part(new THREE.BoxGeometry(0.24, 2.7, 0.2), lava, { at: [Math.cos(a) * 1.78, 1.2, Math.sin(a) * 1.78], rot: [0, Math.PI / 2 - a, 0], boost: 4 })),
    ]),
    build([island(2.8, 0x57303c, 0x3a2030, 7), ...crystals([[0, 0, 0.6, 5.2, 0.12], [1, 0.5, 0.4, 3.2, -0.35], [-1, 0.2, 0.45, 3.6, 0.4]], 0xff7a30, 1.7)]),
    build([island(1.8, 0x5c3240, 0x38202e, 10), ...spire(0, 0, 0.7, 3, rock, 0.1)]),
  ];
}

// --- creatures -------------------------------------------------------------
// All of them face -z, the running direction.

// Solid of revolution along z from [z, radius] pairs, squashed vertically.
function body(profile, squash, colorAt, segments = 18) {
  const positions = [];
  const colors = [];
  const c = new THREE.Color();
  const point = (i, j) => {
    const [z, r] = profile[i];
    const a = (j / segments) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r * squash, z];
  };
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const q = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        positions.push(...q[k]);
        c.set(colorAt(Math.sin(((j + 0.5) / segments) * Math.PI * 2), i / profile.length));
        colors.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

function whale() {
  const n = 26;
  const profile = Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n;
    return [-9 + u * 22, 3.3 * Math.sin(Math.PI * Math.min(1, u * 0.93 + 0.05) ** 0.62) ** 0.8 + 0.12];
  });
  const rnd = seeded(8);
  const spots = Array.from({ length: 46 }, () => {
    const i = 3 + Math.floor(rnd() * 17);
    const a = 0.15 + rnd() * 2.84;
    const [z, r] = profile[i];
    return part(new THREE.OctahedronGeometry(0.08 + rnd() * 0.13), rnd() < 0.5 ? 0x9dffe0 : 0xffe9a0, { at: [Math.cos(a) * r, Math.sin(a) * r * 0.86, z], boost: 5 });
  });
  const fin = (side) => part(new THREE.ConeGeometry(1.2, 6, 4), 0x3d62c8, { at: [side * 4.8, -1.6, -2.6], rot: [0.5, 0, side * -1.95], scale: [1, 1, 0.2] });
  const fluke = (side) => part(new THREE.ConeGeometry(1.2, 4.4, 4), 0x3d62c8, { at: [side * 1.8, 0, 14], rot: [1.1, 0, side * -1.25], scale: [1, 1, 0.22] });
  const geometry = build([
    body(profile, 0.86, (s) => (s < -0.45 ? 0xbfe6f2 : s < 0.1 ? 0x4d7fd8 : 0x35549f)),
    fin(1), fin(-1), fluke(1), fluke(-1), ...spots,
    part(new THREE.SphereGeometry(0.22, 8, 6), 0xffffff, { at: [2.5, 0.1, -6.2], boost: 2 }),
    part(new THREE.SphereGeometry(0.22, 8, 6), 0xffffff, { at: [-2.5, 0.1, -6.2], boost: 2 }),
  ]);
  const mesh = new THREE.Mesh(geometry, worldMaterial({ glow: 0.25, rim: 0.2, rimColor: 0x9fc8c0, wave: [1.5, 0.16, -4, 14], fog: false }));
  mesh.frustumCulled = false;
  return { group: mesh, update(t) {
    mesh.position.set(23 + Math.sin(t * 0.11) * 7, 12 + Math.sin(t * 0.23) * 3, -58 + Math.sin(t * 0.07) * 16);
    mesh.rotation.set(Math.sin(t * 0.23 + 1.4) * 0.12, 0.35 + Math.sin(t * 0.11 + 2) * 0.2, Math.sin(t * 0.3) * 0.1);
  } };
}

function dragon() {
  const n = 70;
  const profile = Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n;
    return [-16 + u * 62, (0.75 + 1.15 * Math.sin(Math.PI * Math.min(1, u * 1.5) ** 0.8) * (u < 0.66 ? 1 : 0)) * (1 - u) ** 0.55 + 0.06];
  });
  const scale = 0x4b2c96;
  const gold = 0xffb347;
  const spikes = [];
  for (let i = 3; i < 66; i += 2) {
    const [z, r] = profile[i];
    spikes.push(part(new THREE.ConeGeometry(0.2 + r * 0.16, 0.7 + r * 0.75, 4), gold, { at: [0, r * 1.05, z], rot: [0.5, 0, 0], boost: 1.6 }));
  }
  const head = [
    part(new THREE.BoxGeometry(2, 1.5, 2.6), scale, { at: [0, 0.3, -17] }),
    part(new THREE.BoxGeometry(1.4, 0.7, 2.4), scale, { at: [0, 0.35, -19.2], boost: 1.15 }),
    part(new THREE.BoxGeometry(1.2, 0.35, 2.6), 0x2c1a66, { at: [0, -0.55, -18.7], rot: [0.22, 0, 0] }),
    part(new THREE.SphereGeometry(0.5, 8, 6), 0xff7a1e, { at: [0, -0.1, -18.6], boost: 7 }),
    ...[1, -1].flatMap((s) => [
      part(new THREE.ConeGeometry(0.3, 3.2, 5), gold, { at: [s * 0.75, 1.7, -15.2], rot: [1.05, 0, s * -0.25], boost: 1.3 }),
      part(new THREE.ConeGeometry(0.2, 1.7, 5), gold, { at: [s * 1.1, 0.6, -15.4], rot: [1.3, 0, s * -0.7], boost: 1.3 }),
      part(new THREE.OctahedronGeometry(0.24), 0xfff0a0, { at: [s * 0.95, 0.65, -17.9], boost: 8 }),
    ]),
  ];
  const material = worldMaterial({ glow: 0.2, rim: 0.25, rimColor: 0xb0704a, wave: [2.6, 0.15, -14, 22], fog: false, roughness: 0.5, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(build([body(profile, 1, (s) => (s < -0.5 ? 0xffa04a : s < 0.2 ? scale : 0x2c1a66)), ...spikes, ...head]), material);
  mesh.frustumCulled = false;

  const wingShape = (side) => {
    const ribs = [[0, 0], [5, 3.6], [11, 1.5], [9, -2.5], [6.4, -1.2], [5, -4.2], [3, -2], [1.2, -4]];
    const g = new THREE.ShapeGeometry(new THREE.Shape(ribs.map(([x, y]) => new THREE.Vector2(x * side, y))));
    return build([part(g, 0x8a3fd0, { rot: [-Math.PI / 2, 0, 0], boost: 1.1 })]);
  };
  const wingMaterial = worldMaterial({ glow: 0.35, rim: 0.2, rimColor: 0xffa040, side: THREE.DoubleSide, fog: false });
  const wings = [1, -1].map((side) => {
    const w = new THREE.Mesh(wingShape(side), wingMaterial);
    w.position.set(side * 0.9, 1, -7);
    w.frustumCulled = false;
    mesh.add(w);
    return w;
  });
  return { group: mesh, update(t, beat) {
    mesh.position.set(Math.sin(t * 0.19) * 25, 14 + Math.sin(t * 0.31) * 4, -66 + Math.sin(t * 0.13) * 14);
    mesh.rotation.set(Math.cos(t * 0.31) * 0.12, -Math.cos(t * 0.19) * 0.45, -Math.cos(t * 0.19) * 0.3);
    const flap = Math.sin(beat * Math.PI) * 0.55 + 0.15; // one wingbeat every two beats
    wings[0].rotation.z = flap;
    wings[1].rotation.z = -flap;
  } };
}

function fleet() {
  const hullProfile = Array.from({ length: 15 }, (_, i) => [-5 + i * 0.72, 1.55 * Math.sin(Math.PI * (0.08 + (i / 14) * 0.8)) ** 0.6]);
  const hull = body(hullProfile, 0.9, (s) => (s < -0.2 ? 0x9a5a4a : 0xc98a5e));
  const pos = hull.attributes.position;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) pos.setY(i, pos.getY(i) * 0.12); // flat deck
  const sail = (z, w, h) => {
    const g = new THREE.PlaneGeometry(w, h, 8, 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -Math.cos((p.getX(i) / w) * Math.PI) * Math.cos((p.getY(i) / h) * Math.PI) * 1.3);
    return part(g, 0xfff3e6, { at: [0, 1.4 + h / 2, z], boost: 1.15 });
  };
  const geometry = build([
    hull,
    part(new THREE.CylinderGeometry(0.1, 0.14, 7, 6), 0x7a4a3e, { at: [0, 3.4, -1.4] }),
    part(new THREE.CylinderGeometry(0.1, 0.14, 5.4, 6), 0x7a4a3e, { at: [0, 2.6, 2.2] }),
    sail(-1.5, 4.6, 4.2), sail(2.1, 3.6, 3.2),
    part(new THREE.ConeGeometry(0.12, 3, 5), 0x7a4a3e, { at: [0, 0.8, -6], rot: [-1.3, 0, 0] }),
    part(new THREE.ConeGeometry(0.3, 1.4, 3), 0xe06a9a, { at: [0, 7, -0.8], rot: [1.57, 0, 0], boost: 1.4 }),
    ...[1, -1].map((s) => part(new THREE.SphereGeometry(0.24, 8, 6), 0xffd38a, { at: [s * 0.9, 0.7, 4.6], boost: 6 })),
    ...[1, -1].map((s) => part(new THREE.ConeGeometry(0.7, 4, 3), 0x6f7bff, { at: [s * 2.6, -0.3, 1], rot: [0.3, 0, s * -1.7], scale: [1, 1, 0.15] })),
  ]);
  const material = worldMaterial({ glow: 0.22, rim: 0.3, rimColor: 0xffc0e0, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const ships = [[-21, 11, -52, 1.25], [27, 16, -82, 1.5], [-34, 20, -108, 1.7]].map(([x, y, z, s]) => {
    const m = new THREE.Mesh(geometry, material);
    m.scale.setScalar(s);
    m.frustumCulled = false;
    m.userData = { x, y, z };
    group.add(m);
    return m;
  });
  return { group, update(t) {
    ships.forEach((m, i) => {
      const { x, y, z } = m.userData;
      m.position.set(x + Math.sin(t * 0.13 + i) * 5, y + Math.sin(t * 0.6 + i * 2) * 0.9, z + Math.sin(t * 0.1 + i * 3) * 12);
      m.rotation.set(Math.sin(t * 0.6 + i * 2 + 1.5) * 0.06, 0.25 * Math.cos(t * 0.13 + i) * -1, Math.sin(t * 0.5 + i) * 0.07);
    });
  } };
}
