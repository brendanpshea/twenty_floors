import { AnimationClip, AnimationMixer, Box3, BoxGeometry, Color, ConeGeometry, Group, LoopOnce, LoopRepeat, Mesh, MeshLambertMaterial, SphereGeometry } from 'three';
import type { BufferGeometry } from 'three';
import type { Material, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AnimName, AssetManifest, CreatureType, ModelEntry, VisualPart, VisualSpec } from '../core/types';
import type { Figure } from './standins';
import { dressFur } from './furFolk';
import { buildFolk, buildRobe } from './heroFolk';
import { buildLivery } from './liveryMesh';
import { applyHeroSkin, heroRigOf } from './heroSkin';
import { buildAccessory } from './accessories';
import { LOOK_TUNING, PARTY_LOOK, addOutline, creatureLookFor, type CreatureLookSpec, outlineWanted, patchBody } from './creatureLook';
import { stripModel } from './stripComponents';
import { undeadPlanFor } from './undeadPlan';
import { applyMissing, attachUndead, isRigEye, lookSpecFor, tintRigEyes } from './undeadWear';
import { fiendPlanFor } from './fiendPlan';
import { DRAGON_TUNING, dragonPlanFor } from './dragonPlan';
import { applyMetal, applyShape, attachDragon, dragonLookSpec, hideBakedHorns } from './dragonLook';
import { applyHeadScale, attachFiend, ensureFigAttrs, fiendLookSpec, hideBaked } from './fiendLook';
import type { Outline } from './creatureLook';
import { jitterColor } from './variation';
import { applyMaterialRecipe, recipeForMonster } from './materials';
import { buildConstructParts } from './constructParts';
import type { Variation } from './variation';
import { monsterDef, pickGear, rigGearOf, slotsFor } from './monsterGear';
import type { GearRole } from './monsterGear';
import { dressHead } from './faceRig';
import { buildLifeRig } from './lifeLook';
import type { Dressed } from './faceRig';


/** The per-instance part of a figure's look (src/render/variation.ts, monsterGear.ts); absent for the hero, companions, objects and summons. */
export interface ModelLook {
  variation?: Variation | null;
  /** The role to draw auto gear for, with the id that seeds the draw. Ignored when the visual names its own accessories. */
  gearRole?: GearRole;
  seed?: string;
  /** The hero or the companion: the look that keeps them readable in the dark (PARTY_LOOK). */
  party?: 'player' | 'ally';
  /** The monster's creature type: picks the shading look (src/render/creatureLook.ts) and the outline. */
  creatureType?: CreatureType;
  /** The monster definition id and whether it is a boss or named creature: painted face, skin tone and hair draw from them. */
  defId?: string;
  unique?: boolean;
  /** A hero in a Shapechange form: a subtle lifted rim and faint glow so a dark form (the Death Knight) reads on a dark floor. */
  lift?: boolean;
}
export type ModelExtra = Pick<VisualSpec, 'headTint' | 'skin' | 'hair' | 'parts' | 'fur' | 'folk' | 'robe' | 'livery' | 'headScale' | 'hide' | 'bare' | 'accessories' | 'dress'> & { look?: ModelLook };

interface Loaded {
  scene: Object3D;
  clips: AnimationClip[];
}

/** The form look: the type's own rim, a little brighter, and a faint cool glow over the body. Subtle. */
function liftSpec(spec: CreatureLookSpec): CreatureLookSpec {
  const rim = spec.rim ?? { color: 0xc8d8ff, power: 2.4, strength: 0.4 };
  return { ...spec, rim: { ...rim, power: Math.min(rim.power, 2.1), strength: Math.max(rim.strength, 0.5) + 0.1 }, ember: spec.ember ?? { color: 0x7890c8, strength: 0.07 } };
}

const ANIMS: AnimName[] = ['idle', 'walk', 'attack', 'hit', 'death', 'cast'];

const PART_GEO = new Map<string, BufferGeometry>();
function partGeometry(shape: VisualPart['shape']): BufferGeometry {
  let g = PART_GEO.get(shape);
  if (!g) {
    // Unit shapes, a handful of triangles each; sized by mesh scale.
    g = shape === 'box' ? new BoxGeometry(1, 1, 1) : shape === 'cone' ? new ConeGeometry(1, 1, 5) : new SphereGeometry(1, 6, 4);
    PART_GEO.set(shape, g);
  }
  return g;
}

