// The rock under a stretch of wild terrain: a cliff face, or a canyon floor with walls.
import * as THREE from 'three';
import { routeShape } from '../routes.js';
import { onRock } from '../terrain.js';
import { BEND, ON_PATH, VIEW, build, instanced, part, seeded, shared, worldMaterial } from './shared.js';

const CELL = 2.4; // size of a facet along the road
const WIDTH = 54;
const STONES = 26; // loose stones tumbling down a climb
const FALL = 110; // how far each one falls before it starts again

const MAIN = { x: 0, y: 0 };
const dummy = new THREE.Object3D();

const VERTEX = `${ON_PATH}
uniform vec2 uBend, uCenter, uRoadA, uRoadB; uniform float uBeat, uUnits, uSlide, uCanyon; varying vec3 vView; varying vec2 vRock; varying float vBeat, vHeight;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
void main(){
  vec3 p = position; p.z += uSlide;
  vBeat = uBeat - p.z / uUnits;
  vRock = vec2(p.x, vBeat * uUnits);
  // Every corner keeps its own bump as the rock goes by.
  float bump = hash(vec2(floor(p.x / 2.0 + 0.5), floor(vRock.y / ${CELL.toFixed(1)} + 0.5)));
  // One or two roads run over the rock, each on level ground of its own height.
  p.x += 0.5 * (uRoadA.x + uRoadB.x);
  float out_ = max(0.0, min(abs(p.x - uRoadA.x), abs(p.x - uRoadB.x)) - 5.2);
  float base = mix(uRoadA.y, uRoadB.y, smoothstep(uRoadA.x + 5.2, max(uRoadA.x + 5.3, uRoadB.x - 5.2), p.x));
  vHeight = bump * min(out_, 2.6) + uCanyon * (12.0 * smoothstep(1.0, 12.0, out_) + bump * 2.0 * smoothstep(2.0, 8.0, out_));
  p.y = base + vHeight - 0.3;
  p.xy -= uCenter;
  vec4 mvPosition = viewMatrix * vec4(onPath(p), 1.0); ${BEND} vView = mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
}`;

const FRAGMENT = /* glsl */`
uniform vec3 uA, uB, uGlow, uFog; uniform vec2 uRange; uniform float uKind;
varying vec3 vView; varying vec2 vRock; varying float vBeat, vHeight;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
void main(){
  // Crumbles away at both ends and along the sides.
  vec2 tile = floor(vRock / vec2(2.0, 2.4));
  float ragged = hash(tile) * 2.6;
  if (vBeat < uRange.x + ragged * 0.5 || vBeat > uRange.y - ragged * 0.5 || abs(vRock.x) > 26.5 - ragged * 2.2) discard;
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  float light = 0.62 + 0.3 * max(0.0, dot(n, normalize(vec3(0.5, 0.75, 0.45)))) + 0.16 * n.y;
  vec3 col = mix(uA, uB, 0.75 * hash(tile + 7.0));
  float near = 1.0 - smoothstep(20.0, 70.0, -vView.z);
  vec2 w = fwidth(vRock) * 1.2;
  if (uKind < 0.5) { // moss and clover patches
    float moss = smoothstep(0.35, 0.65, sin(vRock.x * 0.7 + sin(vRock.y * 0.4) * 1.6) * 0.5 + 0.5);
    col = mix(col, uGlow, 0.42 * moss);
  } else if (uKind < 1.5) { // castle masonry
    float row = floor(vRock.y / 1.6);
    vec2 b = vec2(fract(vRock.x / 3.2 + 0.5 * mod(row, 2.0)) * 3.2, fract(vRock.y / 1.6) * 1.6);
    float joint = min(smoothstep(0.05, 0.14 + w.x, min(b.x, 3.2 - b.x)), smoothstep(0.05, 0.14 + w.y, min(b.y, 1.6 - b.y)));
    col *= mix(1.0, 0.66 + 0.34 * joint, near) * (0.9 + 0.2 * hash(vec2(floor(vRock.x / 3.2 + 0.5 * mod(row, 2.0)), row)));
  } else { // dragon scales, warm between the plates
    vec2 s = vec2(vRock.x / 2.2, vRock.y / 1.7); s.x += 0.5 * mod(floor(s.y), 2.0);
    float d = length(vec2(fract(s.x) - 0.5, (1.0 - fract(s.y)) * 0.75));
    float gap = smoothstep(0.42, 0.56, d);
    col = mix(col, uGlow, gap * 0.5 * near);
  }
  col *= light;
  col = mix(col, uFog, smoothstep(35.0, 150.0, -vView.z) * 0.9);
  gl_FragColor = vec4(col, 1.0);
}`;

