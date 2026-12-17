// The road and everything on it. Positions are derived from the chart and the
// current song time every frame, so there is no spawning state to get out of sync.
import * as THREE from 'three';
import { LANE_WIDTH, laneX } from '../rules.js';
import { ACTION_COLORS, BEND, VIEW, build, crystal, instanced, part, shared, worldMaterial } from './shared.js';

const dummy = new THREE.Object3D();
const color = new THREE.Color();
const EQ_PER_SIDE = 34;

const ROAD_VERTEX = `
uniform vec2 uBend; varying vec2 vP; varying float vD;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0); vP = vec2(w.x, -w.z);
  vec4 mvPosition = viewMatrix * w; ${BEND} vD = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
}`;

const ROAD_FRAGMENT = /* glsl */`
uniform vec3 uBase, uAccent, uFog; uniform float uBeat, uUnits, uPulse, uPower;
varying vec2 vP; varying float vD;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
void main(){
  float beat = uBeat + vP.y / uUnits;
  float ax = abs(vP.x);
  float wx = fwidth(vP.x), wy = fwidth(vP.y);
  // glass tiles, one per lane per half beat
  vec2 cell = vec2(floor(vP.x / 2.2 + 1.5), floor(beat * 2.0));
  float shimmer = hash(cell);
  vec3 col = uBase * (0.75 + 0.55 * shimmer);
  float ahead = beat - uBeat;
  float wave = exp(-pow((ahead - fract(uBeat) * 9.0) * 0.8, 2.0)) * step(0.0, ahead);
  col += uAccent * wave * (0.05 + 0.13 * shimmer) * (1.0 + uPower);
  float lit = 0.0;
  lit += smoothstep(0.035 + wx, 0.035, abs(ax - 1.1)) * 0.35;
  float toBeat = abs(fract(beat + 0.5) - 0.5) * uUnits;
  float isBar = step(mod(floor(beat + 0.5), 4.0), 0.5);
  lit += smoothstep(0.05 + 0.06 * isBar + wy, 0.05 + 0.06 * isBar, toBeat) * (0.22 + 0.5 * isBar) * step(ax, 3.4);
  float edge = smoothstep(3.36 - wx, 3.36, ax);
  col += uAccent * lit * (0.7 + 0.5 * uPulse);
  col = mix(col, uAccent * (1.0 + 0.9 * uPulse + uPower * 0.5), edge);
  float fog = smoothstep(45.0, 160.0, vD);
  col = mix(col, uFog, fog * 0.85);
  float a = mix(0.72, 0.97, max(edge, min(1.0, lit)));
  a *= smoothstep(152.0, 115.0, vP.y);
  gl_FragColor = vec4(col, a);
}`;

const RUNE_FRAGMENT = /* glsl */`
varying vec2 vUv; varying vec3 vColor; varying float vD;
float chevron(vec2 p, float c, float w){ float d = abs(p.y + abs(p.x) * 0.85 - c); return smoothstep(0.13 + w, 0.13 - w, d) * step(abs(p.x), 0.56); }
void main(){
  vec2 p = vUv * 2.0 - 1.0; float w = fwidth(p.y) * 1.2;
  float g = max(chevron(p, 0.62, w), chevron(p, 0.08, w));
  float box = max(abs(p.x), abs(p.y));
  float frame = smoothstep(0.84 - w, 0.84, box) * smoothstep(1.0, 1.0 - w, box);
  float a = max(max(g, frame), 0.3) * smoothstep(150.0, 110.0, vD);
  gl_FragColor = vec4(vColor * (0.55 + 1.15 * max(g, frame * 0.7)), a);
}`;

function starGeometry(outer, inner, depth) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.07, bevelSegments: 1 }).translate(0, 0, -depth / 2);
}

