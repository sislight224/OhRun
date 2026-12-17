// The roads and everything on them. Positions are derived from the chart and the
// current song time every frame, so there is no spawning state to get out of sync.
import * as THREE from 'three';
import { LANE_WIDTH, laneX } from '../rules.js';
import { RAMP, routeOffset, routeShape } from '../routes.js';
import { Cliff } from './cliff.js';
import { ACTION_COLORS, BEND, ON_PATH, PLACE_ON_PATH, ROUTE_COLORS, VIEW, build, crystal, instanced, part, shared, starGeometry, worldMaterial } from './shared.js';
import { TOY_GEOMETRY } from './toys.js';

const dummy = new THREE.Object3D();
const color = new THREE.Color();
const EQ_PER_SIDE = 34;
const EDGE = LANE_WIDTH * 1.5 + 0.85; // where roadside posts stand
const ON_MAIN = { x: 0, y: 0 };
const NOWHERE = [1e8, 1e8];

// Roads bend away from the main line and back between the beats in uRange. The
// curve here must match routeOffset() in routes.js.
const ROAD_VERTEX = `${ON_PATH}
uniform vec2 uBend, uCenter, uShape, uRange; uniform float uBeat, uUnits; varying vec2 vP; varying float vD, vBeat;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0); vP = vec2(w.x, -w.z); vBeat = uBeat + vP.y / uUnits;
  float k = smoothstep(uRange.x, uRange.x + ${RAMP.toFixed(1)}, vBeat) * (1.0 - smoothstep(uRange.y - ${RAMP.toFixed(1)}, uRange.y, vBeat));
  w.xy += uShape * k - uCenter;
  vec4 mvPosition = viewMatrix * vec4(onPath(w.xyz), 1.0); ${BEND} vD = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
}`;

const ROAD_FRAGMENT = /* glsl */`
uniform vec3 uBase, uAccent, uFog; uniform vec2 uRange, uRock; uniform vec2 uWave; uniform float uBeat, uUnits, uPulse, uBranch, uReveal;
varying vec2 vP; varying float vD, vBeat;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
void main(){
  float inside = step(uRange.x, vBeat) * step(vBeat, uRange.y);
  float shown = mix(1.0 - inside * uReveal, inside * uReveal, uBranch);
  if (shown < 0.01) discard;
  float ax = abs(vP.x);
  float wx = fwidth(vP.x), wy = fwidth(vP.y);
  // glass tiles, one per lane per half beat
  vec3 col = uBase * (0.88 + 0.22 * hash(vec2(floor(vP.x / 2.2 + 1.5), floor(vBeat * 2.0))));
  float lit = smoothstep(0.035 + wx, 0.035, abs(ax - 1.1)) * 0.3;
  float toBeat = abs(fract(vBeat + 0.5) - 0.5) * uUnits;
  float isBar = step(mod(floor(vBeat + 0.5), 4.0), 0.5);
  // beat lines fade out with distance instead of shimmering
  lit += smoothstep(0.05 + 0.04 * isBar + wy, 0.05 + 0.04 * isBar, toBeat) * (0.14 + 0.24 * isBar) * step(ax, 3.4) * smoothstep(70.0, 25.0, vP.y);
  // Bevels travel with the chart. Fade fine detail before it becomes subpixel.
  float nearDetail = 1.0 - smoothstep(12.0, 48.0, vD);
  float seam = (fract(vBeat * 2.0 + 0.5) - 0.5) * uUnits * 0.5;
  float bevel = 1.0 - smoothstep(0.012, 0.075 + wy, abs(seam));
  col *= 1.0 - 0.55 * bevel * nearDetail;
  col += uAccent * 0.085 * bevel * nearDetail * smoothstep(0.0, 0.04 + wy, seam);
  // Skylight on the glass and a soft spill from the illuminated rails.
  float gloss = exp(-0.55 * ax * ax) * smoothstep(-6.0, 22.0, vP.y);
  col += uFog * gloss * 0.45;
  col += uAccent * exp(-3.8 * abs(ax - 3.36)) * (0.22 + 0.12 * uPulse);
  float edge = smoothstep(3.36 - wx, 3.36, ax);
  col += uAccent * lit * (0.55 + 0.3 * uPulse);
  col = mix(col, uAccent * (0.62 + 0.3 * uPulse), edge);
  float core = 1.0 - smoothstep(0.012, 0.035 + wx, abs(ax - 3.41));
  col += mix(uAccent, vec3(1.0), 0.55) * core * nearDetail * (0.65 + 0.4 * isBar);
  float wave = vBeat - uBeat - uWave.x;
  col += uAccent * uWave.y * exp(-wave * wave * 2.0);
  col = mix(col, uFog, smoothstep(45.0, 160.0, vD) * 0.85);
  // Over rock the glass thins, so the ground shows through.
  float rock = smoothstep(uRock.x + 0.5, uRock.x + 3.0, vBeat) * (1.0 - smoothstep(uRock.y - 3.0, uRock.y - 0.5, vBeat));
  float a = mix(mix(0.86, 0.45, rock), 0.97, max(edge, min(1.0, lit)));
  gl_FragColor = vec4(col, a * smoothstep(152.0, 115.0, vP.y) * shown);
}`;

