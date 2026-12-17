// Renderer, camera, post-processing, and the glue between simulation and visuals.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { spread } from '../routes.js';
import { sectionAt } from '../songs.js';
import { Course } from './course.js';
import { Dust, Sparks } from './particles.js';
import { Runner } from './runner.js';
import { World } from './worlds.js';
import { ACTION_COLORS, ROUTE_COLORS, shared } from './shared.js';

const STAR_COLOR = new THREE.Color(0xffe9a0);
const HIT_COLOR = new THREE.Color(0xff5a5a);
const at = new THREE.Vector3();
const tint = new THREE.Color();

export class Stage {
  constructor(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 0.92;
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
    this.worlds = new Map();
    this.course = new Course(this.scene);
    this.runner = new Runner(this.scene);
    this.sparks = new Sparks(this.scene);
    this.dust = new Dust(this.scene);

    // FXAA rather than multisampling: on integrated graphics MSAA tripled the frame time.
    this.composer = new EffectComposer(renderer);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0, 0.5, 0.85);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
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

  setWorld(id) {
    if (!this.worlds.has(id)) this.worlds.set(id, new World(id, this.renderer));
    const world = this.worlds.get(id);
    if (this.world === world) return;
    if (this.world) this.world.remove(this.scene);
    this.world = world;
    world.apply(this.scene);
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
      this.sparks.burst(at, tint, e.grade === 'perfect' ? 10 : 5, { speed: 4, size: 0.24 });
    } else if (e.type === 'tier') this.sparks.burst(at, this.world.accent, 20, { speed: 6, size: 0.28, life: 0.9 });
    else if (e.type === 'item') this.sparks.burst(at, tint.set(ROUTE_COLORS[e.junction.routes[0]]), 18, { speed: 5, size: 0.28, life: 0.8 });
    else if (e.type === 'hit') {
      this.sparks.burst(at, HIT_COLOR, 16, { speed: 6, size: 0.28 });
      this.shake = 1;
    }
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
    this.course.update(dt, t, sim, this.bands, center);
    this.world.update(time, distance, beat, pulse, { ...center, clear: (z) => this.roomAt(beat - z / units) });
    this.runner.update(dt, time, beat, sim, t, heading);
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
    cam.position.set(
      px * 0.55 * (1 - m * 0.6) + m * Math.sin(time * 0.15) * 1.4 + (Math.random() - 0.5) * jolt,
      4.1 - m * 0.9 + sim.heightAt(t) * 0.16 + (Math.random() - 0.5) * jolt,
      7.4 - m * 0.9,
    );
    cam.lookAt(
      px * 0.4 * (1 - m) + (ahead.x - center.x) * 0.4,
      1.75 + m * 0.5 + sim.heightAt(t) * 0.12 + (ahead.y - center.y) * 0.4,
      -9,
    );
    cam.fov = this.baseFov + this.power * 1.5;
    // In the menu the runner sits to the right of the panel (or above it on phones).
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (m > 0.002) cam.setViewOffset(w, h, w > h ? -w * 0.17 * m : 0, w > h ? 0 : h * 0.29 * m, w, h);
    else if (cam.view) cam.clearViewOffset();
    cam.updateProjectionMatrix();
    this.bloom.strength = this.glow * 0.5;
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