export class Course {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.roadUniforms = {
      uBase: { value: new THREE.Color() }, uAccent: { value: new THREE.Color() }, uFog: { value: new THREE.Color() },
      uBeat: { value: 0 }, uUnits: { value: 12 }, uPower: { value: 0 }, uPulse: shared.uPulse, uBend: shared.uBend,
    };
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(7, VIEW + 12, 1, 90).rotateX(-Math.PI / 2).translate(0, 0, -(VIEW - 12) / 2),
      new THREE.ShaderMaterial({ uniforms: this.roadUniforms, vertexShader: ROAD_VERTEX, fragmentShader: ROAD_FRAGMENT, transparent: true, depthWrite: false }),
    );
    road.frustumCulled = false;
    road.renderOrder = 1;

    this.runes = instanced(new THREE.PlaneGeometry(1.95, 1.95).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uBend: shared.uBend }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      vertexShader: `uniform vec2 uBend; varying vec2 vUv; varying vec3 vColor; varying float vD;
        void main(){ vUv = uv; vColor = instanceColor; vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0); ${BEND} vD = -mvPosition.z; gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: RUNE_FRAGMENT,
    }), 120);
    this.runes.setColorAt(0, color.set(0xffffff));
    this.runes.renderOrder = 2;

    const gem = (rimColor) => worldMaterial({ glow: 0.5, rim: 0.9, rimColor, roughness: 0.2, metalness: 0.1 });
    this.walls = instanced(wallGeometry(), gem(0xbff4ff), 60);
    this.hedges = instanced(hedgeGeometry(), gem(0xffe0a0), 30);
    this.gates = instanced(gateGeometry(), gem(0xffc0dc), 30);
    this.stars = instanced(build([part(starGeometry(0.4, 0.19, 0.12), 0xfff2b8, { boost: 1.25 })]), worldMaterial({ glow: 0.85, rim: 0.5, rimColor: 0xffffff, roughness: 0.3 }), 160);
    this.rings = instanced(new THREE.TorusGeometry(7.2, 0.13, 8, 72), this.basic(), 30);
    this.equalizer = instanced(crystal(0.2, 1, 5), this.basic(), EQ_PER_SIDE * 2);
    this.group.add(road, this.runes, this.walls, this.hedges, this.gates, this.stars, this.rings, this.equalizer);
  }

  basic() {
    const m = new THREE.MeshBasicMaterial();
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uBend = shared.uBend;
      sh.vertexShader = `uniform vec2 uBend;\n${sh.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>\n${BEND}\ngl_Position = projectionMatrix * mvPosition;`);
    };
    m.customProgramCacheKey = () => 'ohrun-basic';
    return m;
  }

  setTheme(world) {
    const u = this.roadUniforms;
    u.uBase.value.set(world.theme.road);
    u.uAccent.value.set(world.theme.accent);
    u.uFog.value.set(world.theme.fog);
    this.accent = world.accent;
    this.rings.material.color.copy(world.accent).multiplyScalar(1.4);
  }

  setChart(chart, score, speed) {
    this.chart = chart;
    this.score = score;
    this.speed = speed;
    this.roadUniforms.uUnits.value = speed * score.spb;
    this.first = { cues: 0, obstacles: 0, orbs: 0 };
    this.ringTimes = [...score.sections.slice(1).map((s) => ({ t: s.beat * score.spb, big: s.level === 3 })), { t: score.duration, big: true }];
  }

  // Visit the chart items currently between just behind the runner and the horizon.
  visible(kind, t, visit) {
    const list = this.chart[kind];
    const past = t - 11 / this.speed;
    const future = t + VIEW / this.speed;
    while (this.first[kind] < list.length && list[this.first[kind]].t < past) this.first[kind]++;
    for (let i = this.first[kind]; i < list.length && list[i].t <= future; i++) visit(list[i], i, -(list[i].t - t) * this.speed);
  }

  put(mesh, x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rz = 0) {
    if (mesh.count >= mesh.instanceMatrix.count) return -1;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, rz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count, dummy.matrix);
    return mesh.count++;
  }

  update(t, sim, levels, power) {
    const { speed, score } = this;
    const beat = t / score.spb;
    const pulse = shared.uPulse.value;
    const u = this.roadUniforms;
    u.uBeat.value = beat;
    u.uPower.value = power;
    const all = [this.runes, this.walls, this.hedges, this.gates, this.stars, this.rings, this.equalizer];
    for (const m of all) m.count = 0;

    this.visible('cues', t, (c, i, z) => {
      const kind = c.from !== c.to ? 'move' : c.action;
      const turn = { left: Math.PI / 2, right: -Math.PI / 2, jump: 0, slide: Math.PI }[c.action];
      const near = Math.max(0, 1 - Math.abs(c.t - t) / (score.spb * 1.2));
      const strength = sim.judged[i] ? 2.6 : 0.8 + near * 1.1;
      for (const lane of kind === 'move' ? [c.from] : [0, 1, 2]) {
        // Stretched along the road so the arrow still reads at a low camera angle.
        const k = this.put(this.runes, laneX(lane), 0.03, z, turn, kind === 'move' ? 1.8 : 1, 1, kind === 'move' ? 1 : 1.8);
        if (k >= 0) this.runes.setColorAt(k, color.set(ACTION_COLORS[kind]).multiplyScalar(strength));
      }
    });

    this.visible('obstacles', t, (o, _i, z) => {
      // Sink into the road once passed, so nothing looms in front of the camera.
      const sink = 1 - smooth((z - 0.8) / 3);
      if (sink < 0.02 || sim.smashed.has(o)) return; // a hit shatters it
      if (o.type === 'wall') this.put(this.walls, laneX(o.lane), 0, z, o.lane * 2.1 + 0.3, 1, (1 + pulse * 0.04) * sink, 1);
      else this.put(o.type === 'hedge' ? this.hedges : this.gates, 0, 0, z, 0, 1, sink, 1);
    });

    this.visible('orbs', t, (o, i, z) => {
      if (sim.collected[i]) return;
      this.put(this.stars, laneX(o.lane), o.y + Math.sin(t * 3 + i) * 0.06, z, t * 2.4 + i * 0.5, 1 + pulse * 0.18);
    });

    for (const r of this.ringTimes) {
      const z = -(r.t - t) * speed;
      if (z > 10 || z < -VIEW) continue;
      this.put(this.rings, 0, 1.6, z, 0, 1 + pulse * 0.02, undefined, undefined, t * 0.4);
      if (r.big) this.put(this.rings, 0, 1.6, z - 1.2, Math.sin(t) * 0.12, 1.14, undefined, undefined, -t * 0.5);
    }

    const spacing = (speed * score.spb) / 2;
    const travelled = t * speed;
    const base = Math.ceil((travelled - 8) / spacing);
    for (let k = 0; k < EQ_PER_SIDE; k++) {
      const id = base + k;
      const z = -(id * spacing - travelled);
      if (z < -VIEW) break;
      const level = levels[((id % 12) + 12) % 12];
      const fade = 1 - smooth(-z / VIEW);
      for (const side of [-1, 1]) {
        const n = this.put(this.equalizer, side * (LANE_WIDTH * 1.5 + 0.85), 0, z, id, 1, 0.25 + level * 2.6, 1);
        if (n >= 0) this.equalizer.setColorAt(n, color.copy(this.accent).multiplyScalar((0.25 + level * 1.5) * (0.35 + fade * 0.65)));
      }
    }

    for (const m of all) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}

const smooth = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

function wallGeometry() {
  const c = ACTION_COLORS.move;
  return build([
    part(crystal(0.62, 3.1), c, { boost: 0.75 }),
    part(crystal(0.42, 2.2), c, { at: [0.5, 0, 0.15], rot: [0.05, 0.6, -0.2], boost: 1 }),
    part(crystal(0.42, 2), c, { at: [-0.48, 0, 0.12], rot: [0.05, 1.2, 0.24], boost: 0.9 }),
    part(crystal(0.26, 1.1), c, { at: [0.15, 0, 0.6], rot: [0.3, 0, -0.1], boost: 1.2 }),
  ]);
}

function hedgeGeometry() {
  const c = ACTION_COLORS.jump;
  const parts = [part(new THREE.BoxGeometry(6.7, 0.14, 0.5), c, { at: [0, 0.07, 0], boost: 0.6 })];
  for (let i = 0; i < 19; i++) {
    const x = -3.15 + i * 0.35;
    const h = 0.55 + 0.3 * Math.abs(Math.sin(i * 2.3));
    parts.push(part(new THREE.ConeGeometry(0.2, h, 5), c, { at: [x, h / 2 + 0.06, Math.sin(i * 1.9) * 0.12], rot: [0, i, Math.sin(i * 1.3) * 0.22], boost: 0.8 + 0.35 * (i % 2) }));
  }
  return build(parts);
}

function gateGeometry() {
  const c = ACTION_COLORS.slide;
  const parts = [
    part(new THREE.BoxGeometry(6.9, 0.5, 0.45), c, { at: [0, 2.35, 0], boost: 0.75 }),
    part(new THREE.BoxGeometry(6.9, 0.1, 0.5), c, { at: [0, 2.06, 0], boost: 1.6 }),
    part(new THREE.OctahedronGeometry(0.5), c, { at: [0, 2.9, 0], boost: 1.5 }),
  ];
  for (const s of [-1, 1]) parts.push(part(crystal(0.3, 3.4), c, { at: [s * 3.5, 0, 0], boost: 0.9 }));
  for (let i = 0; i < 13; i++) {
    const h = 0.6 + 0.2 * Math.abs(Math.sin(i * 1.7));
    parts.push(part(new THREE.ConeGeometry(0.17, h, 5), c, { at: [-3 + i * 0.5, 2.05 - h / 2, 0], rot: [Math.PI, i, 0], boost: 0.9 + 0.3 * (i % 2) }));
  }
  return build(parts);
}