const RUNE_FRAGMENT = /* glsl */`
varying vec2 vUv; varying vec3 vColor; varying float vD;
float chevron(vec2 p, float c, float w){ float d = abs(p.y + abs(p.x) * 0.85 - c); return smoothstep(0.13 + w, 0.13 - w, d) * step(abs(p.x), 0.56); }
void main(){
  vec2 p = vUv * 2.0 - 1.0; float w = fwidth(p.y) * 1.2;
  float g = max(chevron(p, 0.62, w), chevron(p, 0.08, w));
  float box = max(abs(p.x), abs(p.y));
  float frame = smoothstep(0.84 - w, 0.84, box) * smoothstep(1.0, 1.0 - w, box);
  float a = max(max(g, frame * 0.8), 0.28) * smoothstep(150.0, 110.0, vD);
  gl_FragColor = vec4(vColor * (0.5 + 0.6 * max(g, frame * 0.6)), a);
}`;

export class Course {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    // The main road, plus two more for side roads.
    this.cliff = new Cliff(scene);
    const plane = new THREE.PlaneGeometry(7, VIEW + 12, 1, 150).rotateX(-Math.PI / 2).translate(0, 0, -(VIEW - 12) / 2);
    this.shared = { uBeat: { value: 0 }, uUnits: { value: 12 }, uCenter: { value: new THREE.Vector2() }, uFog: { value: new THREE.Color() }, uRock: this.cliff.uniforms.uRange, uPath: shared.uPath, uRoll: shared.uRoll };
    this.roads = [0, 1, 1].map((branch) => {
      const uniforms = {
        ...this.shared, uPulse: shared.uPulse, uWave: shared.uWave, uBend: shared.uBend,
        uBase: { value: new THREE.Color() }, uAccent: { value: new THREE.Color() },
        uShape: { value: new THREE.Vector2() }, uRange: { value: new THREE.Vector2(...NOWHERE) },
        uBranch: { value: branch }, uReveal: { value: 0 },
      };
      const mesh = new THREE.Mesh(plane, new THREE.ShaderMaterial({ uniforms, vertexShader: ROAD_VERTEX, fragmentShader: ROAD_FRAGMENT, transparent: true, depthWrite: false }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.visible = !branch;
      this.group.add(mesh);
      return { mesh, uniforms };
    });

    this.runes = instanced(new THREE.PlaneGeometry(1.95, 1.95).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uBend: shared.uBend, uPath: shared.uPath, uRoll: shared.uRoll }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      vertexShader: `${ON_PATH} uniform vec2 uBend; varying vec2 vUv; varying vec3 vColor; varying float vD;
        void main(){ vUv = uv; vColor = instanceColor; vec4 mvPosition = viewMatrix * vec4(onPath((instanceMatrix * vec4(position, 1.0)).xyz), 1.0); ${BEND} vD = -mvPosition.z; gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: RUNE_FRAGMENT,
    }), 220);
    this.runes.setColorAt(0, color.set(0xffffff));
    this.runes.renderOrder = 2;

    const gem = (rimColor) => worldMaterial({ road: true, glow: 0.2, rim: 0.22, rimColor, roughness: 0.35 });
    const shine = worldMaterial({ road: true, glow: 0.42, rim: 0.2, rimColor: 0xffffff, roughness: 0.4 });
    const decor = worldMaterial({ road: true, glow: 0.25, rim: 0.1 });
    this.walls = instanced(wallGeometry(), gem(0xa9ccd6), 110);
    this.hedges = instanced(hedgeGeometry(), gem(0xd8c090), 50);
    this.gates = instanced(gateGeometry(), gem(0xd8a8bc), 50);
    this.stars = instanced(build([part(starGeometry(0.4, 0.19, 0.12), 0xe6d7a0)]), shine, 300);
    this.gems = instanced(gemGeometry(), shine, 40);
    this.keys = instanced(keyGeometry(), shine, 4);
    this.prisms = instanced(prismGeometry(), shine, 4);
    this.toys = Object.fromEntries(Object.entries(TOY_GEOMETRY).map(([type, make]) => [type, instanced(make(), shine, 6)]));
    this.halos = instanced(new THREE.TorusGeometry(0.95, 0.045, 8, 40), this.basic(), 12); // marks every fun item
    this.halos.material.color.set(0x9c957f);
    this.rings = instanced(new THREE.TorusGeometry(7.2, 0.1, 8, 72), this.basic(), 30);
    this.arches = instanced(new THREE.TorusGeometry(4.6, 0.12, 8, 48, Math.PI), this.basic(), 30);
    this.equalizer = instanced(crystal(0.2, 1, 5), this.basic(), EQ_PER_SIDE * 2);
    this.decor = {
      left: instanced(lanternGeometry(), decor, 70),
      right: instanced(shardGeometry(), decor, 70),
      bonus: instanced(postStarGeometry(), decor, 70),
    };
    this.instances = [
      this.runes, this.walls, this.hedges, this.gates, this.stars, this.gems, this.keys, this.prisms,
      this.rings, this.arches, this.equalizer, this.halos, ...Object.values(this.toys), ...Object.values(this.decor),
    ];
    this.group.add(...this.instances);
  }

  basic() {
    const m = new THREE.MeshBasicMaterial();
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uBend: shared.uBend, uPath: shared.uPath, uRoll: shared.uRoll });
      sh.vertexShader = `uniform vec2 uBend; ${ON_PATH}\n${sh.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>\n${PLACE_ON_PATH}\n${BEND}\ngl_Position = projectionMatrix * mvPosition;`);
    };
    m.customProgramCacheKey = () => 'ohrun-basic';
    return m;
  }

  setTheme(world) {
    this.accent = world.accent;
    this.cliff.setWorld(world);
    this.shared.uFog.value.set(world.theme.fog);
    const main = this.roads[0].uniforms;
    main.uBase.value.set(world.theme.road);
    main.uAccent.value.set(world.theme.accent);
    this.rings.material.color.copy(world.accent).multiplyScalar(0.6);
  }

  setChart(chart, score, speed) {
    this.chart = chart;
    this.score = score;
    this.speed = speed;
    this.units = speed * score.spb; // road length of one beat
    this.shared.uUnits.value = this.units;
    this.first = { cues: 0, obstacles: 0, orbs: 0, items: 0, toys: 0 };
    this.reveal = chart.junctions.map(() => 0); // how far each junction has opened, 0-1
    this.ringTimes = [
      ...score.sections.slice(1).map((s) => ({ t: s.beat * score.spb, beat: s.beat, big: s.level === 3 })),
      { t: score.duration, beat: score.totalBeats, big: true },
    ];
  }

  // Visit the chart items currently between just behind the runner and the horizon.
  visible(kind, t, visit) {
    const list = this.chart[kind];
    const past = t - 11 / this.speed;
    const future = t + VIEW / this.speed;
    while (this.first[kind] < list.length && list[this.first[kind]].t < past) this.first[kind]++;
    for (let i = this.first[kind]; i < list.length && list[i].t <= future; i++) visit(list[i], i, -(list[i].t - t) * this.speed);
  }

  // Is this object's road there to be seen? A split replaces the main road.
  shown(o) {
    if (o.route) return this.reveal[o.j] > 0.4;
    return !(o.within >= 0 && this.chart.junctions[o.within].type === 'fork' && this.reveal[o.within] > 0.4);
  }

  // Where an object's road runs relative to the runner's road.
  shift(o) {
    const p = o.route ? routeOffset(this.chart.junctions[o.j], o.route, o.beat) : ON_MAIN;
    return { x: p.x - this.center.x, y: p.y - this.center.y };
  }

  put(mesh, x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) {
    if (mesh.count >= mesh.instanceMatrix.count) return -1;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count, dummy.matrix);
    return mesh.count++;
  }

  tint(mesh, k, hex, strength) {
    if (k >= 0) mesh.setColorAt(k, color.set(hex).multiplyScalar(strength));
  }

  /** `center` is how far the runner's road is from the main line. */
  update(dt, t, sim, levels, center, path) {
    const { speed, score, chart } = this;
    const beat = t / score.spb;
    this.center = center;
    this.shared.uBeat.value = beat;
    this.shared.uCenter.value.set(center.x, center.y);
    this.cliff.update(chart, beat, this.units, center, path, this.reveal);
    for (const m of this.instances) m.count = 0;
    chart.junctions.forEach((_, i) => { this.reveal[i] = sim.open[i] ? Math.min(1, this.reveal[i] + dt / 1.2) : 0; });

    // The next open junction, or the one being run, supplies the side roads.
    const j = chart.junctions.find((x) => sim.open[x.index] && x.to > beat - 2);
    const split = j && j.type === 'fork' ? j : null;
    const main = this.roads[0].uniforms;
    main.uReveal.value = split ? this.reveal[split.index] : 0;
    main.uRange.value.set(...(split ? [split.from, split.to] : NOWHERE));
    [this.roads[1], this.roads[2]].forEach((road, i) => {
      const route = j && j.routes[i];
      road.mesh.visible = !!route;
      if (!route) return;
      const shape = routeShape(j, route);
      const u = road.uniforms;
      u.uShape.value.set(shape.x, shape.y);
      u.uRange.value.set(j.from, j.to);
      u.uReveal.value = this.reveal[j.index];
      u.uAccent.value.set(ROUTE_COLORS[route]);
      u.uBase.value.set(ROUTE_COLORS[route]).multiplyScalar(0.1).add(main.uBase.value);
      this.dressRoad(j, route, t);
    });
    if (j && !sim.taken[j.index]) this.signs(j, t);

    this.visible('items', t, (o, _i, z) => {
      if (sim.open[o.j]) return;
      this.put(o.type === 'key' ? this.keys : this.prisms, laneX(o.lane) - center.x, o.y + Math.sin(t * 2) * 0.08 - center.y, z, t * 1.3);
    });

    this.visible('toys', t, (o, i, z) => {
      if (sim.picked[i] || !this.shown(o)) return;
      const p = this.shift(o);
      const y = o.y + Math.sin(t * 2 + i) * 0.08 + p.y;
      this.put(this.toys[o.type], laneX(o.lane) + p.x, y, z, t * 1.1 + i);
      this.put(this.halos, laneX(o.lane) + p.x, y, z);
    });

    this.visible('cues', t, (c, i, z) => {
      if (!this.shown(c)) return;
      const p = this.shift(c);
      const move = c.from !== c.to;
      const turn = { left: Math.PI / 2, right: -Math.PI / 2, jump: 0, slide: Math.PI }[c.action];
      const near = Math.max(0, 1 - Math.abs(c.t - t) / (score.spb * 1.2));
      // An arrow hit well lights up and swells as it leaves.
      const struck = sim.judged[i] === 'perfect' ? 1 : sim.judged[i] === 'great' ? 0.5 : 0;
      const swell = 1 + 0.45 * struck * smooth((z + 1) / 6);
      for (const lane of move ? [c.from] : [0, 1, 2]) {
        // Stretched along the road so the arrow still reads at a low camera angle.
        const k = this.put(this.runes, laneX(lane) + p.x, 0.03 + p.y, z, turn, (move ? 1.8 : 1) * swell, 1, (move ? 1 : 1.8) * swell);
        this.tint(this.runes, k, ACTION_COLORS[move ? 'move' : c.action], sim.judged[i] ? 1.15 + 0.3 * struck : 0.8 + near * 0.25);
      }
    });

    this.visible('obstacles', t, (o, _i, z) => {
      // Sink into the road once passed, so nothing looms in front of the camera.
      const sink = 1 - smooth((z - 0.8) / 3);
      if (sink < 0.02 || sim.smashed.has(o) || !this.shown(o)) return; // a hit shatters it
      const p = this.shift(o);
      if (o.type === 'wall') this.put(this.walls, laneX(o.lane) + p.x, p.y, z, o.lane * 2.1 + 0.3, 1, sink, 1);
      else this.put(o.type === 'hedge' ? this.hedges : this.gates, p.x, p.y, z, 0, 1, sink, 1);
    });

    this.visible('orbs', t, (o, i, z) => {
      if (sim.collected[i] || !this.shown(o)) return;
      const p = this.shift(o);
      // A magnet draws stars in as they come close, to meet the runner where they cross.
      const pull = sim.has('magnet', o.t) && sim.has('magnet', t) && sim.onRoad(o) ? smooth(1 + z / 20) : 0;
      const x = laneX(o.lane) + p.x;
      const y = o.y + p.y;
      this.put(o.gem ? this.gems : this.stars, x + (sim.xAt(t) - x) * pull, y + (sim.heightAt(t) + 1 - y) * pull, z, t * 1.2 + i * 0.5);
    });

    for (const r of this.ringTimes) {
      const z = -(r.t - t) * speed;
      if (z > 10 || z < -VIEW || (split && r.beat > split.from && r.beat < split.to)) continue;
      this.put(this.rings, -center.x, 1.6 - center.y, z);
      if (r.big) this.put(this.rings, -center.x, 1.6 - center.y, z - 1.2, 0, 1.14);
    }

    const spacing = this.units / 2;
    const base = Math.ceil((t * speed - 8) / spacing);
    for (let k = 0; k < EQ_PER_SIDE; k++) {
      const id = base + k;
      const z = -(id * spacing - t * speed);
      if (z < -VIEW) break;
      if (split && this.reveal[split.index] > 0.4 && id / 2 >= split.from && id / 2 <= split.to) continue;
      const level = levels[((id % 12) + 12) % 12];
      const fade = 1 - smooth(-z / VIEW);
      for (const side of [-1, 1]) {
        const n = this.put(this.equalizer, side * EDGE - center.x, -center.y, z, id, 1, 0.35 + level * 1.4, 1);
        if (n >= 0) this.equalizer.setColorAt(n, color.copy(this.accent).multiplyScalar(0.5 * (0.35 + fade * 0.65)));
      }
    }

    for (const m of this.instances) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  // Posts along both edges and arches overhead, different for each kind of road.
  dressRoad(j, route, t) {
    if (this.reveal[j.index] < 0.4) return;
    const gap = route === 'bonus' ? 4 : 8;
    for (let b = j.from + 2; b < j.to - 1; b++) {
      const z = -(b * this.score.spb - t) * this.speed;
      if (z > 8 || z < -VIEW) continue;
      const p = this.shift({ j: j.index, route, beat: b });
      for (const side of [-1, 1]) this.put(this.decor[route], side * EDGE + p.x, p.y, z, side > 0 ? Math.PI : 0);
      if ((b - j.from) % gap === 3) this.tint(this.arches, this.put(this.arches, p.x, p.y - 0.2, z), ROUTE_COLORS[route], 0.6);
    }
  }

  // Coloured arrows before a junction, pointing from the entry lane to its road.
  signs(j, t) {
    for (const route of j.routes) {
      const dir = Math.sign(routeShape(j, route).x);
      for (const before of [1.6, 2.8, 4]) {
        const z = -((j.from - before) * this.score.spb - t) * this.speed;
        if (z > 6 || z < -VIEW) continue;
        const k = this.put(this.runes, laneX(1 + dir) - this.center.x, 0.04 - this.center.y, z, dir * -0.7, 0.75);
        this.tint(this.runes, k, ROUTE_COLORS[route], 1);
      }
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

function gemGeometry() {
  return build([
    part(new THREE.OctahedronGeometry(0.52), 0x9db4e8, { scale: [0.8, 1.15, 0.8] }),
    part(new THREE.TorusGeometry(0.62, 0.05, 6, 24), 0xe6d7a0, { rot: [1.2, 0, 0] }),
  ]);
}

function keyGeometry() {
  const c = 0xe2c468;
  return build([
    part(new THREE.TorusGeometry(0.36, 0.11, 8, 20), c, { at: [0, 0.5, 0] }),
    part(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 8), c, { at: [0, -0.35, 0] }),
    part(new THREE.BoxGeometry(0.34, 0.14, 0.12), c, { at: [0.2, -0.8, 0] }),
    part(new THREE.BoxGeometry(0.26, 0.14, 0.12), c, { at: [0.16, -0.52, 0] }),
    part(starGeometry(0.2, 0.1, 0.06), 0xfff2c8, { at: [0, 0.5, 0] }),
  ]);
}

// Two halves in the colours of the two roads it opens.
function prismGeometry() {
  const half = (c, s) => part(new THREE.ConeGeometry(0.62, 0.85, 4), c, { at: [s * 0.47, 0, 0], rot: [0, 0, (s * -Math.PI) / 2] });
  return build([half(ROUTE_COLORS.left, -1), half(ROUTE_COLORS.right, 1)]);
}

function lanternGeometry() {
  return build([
    part(new THREE.CylinderGeometry(0.05, 0.07, 1.3, 6), 0x4a5f66, { at: [0, 0.65, 0] }),
    part(new THREE.SphereGeometry(0.24, 10, 8), 0xa8dccb, { at: [0, 1.45, 0], boost: 2 }),
    part(new THREE.ConeGeometry(0.3, 0.22, 8), 0x4a5f66, { at: [0, 1.74, 0] }),
  ]);
}

function shardGeometry() {
  return build([
    part(crystal(0.28, 1.7, 5), 0x7a4c40, { rot: [0, 0, 0.3] }),
    part(crystal(0.16, 1, 5), ROUTE_COLORS.right, { at: [0.25, 0, 0.2], rot: [0.2, 0, -0.2] }),
  ]);
}

function postStarGeometry() {
  return build([
    part(new THREE.CylinderGeometry(0.04, 0.05, 1.1, 6), 0x7d7050, { at: [0, 0.55, 0] }),
    part(starGeometry(0.3, 0.14, 0.08), ROUTE_COLORS.bonus, { at: [0, 1.4, 0], boost: 1.6 }),
  ]);
}
