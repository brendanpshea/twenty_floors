import { BoxGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import type { BodyAnimState, ProcBody } from './procBodies';

/**
 * The Spiritual Weapon (cleric spell): a plain floating blade of pale, glowing force. A tapered blade, a short crossguard, a grip and a
 * pommel, all self-lit and slightly see-through, hung in the air a little above the floor. It bobs and turns slowly while it waits, leans
 * forward when it moves, and swings through a short arc when it strikes; it fades out when the spell ends. A generic weapon shape: no
 * symbol of any faith. Nominal length about 0.9.
 */
export function buildSpiritWeapon(seed: number, tint?: number): ProcBody {
  // Each casting's blade differs a little (width, and its phase in the idle bob and turn), from the seed.
  const phase = (((seed * 2654435761) >>> 0) % 1000) / 1000 * Math.PI * 2;
  const color = tint ?? 0xbfe3ff;
  const mat = new MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false });
  const core = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  const haloMat = new MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false });
  const geos = [new BoxGeometry(0.1 + 0.02 * (phase / (Math.PI * 2)), 0.55, 0.03), new ConeGeometry(0.05, 0.16, 4), new BoxGeometry(0.3, 0.05, 0.06), new CylinderGeometry(0.03, 0.03, 0.2, 6), new SphereGeometry(0.05, 8, 6), new SphereGeometry(0.2, 10, 8)];
  const root = new Group();
  const hover = new Group();
  root.add(hover);
  // At rest the weapon hangs upright (long axis y); it leans forward (+z) on the move and swings when it strikes.
  const pivot = new Group();
  pivot.position.y = 0.55;
  hover.add(pivot);
  const blade = new Mesh(geos[0], mat);
  blade.position.y = 0.38;
  const tip = new Mesh(geos[1], mat);
  tip.position.y = 0.74;
  tip.rotation.y = Math.PI / 4;
  const guard = new Mesh(geos[2], core);
  guard.position.y = 0.08;
  const grip = new Mesh(geos[3], mat);
  grip.position.y = -0.04;
  const pommel = new Mesh(geos[4], core);
  pommel.position.y = -0.17;
  const halo = new Mesh(geos[5], haloMat);
  halo.position.y = 0.3;
  halo.scale.set(1, 2.2, 1);
  pivot.add(blade, tip, guard, grip, pommel, halo);

  const animate = (s: BodyAnimState): void => {
    const t = s.time + phase;
    hover.position.y = 0.25 + Math.sin(t * 2.2) * 0.06;
    pivot.rotation.y = t * 0.8;
    let lean = s.moving ? 0.5 : 0.1;
    let swing = 0;
    if (s.anim === 'attack') swing = Math.sin(Math.min(1, s.u) * Math.PI) * 1.5;
    if (s.anim === 'hit') lean += 0.3;
    pivot.rotation.x = lean + swing;
    const fade = s.dead ? 1 - s.deathU : 1;
    mat.opacity = 0.8 * fade;
    core.opacity = 0.9 * fade;
    haloMat.opacity = 0.18 * fade;
    root.scale.setScalar(s.dead ? 0.6 + 0.4 * fade : 1);
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  const dispose = (): void => {
    for (const g of geos) g.dispose();
    mat.dispose();
    core.dispose();
    haloMat.dispose();
  };
  return { root, materials: [], height: 1, fixedScale: true, animate, dispose };
}
