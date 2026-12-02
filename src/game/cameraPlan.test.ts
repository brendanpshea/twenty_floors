import { describe, expect, it } from 'vitest';
import type { GameEvent, GridPos } from '../core/types';
import { pushToast, TOAST_MAX } from '../ui/actionToast';
import { readTurn, turnSlice } from './cameraPlan';
import { FloorSession } from './floorSession';
import { makeHarness } from './testing/fakes';
import { testHero } from '../rules/testing/halfCasterClass';

const pos: Record<string, GridPos> = { player: { x: 10, y: 10 }, companion: { x: 12, y: 10 }, gob: { x: 14, y: 10 }, arch: { x: 25, y: 10 } };
const look = { posOf: (id: string) => pos[id] };

const atk = (attackerId: string, targetId: string): GameEvent => ({
  type: 'attackRoll', attackerId, targetId, actionName: 'Scimitar', d20: 12, dice: [12], mode: 'normal', bonus: 4, total: 16, targetAc: 14, outcome: 'hit', reaction: false,
});

describe('readTurn', () => {
  it('reads the walk, the targets and whether the hero is in it', () => {
    const turn: GameEvent[] = [
      { type: 'move', creatureId: 'gob', path: [{ x: 13, y: 10 }, { x: 12, y: 10 }, { x: 11, y: 10 }] },
      atk('gob', 'player'),
      { type: 'damage', targetId: 'player', sourceId: 'gob', amount: 5, damageType: 'slashing', modifier: 'none', crit: false, hpAfter: 3 },
    ];
    const a = readTurn('gob', turn, look);
    expect(a.path).toHaveLength(3);
    expect(a.targets).toEqual([pos.player]);
    expect(a.heroInvolved).toBe(true);
    expect(a.acts).toBe(true);
  });

  it('an attack on the companion does not involve the hero', () => {
    const a = readTurn('arch', [atk('arch', 'companion')], look);
    expect(a.heroInvolved).toBe(false);
    expect(a.targets).toEqual([pos.companion]);
  });

  it('an area spell involves the hero when the hero stands inside it', () => {
    const turn: GameEvent[] = [{ type: 'actionUsed', creatureId: 'arch', actionId: 'fireball', name: 'Fireball', point: { x: 11, y: 10 } }];
    const hit = readTurn('arch', turn, { ...look, areaCells: () => [{ x: 10, y: 10 }, { x: 11, y: 10 }] });
    expect(hit.heroInvolved).toBe(true);
    const miss = readTurn('arch', turn, { ...look, areaCells: () => [{ x: 30, y: 30 }] });
    expect(miss.heroInvolved).toBe(false);
    expect(miss.targets).toEqual([{ x: 11, y: 10 }]);
  });

  it('turnSlice stops at the turn end', () => {
    const ev: GameEvent[] = [{ type: 'turnStart', creatureId: 'gob' }, atk('gob', 'player'), { type: 'turnEnd', creatureId: 'gob' }, atk('arch', 'player')];
    expect(turnSlice(ev, 1)).toHaveLength(1);
  });
});

describe('action toasts', () => {
  it('last two seconds and stack to two', () => {
    let s = pushToast([], { text: 'a' }, 0, 0);
    s = pushToast(s, { text: 'b' }, 100, 1);
    s = pushToast(s, { text: 'c' }, 200, 2);
    expect(s.map((t) => t.text)).toEqual(['b', 'c']);
    expect(s).toHaveLength(TOAST_MAX);
    expect(pushToast(s, { text: 'd' }, 5000, 3).map((t) => t.text)).toEqual(['d']);
  });
});

// ---- playback: camera planning, waiting, and the toast fallback -------------------------------------------------------------