function buildPart(part: VisualPart, mat: MeshLambertMaterial, side: number): Mesh {
  const m = new Mesh(partGeometry(part.shape), mat);
  const [sx, sy, sz] = part.size;
  m.scale.set(part.shape === 'box' ? sx : sx, sy, part.shape === 'cone' ? sx : sz);
  m.position.set(part.pos[0] * side, part.pos[1], part.pos[2]);
  const r = part.rot ?? [0, 0, 0];
  // Mirrored copy: reflect the roll (z) and yaw (y) across the x axis.
  m.rotation.set(r[0], r[1] * side, r[2] * side);
  m.castShadow = true;
  return m;
}

/** The bone a part rides on: hero rigs name them 'head', 'hips', 'chest' and 'handslot.r' (loader-sanitised to 'handslotr'); goblin rigs capitalise. */
const DRESS_PART: [RegExp, 'body' | 'arms' | 'legs'][] = [
  [/_body$/i, 'body'],
  [/_arm(left|right)$/i, 'arms'],
  [/_leg(left|right)$/i, 'legs'],
];
const DRESS_GLOW = 0.09;
/** The rig's palette is mid-tone; a tint is lifted so a light colour (bronze, polished steel) still reads light. */
const DRESS_LIFT = 1.3;
/** The class colour on the rig's cape (its material is already private). */
function dyeCape(root: Object3D, cloth: number): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !/_cape$/i.test(mesh.name)) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const std = m as Material & { color?: Color; map?: unknown };
      std.map = null;
      std.color?.set(cloth);
      std.needsUpdate = true;
    }
  });
}

/** Applies a HeroDress to a hero rig's (already private) body materials. */
function applyHeroDress(root: Object3D, dress: NonNullable<ModelExtra['dress']>): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const part = DRESS_PART.find(([re]) => re.test(mesh.name))?.[1];
    const weapon = /(^1h_|^2h_|^knife|^bow_|^axe)/i.test(mesh.name);
    const shield = /shield/i.test(mesh.name);
    const tint = part ? dress[part] : undefined;
    const glow = part === 'legs' ? undefined : part || shield ? dress.glow : weapon ? dress.weaponGlow : undefined;
    if (tint === undefined && glow === undefined) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const std = m as Material & { color?: Color; emissive?: Color };
      if (tint !== undefined && dress.flat) {
        (std as Material & { map?: unknown }).map = null;
        std.color?.set(tint);
        std.needsUpdate = true;
      } else if (tint !== undefined) std.color?.multiply(new Color(tint)).multiplyScalar(DRESS_LIFT);
      if (glow !== undefined) std.emissive?.set(glow).multiplyScalar(DRESS_GLOW);
    }
  });
}

function boneFor(root: Object3D, bone: VisualPart['bone']): Object3D | undefined {
  const names = bone === 'handR' ? ['handslotr', 'handslot.r', 'Handslotr'] : bone === 'handL' ? ['handslotl', 'handslot.l', 'Handslotl'] : [bone, bone.charAt(0).toUpperCase() + bone.slice(1)];
  for (const n of names) {
    const o = root.getObjectByName(n);
    if (o) return o;
  }
  return undefined;
}

/** Loads the asset manifest and glTF models, caching per URL. Any failure yields null (use a stand-in). */
export class ModelCache {
  private manifest: AssetManifest = { models: {} };
  private manifestReady: Promise<void>;
  private loader = new GLTFLoader();
  private cache = new Map<string, Promise<Loaded | null>>();
  private disposed = false;

  constructor(manifestUrl: string) {
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.manifestReady = fetch(new URL(manifestUrl, document.baseURI).href)
      .then((r) => (r.ok ? (r.json() as Promise<AssetManifest>) : null))
      .then((m) => {
        if (m && typeof m === 'object' && m.models) this.manifest = m;
      })
      .catch(() => undefined);
  }

  /** Resolves with a model figure for the key, or null if unavailable. */
  async create(key: string, tint: number | undefined, extra?: ModelExtra): Promise<Figure | null> {
    await this.manifestReady;
    if (this.disposed) return null;
    const entry: ModelEntry | undefined = this.manifest.models[key];
    if (!entry) return null;
    const p = this.fetchEntry(key, entry);
    const loaded = await p;
    if (!loaded || this.disposed) return null;
    return this.instantiate(loaded, entry, tint, extra);
  }

