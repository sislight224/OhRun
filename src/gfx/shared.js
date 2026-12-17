import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BEHIND, SAMPLES, STEP } from '../terrain.js';

export const VIEW = 155; // how far ahead things are drawn, in world units

// Uniforms shared by every material.
export const shared = {
  uBend: { value: new THREE.Vector2(0, -0.0006) },
  uTime: { value: 0 },
  uPulse: { value: 0 },
  uWave: { value: new THREE.Vector2() }, // light running down the road: beats ahead, strength
  uPath: { value: new Float32Array(SAMPLES * 4) }, // the bent road, see Path in terrain.js
  uRoll: { value: 0 },
};

// Bends a point from straight road space onto the road. The same sum as Path.place().
export const ON_PATH = `uniform vec4 uPath[${SAMPLES}]; uniform float uRoll;
vec3 onPath(vec3 p){
  float along = ${BEHIND.toFixed(1)} - p.z / ${STEP.toFixed(1)};
  float u = clamp(along, 0.0, ${(SAMPLES - 1.001).toFixed(3)}); int i = int(u);
  vec4 a = mix(uPath[i], uPath[i + 1], u - float(i));
  float over = (along - u) * ${STEP.toFixed(1)};
  float c = cos(a.w), s = sin(a.w);
  vec2 q = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  vec3 r = vec3(q.x, q.y * cos(a.z) + a.x + over * sin(a.z), q.y * sin(a.z) + a.y - over * cos(a.z));
  c = cos(uRoll); s = sin(uRoll);
  return vec3(r.x * c + r.y * s, r.y * c - r.x * s, r.z);
}`;

// For three's own materials: moves the vertex onto the road.
export const PLACE_ON_PATH = `
  vec4 placed = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    placed = instanceMatrix * placed;
  #endif
  placed = modelMatrix * placed;
  mvPosition = viewMatrix * vec4(onPath(placed.xyz), 1.0);`;

// One colour per action, used for both the rune and the obstacle it warns about.
export const ACTION_COLORS = { move: 0x62b8d0, jump: 0xd9984a, slide: 0xcc6f93 };

// One colour per side road, used for its signs, edges and gates.
export const ROUTE_COLORS = { bonus: 0xdcc27a, left: 0x74bfae, right: 0xcf8a62 };

// One colour per fun item.
export const TOY_COLORS = { magnet: 0xcf6070, bubble: 0x9cc9d8, giant: 0xa884c8, party: 0xdcc27a, gift: 0x7fb88e };

// The world curves away from the camera, applied in view space.
export const BEND = 'mvPosition.xy += uBend * mvPosition.z * mvPosition.z;';

/**
 * Standard material that uses vertex colours, curves with the world, glows by
 * `glow` (vertex colours above 1 bloom) and can have a rim light or a swimming motion.
 * With `road` it follows the road up walls and through turns.
 */
export function worldMaterial({ glow = 0.12, rim = 0, rimColor = 0xffffff, wave = null, road = false, ...params } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, ...params });
  const uniforms = {
    uBend: shared.uBend,
    uTime: shared.uTime,
    ...(road && { uPath: shared.uPath, uRoll: shared.uRoll }),
    uGlow: { value: glow },
    uRim: { value: new THREE.Color(rimColor).multiplyScalar(rim) },
    uWave: { value: wave ? new THREE.Vector4(...wave) : new THREE.Vector4() },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `uniform vec2 uBend; uniform float uTime; uniform vec4 uWave; ${road ? ON_PATH : ''}\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (uWave.x > 0.0) {
          float along = smoothstep(uWave.z, uWave.w, position.z);
          float ph = position.z * uWave.y - uTime * 2.2;
          transformed.y += sin(ph) * uWave.x * along;
          transformed.x += cos(ph * 0.7) * uWave.x * 0.8 * along;
        }`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${road ? PLACE_ON_PATH : ''}\n${BEND}\ngl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = `uniform float uGlow; uniform vec3 uRim;\n${sh.fragmentShader}`
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uGlow;
        totalEmissiveRadiance += uRim * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);`);
  };
  mat.customProgramCacheKey = () => (road ? 'ohrun-road' : 'ohrun-world');
  return mat;
}

const tmpColor = new THREE.Color();

/** Place a primitive and paint it. `boost` above 1 makes it glow. */
export function part(geometry, color, { at = [0, 0, 0], rot = [0, 0, 0], scale = 1, boost = 1 } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  const s = Array.isArray(scale) ? scale : [scale, scale, scale];
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...s),
  ));
  // Lights are held well below the level that would glare.
  tmpColor.set(color).multiplyScalar(boost > 1 ? 1 + (boost - 1) * 0.22 : boost);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tmpColor.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Merge painted parts; faceted unless `smooth`. */
export function build(parts, smooth = false) {
  const g = mergeGeometries(parts);
  if (!smooth) g.computeVertexNormals();
  return g;
}

export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function instanced(geometry, material, count) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

export function starGeometry(outer, inner, depth) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.07, bevelSegments: 1 }).translate(0, 0, -depth / 2);
}

/** Pointed crystal shard standing on y = 0. */
export function crystal(radius, height, sides = 6) {
  const body = new THREE.CylinderGeometry(radius, radius * 0.72, height * 0.72, sides, 1);
  body.translate(0, height * 0.36, 0);
  const tip = new THREE.ConeGeometry(radius, height * 0.28, sides, 1);
  tip.translate(0, height * 0.86, 0);
  const strip = (g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; };
  return mergeGeometries([strip(body), strip(tip)]);
}
