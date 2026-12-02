import { describe, expect, it } from 'vitest';
import { clusterMarks, selectThreatMarks, type ClusterItem } from './offscreenMarks';

const item = (id: string, x: number, y: number, angle: number, dist: number, threat: 'normal' | 'elite' | 'boss' = 'normal'): ClusterItem => ({
  mark: { id, threat, depth: 1 },
  x,
  y,
  angle,
  dist,
});

describe('clusterMarks', () => {
  it('merges arrows close on the same edge; lead is the most threatening, members nearest first', () => {
    const c = clusterMarks([item('a', 20, 100, Math.PI, 300), item('b', 20, 130, 3.0, 200, 'elite'), item('c', 20, 150, 2.9, 250)], 44);
    expect(c).toHaveLength(1);
    expect(c[0]!.lead.mark.id).toBe('b');
    expect(c[0]!.members.map((m) => m.mark.id)).toEqual(['b', 'c', 'a']);
  });

  it('merges by direction within 20 degrees even when far apart on the border', () => {
    const c = clusterMarks([item('a', 20, 100, 0, 100), item('b', 400, 600, 0.2, 50)], 44);
    expect(c).toHaveLength(1);
    expect(c[0]!.lead.mark.id).toBe('b');
  });

  it('keeps distant, differently aimed arrows apart; boss > elite > normal, ties to the nearest', () => {
    const c = clusterMarks([item('n', 20, 100, Math.PI, 10), item('e', 400, 100, -1, 90, 'elite'), item('b', 200, 600, 1.6, 500, 'boss'), item('n2', 200, 50, -1.57, 5)], 44);
    expect(c.map((x) => x.lead.mark.id)).toEqual(['b', 'e', 'n2', 'n']);
  });

  it('caps at four arrows, dropping the least threatening / farthest', () => {
    const items = [0, 1, 2, 3, 4, 5].map((i) => item(`m${i}`, 20 + i * 100, 100 + i * 80, i * 1.0, 100 + i));
    const c = clusterMarks(items, 44);
    expect(c).toHaveLength(4);
    expect(c.map((x) => x.lead.mark.id)).toEqual(['m0', 'm1', 'm2', 'm3']);
  });
});

describe('selectThreatMarks', () => {
  const cand = (id: string, o: Partial<{ dead: boolean; hostile: boolean; visible: boolean }> = {}) => ({
    id,
    dead: false,
    hostile: true,
    visible: true,
    mark: { id, threat: 'normal' as const, depth: 1 },
    ...o,
  });
  it('keeps only living, hostile, visible creatures in the initiative order', () => {
    const out = selectThreatMarks(['hero', 'a', 'b', 'c', 'd'], [cand('a'), cand('b', { dead: true }), cand('c', { visible: false }), cand('d', { hostile: false }), cand('far')]);
    expect(out.map((m) => m.id)).toEqual(['a']);
  });
});