  private fetchEntry(key: string, entry: ModelEntry): Promise<Loaded | null> {
    const url = new URL(entry.url, document.baseURI).href;
    let p = this.cache.get(url);
    if (!p) {
      p = this.loader
        .loadAsync(url)
        .then((gltf): Loaded => {
          // Baked-in pieces the model should not show (the imp's halo), dropped once per model key (src/render/stripComponents.ts).
          stripModel(gltf.scene, key);
          return { scene: gltf.scene, clips: gltf.animations };
        })
        .catch((err: unknown) => {
          console.warn(`[render] model "${key}" failed to load (${url}); using stand-in`, err);
          return null;
        });
      this.cache.set(url, p);
    }
    return p;
  }

  /** Warm the cache for these model keys; resolves when all are loaded or after `timeoutMs`, whichever is first (never rejects). */
  async preload(keys: string[], timeoutMs: number): Promise<void> {
    await this.manifestReady;
    if (this.disposed) return;
    const jobs: Promise<unknown>[] = [];
    for (const k of new Set(keys)) {
      const entry = this.manifest.models[k];
      if (entry) jobs.push(this.fetchEntry(k, entry));
    }
    if (jobs.length === 0) return;
    await Promise.race([Promise.all(jobs), new Promise<void>((r) => setTimeout(r, timeoutMs))]);
  }

