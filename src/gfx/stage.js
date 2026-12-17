// Renderer, camera, post-processing, and the glue between simulation and visuals.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { spread } from '../routes.js';
import { laneX } from '../rules.js';
import { sectionAt } from '../songs.js';
import { Path, within } from '../terrain.js';
import { Atmosphere } from './atmosphere.js';
import { Course } from './course.js';
import { Dust, Sparks } from './particles.js';
import { Runner } from './runner.js';
import { ToyShow } from './toys.js';
import { HitShow } from './hits.js';
import { World } from './worlds.js';
import { ACTION_COLORS, ROUTE_COLORS, TOY_COLORS, shared } from './shared.js';

const STAR_COLOR = new THREE.Color(0xffe9a0);
const HIT_COLOR = new THREE.Color(0xff5a5a);
const at = new THREE.Vector3();
const tint = new THREE.Color();
const turn = new THREE.Quaternion();
const SIDE = new THREE.Vector3(1, 0, 0);
const AHEAD = new THREE.Vector3(0, 0, 1);

// The final colour step, with the brightest tones eased down so nothing on screen glares,
// whatever the Brightness setting. Dark and middle tones are untouched.
function softOutput() {
  const pass = new OutputPass();
  pass.material.fragmentShader = pass.material.fragmentShader.replace('// color space', `
    float light = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor.rgb *= light > 0.32 ? (0.32 + (light - 0.32) * 0.4) / light : 1.0;`);
  return pass;
}