export class Cliff {
  constructor(scene) {
    const rows = Math.ceil((VIEW + 14) / CELL);
    const plane = new THREE.PlaneGeometry(WIDTH, rows * CELL, WIDTH / 2, rows).rotateX(-Math.PI / 2).translate(0, 0, 12 - (rows * CELL) / 2);
    this.uniforms = {
      uBend: shared.uBend, uPath: shared.uPath, uRoll: shared.uRoll,
      uCenter: { value: new THREE.Vector2() }, uRoadA: { value: new THREE.Vector2() }, uRoadB: { value: new THREE.Vector2() }, uRange: { value: new THREE.Vector2(1e8, 1e8) },
      uBeat: { value: 0 }, uUnits: { value: 12 }, uSlide: { value: 0 }, uCanyon: { value: 0 }, uKind: { value: 0 },
      uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uFog: { value: new THREE.Color() },
    };
    this.mesh = new THREE.Mesh(plane, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.stones = instanced(build([part(new THREE.DodecahedronGeometry(0.42), 0xffffff)]), worldMaterial({ road: true, glow: 0.1 }), STONES);
    const rnd = seeded(71);
    this.falls = Array.from({ length: STONES }, (_, i) => ({ x: (i % 2 ? 1 : -1) * (5 + rnd() * 9), start: rnd() * FALL, speed: 9 + rnd() * 7, size: 0.6 + rnd() * 1.1, hop: 1.5 + rnd() * 2 }));
    scene.add(this.mesh, this.stones);
    this.warm = 3; // drawn for the first few frames, so the shader is ready before it is needed
  }

  setWorld({ theme }) {
    this.uniforms.uA.value.set(theme.cliff.a);
    this.uniforms.uB.value.set(theme.cliff.b);
    this.uniforms.uGlow.value.set(theme.cliff.glow);
    this.uniforms.uKind.value = theme.cliff.kind;
    this.uniforms.uFog.value.set(theme.fog);
    this.stones.material.color.set(theme.cliff.a);
  }

  update(chart, beat, units, center, path, reveal) {
    const s = chart.terrain.find((x) => onRock(x) && x.to > beat - 2 && x.from < beat + VIEW / units);
    const u = this.uniforms;
    this.mesh.visible = !!s || this.warm-- > 0;
    u.uRange.value.set(s ? s.from : 1e8, s ? s.to : 1e8);
    this.tumble(s, beat, units, path);
    if (!s) return;
    // Beside an open side road there are two roads to carry, the leftmost first.
    const j = chart.junctions.find((x) => x.from < s.from && x.to > s.to);
    const open = j ? reveal[j.index] : 0;
    const roads = !j ? [MAIN, MAIN] : (j.type === 'bonus' ? [MAIN, routeShape(j, 'bonus')] : [routeShape(j, 'left'), routeShape(j, 'right')]).sort((a, b) => a.x - b.x);
    u.uRoadA.value.copy(roads[0]).multiplyScalar(open);
    u.uRoadB.value.copy(roads[1]).multiplyScalar(open);
    u.uBeat.value = beat;
    u.uUnits.value = units;
    u.uSlide.value = (beat * units) % CELL;
    u.uCanyon.value = s.type === 'canyon' ? 1 : 0;
    u.uCenter.value.set(center.x, center.y);
  }

  // Stones fall where the rock is steep, which shows which way is down.
  tumble(s, beat, units, path) {
    this.stones.visible = this.warm > 0 || (!!s && s.type === 'climb');
    if (!this.stones.visible) return;
    const time = shared.uTime.value;
    this.falls.forEach((f, i) => {
      const z = 6 - ((((f.start - beat * units - time * f.speed) % FALL) + FALL) % FALL);
      const at = beat - z / units;
      const steep = s && at > s.from + 2 && at < s.to - 2 ? Math.sin(path.pitch + path.facing(z).pitch) : 0;
      dummy.position.set(f.x, 0.9 + Math.abs(Math.sin(time * f.hop + i)) * 1.2, z);
      dummy.rotation.set(time * f.hop * 1.6, i, time * f.hop);
      dummy.scale.setScalar(f.size * Math.max(0, steep * 2 - 1));
      dummy.updateMatrix();
      this.stones.setMatrixAt(i, dummy.matrix);
    });
    this.stones.count = STONES;
    this.stones.instanceMatrix.needsUpdate = true;
  }
}