  private instantiate(loaded: Loaded, entry: ModelEntry, tint: number | undefined, extra?: ModelExtra): Figure {
    const root = new Group();
    const inner = cloneSkinned(loaded.scene);
    inner.rotation.y = entry.rotationY ?? 0;
    const s = entry.scale ?? 1;
    // Undead variety (src/render/undeadPlan.ts): eye glow, wear, missing parts, and a silhouette per monster on the shared ghost model.
    const lookDef = extra?.look?.defId ? monsterDef(extra.look.defId) : undefined;
    const plan = lookDef ? undeadPlanFor(lookDef, extra?.look?.seed ?? lookDef.id, !!extra?.look?.unique) : null;
    const sil = plan?.silhouette;
    // Fiend variety (src/render/fiendPlan.ts): family skin, brand, horns, wings, tail and proportions.
    const fplan = lookDef ? fiendPlanFor(lookDef, extra?.look?.seed ?? lookDef.id, !!extra?.look?.unique) : null;
    // Dragon variety (src/render/dragonPlan.ts): colour family palette, age proportions, horns, frill, crest, metal sheen, breath glow.
    const dplan = lookDef ? dragonPlanFor(lookDef, extra?.look?.seed ?? lookDef.id, !!extra?.look?.unique) : null;
    const fw = (fplan?.proportion.width ?? 1) * (dplan?.shape.width ?? 1);
    inner.scale.set(s * (sil?.width ?? 1) * fw, s * (sil?.height ?? 1) * (fplan?.proportion.height ?? 1) * (dplan?.shape.height ?? 1), s * (sil?.width ?? 1) * fw);
    root.add(inner);
    const mats: Material[] = [];
    // Real models keep their own colours: only 35% of the tint is multiplied in (ghosts take more, to read as a dark wraith).
    const ghost = entry.url.includes('ghost');
    const tintColor = tint !== undefined ? new Color(1, 1, 1).lerp(new Color(tint), ghost ? 0.85 : 0.35) : null;
    let spec = creatureLookFor(extra?.look?.creatureType);
    if (!spec && extra?.look?.party && LOOK_TUNING.enabled) spec = PARTY_LOOK[extra.look.party];
    if (spec && extra?.look?.lift) spec = liftSpec(spec);
    if (spec && sil?.shimmer) spec = { ...spec, shimmer: { color: 0xc8ffd8, speed: 5, scale: 4, alpha: 0.45, glow: 0.5 } };
    const baseOpacity = sil?.opacity ?? (ghost ? 0.72 : (spec?.opacity ?? 1));
    const seeThrough = baseOpacity < 1;
    inner.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const clone = (m: Material): Material => {
        const c = m.clone();
        const cc = c as Material & { color?: Color };
        if (tintColor && cc.color) cc.color.multiply(tintColor);
        if (seeThrough) {
          c.transparent = true;
          c.opacity = baseOpacity;
          c.depthWrite = false;
        }
        mats.push(c);
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(clone) : clone(mesh.material);
    });
    // Skin tint: only a separate head mesh (e.g. Knight_Head) takes it; its material is already a private clone.
    if (extra?.headTint !== undefined) {
      const skin = new Color(extra.headTint);
      inner.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh || !/head$/i.test(mesh.name) || /helmet/i.test(mesh.name)) return;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) (m as Material & { color?: Color }).color?.multiply(skin);
      });
    }
    // Hidden rig pieces (a shield, a hat, a head to be rebuilt from parts) and bare body meshes painted flat in the scale colour.
    if (extra?.hide?.length || extra?.bare?.length) {
      const hide = (extra.hide ?? []).map((h) => h.toLowerCase());
      const bare = (extra.bare ?? []).map((h) => h.toLowerCase());
      inner.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const n = mesh.name.toLowerCase();
        // '=name' hides that exact mesh only ('=knife' leaves 'Knife_Offhand').
        if (hide.some((h) => (h.startsWith('=') ? n === h.slice(1) : n.includes(h)))) mesh.visible = false;
        else if (extra.headTint !== undefined && bare.some((h) => n.includes(h))) {
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            const std = m as Material & { color?: Color; map?: unknown; emissive?: Color };
            std.map = null;
            std.color?.set(extra.headTint);
            std.emissive?.set(extra.headTint).multiplyScalar(0.22);
            std.needsUpdate = true;
          }
        }
      });
    }
    // Hero skin tone: the rig's skin swatches repainted on a private texture (before the gear colours, which never touch them).
    const rigKey = extra?.skin !== undefined ? heroRigOf(entry.url) : undefined;
    const skinPaint = rigKey && extra?.skin !== undefined ? applyHeroSkin(inner, rigKey, extra.skin, extra.hair) : null;
    // Hero gear colours: armour tints on the torso, arms and legs, and a rarity glow on magic armour and weapon.
    if (extra?.dress) applyHeroDress(inner, extra.dress);
    if (extra?.livery) dyeCape(inner, extra.livery.cloth);
    // Per-instance colour shift on the body's own materials (already private clones); skin and fur shift more than cloth.
    const vary = extra?.look?.variation ?? null;
    if (vary) {
      inner.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const skin = /head|jaw|skull/i.test(mesh.name) || (extra?.bare ?? []).some((b) => mesh.name.toLowerCase().includes(b.toLowerCase()));
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const c = (m as Material & { color?: Color }).color;
          if (c) jitterColor(c, vary, skin);
        }
      });
    }
    // Type shading (rim, drain, glow, shimmer) on the body materials, then the dark hull outline beside each body mesh; both before gear and parts are added.
    let outline: Outline | null = null;
    let fiendBaked: { horn?: number; bone?: number; membrane?: number } = {};
    let headScaled: string | undefined;
    let shaped: string[] = [];
    const breath = { ready: { value: 1 } };
    let bakedHorns: ReturnType<typeof hideBakedHorns> = null;
    if (spec && fplan) {
      fiendBaked = hideBaked(inner, fplan);
      headScaled = applyHeadScale(inner, fplan);
      if (fplan.skin || fplan.brand) {
        if (ensureFigAttrs(inner)) spec = fiendLookSpec(spec, fplan);
        else spec = { ...spec, eyes: spec.eyes && fplan.eye !== undefined ? { ...spec.eyes, color: fplan.eye } : spec.eyes };
      }
    }
    if (spec && dplan) {
      if (dplan.horns && !dplan.nose) bakedHorns = hideBakedHorns(inner);
      // The figure frame is taken from the bind pose, before the age proportions move the bones.
      if (ensureFigAttrs(inner) && (dplan.skin || DRAGON_TUNING.glow)) spec = dragonLookSpec(spec, dplan, breath);
      shaped = applyShape(inner, dplan);
    }
    if (spec) {
      if (plan?.eye) tintRigEyes(inner, plan.eye.color);
      patchBody(inner, plan ? (lookSpecFor(spec, plan, inner) ?? spec) : spec, isRigEye);
      if (outlineWanted(spec, 'high') && !seeThrough) {
        outline = addOutline(inner);
        if (outline) mats.push(outline.material);
      }
    }
    if (dplan && spec) applyMetal(inner, dplan, extra?.look?.seed ?? lookDef!.id);
    // Constructs: a material recipe over the body (rust, stone cracks, patchwork flesh...) and coded parts (runes, stitches, rivets, a hollow helm).
    const recipeId = recipeForMonster(extra?.look?.defId);
    if (recipeId) applyMaterialRecipe(inner, recipeId, { seed: extra?.look?.seed ?? extra?.look?.defId });
    const cparts = buildConstructParts(extra?.look?.defId, inner);
    if (cparts) mats.push(...cparts.materials);
    // Kit-bashed parts ride on bones so they follow the animation; they flash and fade with the body.
    if (extra?.parts?.length) {
      for (const part of extra.parts) {
        // Hero rigs name the bones 'head' and 'hips'; the goblin rigs 'Head' and 'Hips'.
        const bone = boneFor(inner, part.bone);
        if (!bone) continue;
        const mat = new MeshLambertMaterial({ color: part.color });
        if (part.glow) mat.emissive = new Color(part.color).multiplyScalar(part.glow);
        mats.push(mat);
        for (const sx of part.mirror ? [1, -1] : [1]) bone.add(buildPart(part, mat, sx));
      }
    }
    let gearIds: string[] = [];
    // Coded gear (hats, patches, weapons) rides on the same bones; it is disposed with the figure.
    const gear: { dispose(): void }[] = cparts ? [cparts] : [];
    const wear = [...(extra?.accessories ?? [])];
    // Role gear: only without explicit accessories, only on a rig with the bones, only in slots the model leaves free.
    if (!wear.length && extra?.look?.gearRole && extra.look.seed) {
      const names: string[] = [];
      inner.traverse((o) => {
        if ((o as Mesh).isMesh) names.push(o.name);
      });
      const rig = rigGearOf(names);
      const has = (b: VisualPart['bone']): boolean => !!boneFor(inner, b);
      const slots = slotsFor({ head: has('head'), chest: has('chest'), hips: has('hips'), handR: has('handR'), handL: has('handL') }, rig);
      const picked = pickGear(extra.look.gearRole, extra.look.seed, slots);
      for (const id of picked) {
        // A held weapon replaces the model's own.
        if (id === 'staff' || id === 'spiked_club' || id === 'axe') {
          inner.traverse((o) => {
            if ((o as Mesh).isMesh && rig.weapons.includes(o.name)) o.visible = false;
          });
        }
        wear.push(id);
      }
      gearIds = picked;
    }
    for (const id of wear) {
      const acc = buildAccessory(id);
      const bone = acc && boneFor(inner, acc.bone);
      if (!acc || !bone) {
        acc?.dispose();
        continue;
      }
      bone.add(acc.object);
      mats.push(...acc.materials);
      gear.push(acc);
    }
    // Painted face, natural skin tone and coded hair (humanoid heads only; src/render/faceRig.ts).
    let dressed: Dressed | undefined;
    const faceDef = extra?.look?.defId ? monsterDef(extra.look.defId) : undefined;
    if (faceDef && extra?.look?.seed && !extra.fur) {
      const headSlot = wear.some((w) => /^(hood|helm|plume_helm|circlet|tricorne|tricorne_captain|bandana)$/.test(w));
      dressed = dressHead({ url: entry.url, inner, id: extra.look.seed, def: faceDef, visual: extra, unique: !!extra.look.unique, headGear: headSlot });
      mats.push(...dressed.materials);
    }
    // Undead extras: a hidden jaw or arm, wear pieces, eye spheres, cowl and trailing wisps.
    let undeadBuilt: ReturnType<typeof attachUndead> | undefined;
    let strip: string | undefined;
    if (plan && spec) {
      strip = applyMissing(inner, plan).bone?.name;
    }
    // No clip of the hero rigs scales a bone, so the head keeps the size set here.
    if (extra?.headScale !== undefined) boneFor(inner, 'head')?.scale.multiplyScalar(extra.headScale);
    // Species and face of a hero, and a caster's robe: meshes riding on the bones, shaded and outlined like the body.
    const wearMeshes = (built: { material: Material; dispose(): void }, meshes: readonly (readonly [Mesh | undefined, VisualPart['bone']])[]): void => {
      const hulls: Outline[] = [];
      // The meshes share one material: shade it once (twice injects the same code again and draws black).
      let shadedOnce = false;
      for (const [mesh, name] of meshes) {
        const bone = mesh && boneFor(inner, name);
        if (!mesh || !bone) continue;
        const holder = new Group();
        holder.add(mesh);
        if (spec && !shadedOnce) patchBody(holder, spec);
        shadedOnce = true;
        const hull = outlineWanted(spec, 'high') ? addOutline(holder) : null;
        if (hull) {
          hulls.push(hull);
          mats.push(hull.material);
        }
        bone.add(holder);
      }
      mats.push(built.material);
      gear.push({
        dispose() {
          for (const h of hulls) h.release();
          built.dispose();
        },
      });
    };
    if (extra?.folk) {
      const folk = buildFolk(extra.folk);
      wearMeshes(folk, [[folk.head, 'head'], [folk.hips, 'hips']]);
    }
    if (extra?.livery) {
      const l = buildLivery(extra.livery);
      wearMeshes(l, [[l.head, 'head'], [l.chest, 'chest'], [l.hips, 'hips'], [l.handL, 'handL']]);
    }
    if (extra?.robe) {
      const robe = buildRobe(extra.robe);
      wearMeshes(robe, [[robe.hips, 'hips'], [robe.chest, 'chest']]);
    }
    let fiendBuilt: ReturnType<typeof attachFiend> | undefined;
    let dragonBuilt: ReturnType<typeof attachDragon> | undefined;
    if (extra?.fur) {
      const before = mats.length;
      dressFur(inner, extra.fur, mats);
      if (vary) for (const m of mats.slice(before)) if ((m as Material & { color?: Color }).color) jitterColor((m as Material & { color: Color }).color, vary, true);
    }
    root.updateMatrixWorld(true);
    const height = Math.max(0.3, new Box3().setFromObject(root).max.y);
    const mixer = new AnimationMixer(inner);
    const actions: Figure['actions'] = {};
    for (const a of ANIMS) {
      const name = entry.animations?.[a];
      if (!name) continue;
      let clip = AnimationClip.findByName(loaded.clips, name);
      if (!clip) continue;
      // A forearm scaled away for a missing limb must not be scaled back by the clip.
      const stripNames = [strip, headScaled, ...shaped].filter((n): n is string => !!n);
      if (stripNames.length) {
        clip = clip.clone();
        clip.tracks = clip.tracks.filter((t) => !(stripNames.some((n) => t.name.startsWith(`${n}.`)) && t.name.endsWith('.scale')));
      }
      const act = mixer.clipAction(clip);
      if (a === 'idle' || a === 'walk') {
        act.setLoop(LoopRepeat, Infinity);
        // Groups should not sway in step: loops of this figure run a touch faster or slower (attacks and deaths keep their speed).
        if (vary) act.setEffectiveTimeScale(vary.rate);
      }
      else {
        act.setLoop(LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      actions[a] = act;
    }
    // Wear and trails are placed against the idle pose (the rest pose of some rigs has the hips on the floor), then the clips are released.
    if ((plan || fplan || dplan) && spec) {
      actions.idle?.play();
      mixer.update(0);
      inner.updateMatrixWorld(true);
      if (plan) {
        undeadBuilt = attachUndead(inner, plan, extra?.look?.seed ?? lookDef!.id, lookDef!.id);
        mats.push(...undeadBuilt.materials);
      }
      if (fplan && (fplan.horns || fplan.wings || fplan.tail || fplan.beard || fplan.spines)) {
        fiendBuilt = attachFiend(inner, fplan, extra?.look?.seed ?? lookDef!.id, fiendBaked);
        mats.push(...fiendBuilt.materials);
      }
      if (dplan && (dplan.horns || dplan.frill || dplan.crest)) {
        dragonBuilt = attachDragon(inner, dplan, extra?.look?.seed ?? lookDef!.id, bakedHorns);
        mats.push(...dragonBuilt.materials);
      }
      mixer.stopAllAction();
    }
    return {
      root,
      parts: {},
      materials: mats,
      height,
      baseOpacity,
      kind: 'model',
      loopPhase: vary?.phase,
      life: buildLifeRig(inner, loaded.clips, vary?.phase ?? 0) ?? undefined,
      gearIds,
      face: dressed?.face,
      mixer,
      actions,
      setBreath: dplan ? (ready: boolean) => void (breath.ready.value = ready ? 1 : 0) : undefined,
      dispose() {
        mixer.stopAllAction();
        mixer.uncacheRoot(inner);
        outline?.release();
        for (const m of mats) m.dispose();
        skinPaint?.dispose();
        for (const a of gear) a.dispose();
        dressed?.dispose();
        undeadBuilt?.dispose();
        fiendBuilt?.dispose();
        dragonBuilt?.dispose();
      },
    };
  }

  dispose(): void {
    this.disposed = true;
    this.cache.clear();
  }
}