export class Stage {
  constructor(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
    this.worlds = new Map();
    this.course = new Course(this.scene);
    this.heroes = new Map();
    this.setHero('courier');
    this.toys = new ToyShow(this.scene);
    this.hits = new HitShow(this.scene);
    this.sparks = new Sparks(this.scene);
    this.dust = new Dust(this.scene);
    this.air = new Atmosphere(this.scene);
    this.brightness = 0.5; // 0-1, the player's setting
    this.tilt = 1; // 0-1, the player's setting: how far walls and corkscrews lean
    this.path = new Path();
    this.upright = new THREE.Quaternion(); // turns the runner's view of the world level again
    shared.uPath.value = this.path.samples;

    // FXAA rather than multisampling: on integrated graphics MSAA tripled the frame time.
    this.composer = new EffectComposer(renderer);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0, 0.5, 0.85);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(softOutput());
    this.composer.addPass(new FXAAPass());

    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.maxRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    this.ratio = this.maxRatio;
    this.slowFrames = 0;
    this.shake = 0;
    this.glow = 0.25; // 0-1, the player's setting: bloom, and how much lights move with the beat
    this.bands = new Float32Array(12);
    this.power = 0;
    this.menuShift = 1;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * this.ratio) / 2, (h * this.ratio) / 2); // glow is blurry anyway
    this.camera.aspect = w / h;
    // Keep the whole road in view on tall, narrow screens.
    const minHorizontal = 50;
    const vertical = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(minHorizontal / 2)) / this.camera.aspect));
    this.baseFov = Math.min(88, Math.max(58, vertical));
    const scale = (h * this.ratio) / (2 * Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2)));
    this.sparks.scale.value = scale;
    this.dust.uniforms.uScale.value = scale;
  }

  setHero(id) {
    if (this.heroGroup) this.scene.remove(this.heroGroup);
    if (!this.heroes.has(id)) {
      const group = new THREE.Group();
      this.heroes.set(id, { group, runner: new Runner(group, id) });
    }
    const { group, runner } = this.heroes.get(id);
    this.scene.add(group);
    this.heroGroup = group;
    this.runner = runner;
    if (this.world) runner.setAccent(this.world.accent);
  }

  setWorld(id) {
    if (!this.worlds.has(id)) this.worlds.set(id, new World(id, this.renderer));
    const world = this.worlds.get(id);
    if (this.world === world) return;
    if (this.world) this.world.remove(this.scene);
    this.world = world;
    world.apply(this.scene);
    this.air.setWorld(world);
    this.course.setTheme(world);
    this.runner.setAccent(world.accent);
    this.dust.uniforms.uColor.value.copy(world.accent);
  }

  setChart(chart, score, speed) {
    this.score = score;
    this.speed = speed;
    this.course.setChart(chart, score, speed);
  }

  // Simulation events become sparks and camera movement.
  react(e) {
    this.runner.worldCenter(at);
    if (e.type === 'orb') this.sparks.burst(at, STAR_COLOR, e.orb.gem ? 14 : 4, { speed: 3, size: 0.22 });
    else if (e.type === 'judge') {
      tint.set(ACTION_COLORS[e.action === 'left' || e.action === 'right' ? 'move' : e.action]);
      at.y = 0.2;
      const hex = tint.getHex();
      this.hits.hit(e.grade, hex, this.runner.root.position, e, this.calm);
      this.sparks.burst(at, tint, e.grade === 'perfect' ? 14 : 5, { speed: e.grade === 'perfect' ? 5 : 4, size: 0.24 });
    } else if (e.type === 'tier') this.sparks.burst(at, this.world.accent, 20, { speed: 6, size: 0.28, life: 0.9 });
    else if (e.type === 'item') this.sparks.burst(at, tint.set(ROUTE_COLORS[e.junction.routes[0]]), 18, { speed: 5, size: 0.28, life: 0.8 });
    else if (e.type === 'toy') {
      const jackpot = e.power === 'jackpot';
      this.sparks.burst(at, tint.set(TOY_COLORS[jackpot ? 'party' : e.power]), jackpot ? 36 : 18, { speed: jackpot ? 7 : 5, size: 0.28, life: 0.9 });
    } else if (e.type === 'smash' || e.type === 'pop') {
      const o = e.obstacle;
      if (o.type === 'wall') at.x = laneX(o.lane);
      tint.set(e.type === 'pop' ? TOY_COLORS.bubble : ACTION_COLORS[{ wall: 'move', hedge: 'jump', gate: 'slide' }[o.type]]);
      this.sparks.burst(at, tint, 14, { speed: 6, size: 0.28, life: 0.8 });
    } else if (e.type === 'hit') {
      this.sparks.burst(at, HIT_COLOR, 16, { speed: 6, size: 0.28 });
      this.shake = 1;
    }
  }

  /** Something was unlocked. */
  celebrate() {
    this.react({ type: 'judge', grade: 'perfect', action: 'jump', streak: 8, big: true });
    this.react({ type: 'tier' });
  }

  render(dt, t, sim, levels, inMenu) {
    const beat = t / this.score.spb;
    const section = sectionAt(this.score.sections, beat);
    const frac = beat - Math.floor(beat);
    const kick = section.kick === 'four' || (section.kick === 'half' && Math.floor(beat) % 2 === 0);
    // Swells in and out with no sudden flash, and is scaled by the Glow setting.
    const pulse = beat < 0 ? 0 : (0.5 + 0.5 * Math.cos(frac * Math.PI * 2)) * (kick ? 1 : 0.35) * this.glow;
    shared.uTime.value += dt;
    shared.uPulse.value = pulse;
    const time = shared.uTime.value;
    const swing = Math.min(1, dt * 2);

    // The road sways gently, following the bars of the song.
    const sway = this.calm ? 0 : Math.sin(beat * Math.PI / 32) * 0.00025;
    shared.uBend.value.set(sway, -0.0006);

    this.power += ((sim.multiplier - 1) / 3 - this.power) * swing;
    const distance = t * this.speed;
    for (let i = 0; i < levels.length; i++) this.bands[i] += (levels[i] - this.bands[i]) * Math.min(1, dt * 3.5);

    // Side roads: the runner's road is always drawn straight ahead and the rest moves.
    const units = this.speed * this.score.spb;
    const center = sim.offsetAt(t);
    const ahead = sim.offsetAt(t, 17 / units);
    const heading = (sim.offsetAt(t, 0.3).x - center.x) / (0.3 * units);
    this.path.update(sim.chart.terrain, beat, units, this.tilt * (this.calm ? 0.3 : 1));
    shared.uRoll.value = this.path.roll;
    this.upright.setFromAxisAngle(AHEAD, -this.path.roll).multiply(turn.setFromAxisAngle(SIDE, -this.path.pitch));
    this.scene.backgroundRotation.setFromQuaternion(this.upright);
    const rise = this.path.place({ x: 0, y: 0, z: -26 }).y; // how far the road ahead bends up, or down over a crest
    this.course.update(dt, t, sim, this.bands, center, this.path);
    this.world.update(time, distance, beat, pulse, { ...center, clear: (z) => this.roomAt(beat - z / units), path: this.path, upright: this.upright });
    this.air.update(dt, { time, distance, beat, level: section.level, world: this.world, shift: center, speed: this.speed, calm: this.calm, upright: this.upright.w > 0.99 });
    this.runner.update(dt, time, beat, sim, t, heading);
    this.toys.update(dt, time, beat, sim, t, this.runner, this.calm);
    this.hits.update(this.runner.root.position, this.runner.size, this.calm);
    this.dust.uniforms.uDistance.value = distance;
    if (this.power > 0.9 && Math.random() < dt * 14) {
      this.runner.worldCenter(at);
      at.y -= 0.7;
      this.sparks.burst(at, this.world.accent, 1, { speed: 1, size: 0.2, back: 9 });
    }

    this.shake *= Math.exp(-dt * 7);
    this.menuShift += ((inMenu ? 1 : 0) - this.menuShift) * Math.min(1, dt * 3);
    const jolt = this.calm ? 0 : this.shake * 0.1;
    const m = this.menuShift;
    const cam = this.camera;
    const px = sim.xAt(t);
    const steep = Math.sin(this.path.pitch); // on a wall, sit lower and look up it
    const big = this.runner.size - 1; // step back and up so a giant does not hide the road
    cam.position.set(
      px * 0.55 * (1 - m * 0.6) + m * Math.sin(time * 0.15) * 1.4 + (Math.random() - 0.5) * jolt,
      4.1 + big * 2.2 + Math.max(0, -rise) * 0.55 - Math.max(0, steep) * 0.6 - m * 0.9 + sim.heightAt(t) * 0.16 + (Math.random() - 0.5) * jolt,
      7.4 + big * 2.4 - m * 0.9,
    );
    cam.lookAt(
      px * 0.4 * (1 - m) + (ahead.x - center.x) * 0.4,
      1.75 + m * 0.5 + sim.heightAt(t) * 0.12 + (ahead.y - center.y) * 0.4 + Math.min(2.4, rise * 0.32) + Math.max(0, steep) * 0.6,
      -9,
    );
    cam.rotateZ(-0.3 * Math.sin(this.path.roll)); // not quite leaning with the runner, so a wall still looks like one
    cam.fov = this.baseFov + this.power * 1.5;
    // In the menu the runner sits to the right of the panel (or above it on phones).
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (m > 0.002) cam.setViewOffset(w, h, w > h ? -w * 0.17 * m : 0, w > h ? 0 : h * 0.29 * m, w, h);
    else if (cam.view) cam.clearViewOffset();
    cam.updateProjectionMatrix();
    this.bloom.strength = this.glow * 0.5;
    this.renderer.toneMappingExposure = 0.75 + this.brightness * 0.7;
    this.composer.render(dt);
    this.adapt(dt);
  }

  // How far the islands must stand back at this beat so open side roads run clear.
  roomAt(beat) {
    let room = 0;
    this.course.chart.junctions.forEach((j, i) => {
      const open = this.course.reveal[i];
      if (open) room = Math.max(room, spread({ from: j.from - 4, to: j.to + 4 }, beat) * open * (j.type === 'bonus' ? 15 : 10));
    });
    // Upright towers would poke through a road that runs along a wall.
    for (const s of this.course.chart.terrain) room = Math.max(room, 17 * within({ from: s.from - 5, to: s.to + 5 }, beat));
    return room;
  }

  // Lower the resolution if the device cannot keep up.
  adapt(dt) {
    if (dt > 0.2) return;
    this.slowFrames = Math.max(0, this.slowFrames + (dt > 0.021 ? 1 : -1));
    if (this.slowFrames > 70 && this.ratio > 0.6) {
      this.ratio = Math.max(0.6, this.ratio * 0.82);
      this.slowFrames = 0;
      this.resize();
    }
  }
}
