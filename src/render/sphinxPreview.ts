import { AmbientLight, Color, DirectionalLight, Mesh, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from 'three';
import { buildSphinx } from './sphinxBody';

/** Dev page (dev/sphinx-preview.html): one procedural sphinx on a plain floor, seen from a chosen angle and pose. */
const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setSize(innerWidth, innerHeight, false);
const scene = new Scene();
scene.background = new Color(0x2a2c3a);
scene.add(new AmbientLight(0xbcc4e0, 1.6));
const sun = new DirectionalLight(0xfff0d8, 2.2);
sun.position.set(2, 4, 3);
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(10, 10), new MeshLambertMaterial({ color: 0x6a7088 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const tint = q.has('tint') ? parseInt(q.get('tint')!, 16) : undefined;
const body = buildSphinx(num('seed', 1), tint);
scene.add(body.root);
const yaw = (num('yaw', 35) * Math.PI) / 180;
const pitch = (num('pitch', 25) * Math.PI) / 180;
const dist = 3.2 / num('zoom', 1);
const cam = new PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 50);
cam.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, 0.5 + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
cam.lookAt(0, 0.5, 0);
const anim = q.get('anim') ?? 'idle';
const u = num('u', 0.5);
let t = num('t', 3.3);
let prev = performance.now();
const loop = (): void => {
  const now = performance.now();
  const dt = q.has('t') ? 0.016 : Math.min(0.05, (now - prev) / 1000);
  prev = now;
  t += dt;
  const dead = anim === 'death';
  body.animate({ time: t, dt, moving: anim === 'move', anim: anim === 'idle' || anim === 'move' ? null : anim, u, hp: 1, dead, deathU: dead ? u : 0, flash: 0 });
  renderer.render(scene, cam);
  requestAnimationFrame(loop);
};
// A frozen pose (?t=) is run for a second of settle frames first so the damped values are at rest.
if (q.has('t')) for (let i = 0; i < 90; i++) { t += 0.016; body.animate({ time: t, dt: 0.016, moving: anim === 'move', anim: anim === 'idle' || anim === 'move' ? null : anim, u, hp: 1, dead: anim === 'death', deathU: anim === 'death' ? u : 0, flash: 0 }); }
loop();
setTimeout(() => { document.title = 'ready'; }, 600);