async function enemyTurn(opts: { follow?: boolean; onScreen?: (id: string) => boolean; moved?: boolean; reduced?: boolean; moves?: () => number } = {}) {
  const h = makeHarness({ reveal: true });
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 1, pc: testHero(1, 'fighter'), shortRestsLeft: 1 }, 1);
  await s.enter();
  const foe = s.state.monsters[0]!.creature;
  const r = h.renderer as unknown as Record<string, unknown>;
  const calls: string[] = [];
  const frames: unknown[] = [];
  r['isOnScreen'] = (id: string) => (opts.onScreen ? opts.onScreen(String(id)) : true);
  r['entityCell'] = () => ({ x: foe.pos.x, y: foe.pos.y });
  r['cameraMoves'] = opts.moves ?? (() => 0);
  r['frameAction'] = (input: unknown) => {
    frames.push(input);
    calls.push('frame');
    return { moved: opts.moved ?? false, followed: false, heroKept: true, fits: true };
  };
  r['cameraSettled'] = async () => {
    calls.push('settled');
  };
  r['flashThreatMark'] = (id: string) => calls.push(`flash:${id}`);
  if (opts.follow === false) (s.playback as unknown as { ctx: { followEnemyTurns: () => boolean } }).ctx.followEnemyTurns = () => false;
  const events: GameEvent[] = [
    { type: 'turnStart', creatureId: foe.id },
    { type: 'actionUsed', creatureId: foe.id, actionId: 'x', name: 'Scimitar', targetId: 'player' },
    atk(foe.id, 'player'),
    { type: 'damage', targetId: 'player', sourceId: foe.id, amount: 5, damageType: 'slashing', modifier: 'none', crit: false, hpAfter: 3 },
    { type: 'turnEnd', creatureId: foe.id },
  ];
  s.state.player.hp = 20;
  s.playback.beginEnemyRound(1);
  await s.playback.play(events);
  return { h, s, foe, calls, frames };
}

describe('enemy turn camera in playback', () => {
  it('plans the frame once, at the turn start, from the whole turn', async () => {
    const { frames, foe } = await enemyTurn();
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ actorId: foe.id, heroInvolved: true });
  });

  it('adds no delay when the camera does not move; waits for it before the attack when it does', async () => {
    const still = await enemyTurn({ moved: false });
    expect(still.calls).not.toContain('settled');
    const moving = await enemyTurn({ moved: true });
    expect(moving.calls.filter((c) => c === 'settled')).toHaveLength(1);
    expect(moving.calls.indexOf('frame')).toBeLessThan(moving.calls.indexOf('settled'));
  });

  it('toasts a blow that happens off screen, with the attacker portrait data, and flashes its arrow', async () => {
    const { h, foe, calls } = await enemyTurn({ onScreen: (id) => id === 'player' });
    expect(h.ui.actionToasts).toHaveLength(1);
    expect(h.ui.actionToasts[0]!.text).toMatch(/hits you for 5$/);
    expect(h.ui.actionToasts[0]).toMatchObject({ defId: foe.defId, id: foe.id });
    expect(calls).toContain(`flash:${foe.id}`);
  });

  it('shows no toast when everything is on screen', async () => {
    const { h } = await enemyTurn({ onScreen: () => true });
    expect(h.ui.actionToasts).toEqual([]);
  });

  it('with "Camera follows enemy turns" off the camera is not planned, and an off-screen blow is toasted', async () => {
    const { h, frames } = await enemyTurn({ follow: false, onScreen: (id) => id === 'player' });
    expect(frames).toEqual([]);
    expect(h.ui.actionToasts).toHaveLength(1);
  });

  it('leaves the camera alone once the player has moved it during the round', async () => {
    let n = 0;
    const { h, frames } = await (async () => {
      const r = await enemyTurn({ moves: () => n++ === 0 ? 0 : 1, onScreen: (id) => id === 'player' });
      return r;
    })();
    expect(frames).toEqual([]);
    expect(h.ui.actionToasts).toHaveLength(1);
  });

  it('plans from the events that follow when the turn starts at the end of the previous list (how the engine resolves turns)', async () => {
    const h = makeHarness({ reveal: true });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 1, pc: testHero(1, 'fighter'), shortRestsLeft: 1 }, 1);
    await s.enter();
    const foe = s.state.monsters[0]!.creature;
    const frames: unknown[] = [];
    const r = h.renderer as unknown as Record<string, unknown>;
    r['cameraMoves'] = () => 0;
    r['entityCell'] = () => ({ x: 3, y: 3 });
    r['frameAction'] = (i: unknown) => (frames.push(i), { moved: false, followed: false, heroKept: true, fits: true });
    s.playback.beginEnemyRound(1);
    await s.playback.play([{ type: 'turnEnd', creatureId: 'player' }, { type: 'turnStart', creatureId: foe.id }]);
    expect(frames).toHaveLength(0);
    await s.playback.play([atk(foe.id, 'player'), { type: 'turnEnd', creatureId: foe.id }]);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ actorId: foe.id, heroInvolved: true, start: { x: 3, y: 3 } });
  });
});
