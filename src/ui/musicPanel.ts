import type { MusicPanelApi, MusicPanelState } from '../audio/music/controller';
import type { Slot } from '../audio/music/pieces';
import { button, h } from './dom';

const SLOT_LABEL: Record<Slot, string> = {
  hub: 'Title and hub',
  warrens: 'Warrens',
  crypt: 'Crypt',
  depths: 'Depths',
  sewers: 'Sewers',
  fungal: 'Fungal caverns',
  hold: 'Hold',
  library: 'Library',
  foundry: 'Foundry',
  ice: 'Ice caves',
  ruin: 'Ruins',
  hell: 'Hell',
  lair: "Dragon's lair",
  forest: 'Forest',
  marsh: 'Marsh',
  drowned: 'Drowned temple',
  peaks: 'Peaks',
  necropolis: 'Necropolis',
  boss: 'Boss fights',
  finale: 'Final fight',
};

/**
 * The music settings page: on/off, volumes, humanize, a piece per place, and the player's own MIDI files (kept in this
 * browser only). Plain buttons, selects and range inputs, so keyboard, mouse and touch all work. Rebuilds on change.
 */
export function buildMusicPanel(api: MusicPanelApi, back: () => void): HTMLElement {
  const root = h('div', 'tf-modal tf-music');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Music settings');
  let message = '';
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.mid,.midi,audio/midi,audio/x-midi';
  picker.multiple = true;
  picker.hidden = true;
  picker.setAttribute('aria-label', 'Choose MIDI files');

  const toggle = (label: string, on: boolean, set: (v: boolean) => void, key: string): HTMLElement => {
    const g = h('div', 'tf-modal-group');
    g.append(h('div', 'tf-modal-label', label));
    const seg = h('div', 'tf-seg tf-seg--wide');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', label);
    for (const v of [true, false]) {
      const active = v === on;
      const b = h('button', `tf-seg-btn${active ? ' is-active' : ''}`, v ? 'On' : 'Off');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(active));
      b.dataset['key'] = `${key}-${v ? 'on' : 'off'}`;
      b.addEventListener('click', () => {
        if (!active) set(v);
      });
      seg.append(b);
    }
    g.append(seg);
    return g;
  };
  const slider = (label: string, value: number, set: (v: number) => void, key: string): HTMLElement => {
    const g = h('div', 'tf-modal-group');
    const id = `tf-music-${key}`;
    const l = h('label', 'tf-modal-label', label);
    l.htmlFor = id;
    const r = document.createElement('input');
    r.type = 'range';
    r.id = id;
    r.min = '0';
    r.max = '100';
    r.step = '5';
    r.value = String(Math.round(value * 100));
    r.className = 'tf-music-range';
    r.dataset['key'] = key;
    r.addEventListener('input', () => set(Number(r.value) / 100));
    g.append(l, r);
    return g;
  };

  const render = (): void => {
    const s: MusicPanelState = api.state();
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset['key'] : undefined;
    root.replaceChildren();
    root.append(h('h1', 'tf-modal-title', 'Music'), h('div', 'tf-rule'));
    const np = h('div', 'tf-modal-group tf-music-now');
    np.setAttribute('role', 'status');
    np.append(h('div', 'tf-modal-label', 'Now playing'));
    const t = s.nowPlaying;
    if (t) {
      const line = h('div', 'tf-music-row');
      line.append(h('span', 'tf-music-title', `${t.title} \u2014 ${t.composer}`));
      const skip = button('tf-btn', 'Skip', () => api.next());
      skip.dataset['key'] = 'music-skip';
      skip.setAttribute('aria-label', `Skip ${t.title}`);
      line.append(skip);
      np.append(line);
      if (t.credit) np.append(h('p', 'tf-modal-text tf-music-note', t.credit));
    } else {
      np.append(h('p', 'tf-modal-text tf-music-note', 'Ambient only'));
    }
    root.append(np);
    root.append(toggle('Music', s.enabled, (v) => api.setEnabled(v), 'music'));
    if (s.tier === 'low') root.append(h('p', 'tf-modal-text tf-music-note', 'Low graphics quality keeps music off by default and uses a lighter piano. You can turn it on.'));
    root.append(slider('Music volume', s.volume, (v) => api.setVolume(v), 'music-volume'));
    root.append(slider('Sound effects volume', s.sfxVolume, (v) => api.setSfxVolume(v), 'sfx-volume'));
    root.append(toggle('Humanize (small timing and dynamics variation)', s.humanize, (v) => api.setHumanize(v), 'humanize'));
    root.append(toggle('Show track names', s.showTrackNames, (v) => api.setShowTrackNames(v), 'track-names'));

    const places = h('div', 'tf-modal-group');
    places.append(h('div', 'tf-modal-label', 'Piece for each place'));
    for (const row of s.slots) {
      const line = h('div', 'tf-music-row');
      const id = `tf-music-slot-${row.slot}`;
      const l = h('label', 'tf-music-slotname', SLOT_LABEL[row.slot] + (row.placeholder ? ' (placeholder)' : row.gap ? ' (no piece yet)' : ''));
      l.htmlFor = id;
      const sel = document.createElement('select');
      sel.id = id;
      sel.className = 'tf-music-select';
      sel.dataset['key'] = `slot-${row.slot}`;
      const opts: [string, string][] = [['auto', 'Default'], ['shuffle', 'Shuffle all'], ...s.pieces.map((p): [string, string] => [p.id, p.title])];
      for (const [v, t] of opts) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = t;
        sel.append(o);
      }
      sel.value = opts.some(([v]) => v === row.value) ? row.value : 'auto';
      sel.addEventListener('change', () => api.assign(row.slot, sel.value));
      line.append(l, sel);
      places.append(line);
    }
    root.append(places);

    const mine = h('div', 'tf-modal-group');
    mine.append(h('div', 'tf-modal-label', 'Your own MIDI files'));
    mine.append(h('p', 'tf-modal-text tf-music-note', `Kept in this browser only and never uploaded. Up to ${s.maxKB} KB each. Add one, then pick it above or tick Shuffle to mix it in.`));
    for (const p of s.pieces.filter((x) => x.custom)) {
      const line = h('div', 'tf-music-row');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = p.shuffle;
      cb.id = `tf-music-sh-${p.id.replace(/\W/g, '')}`;
      cb.dataset['key'] = `shuffle-${p.id}`;
      cb.addEventListener('change', () => api.setShuffle(p.id, cb.checked));
      const l = h('label', 'tf-music-slotname', `${p.title}`);
      l.htmlFor = cb.id;
      const rm = button('tf-btn', 'Remove', () => {
        void api.removeCustom(p.id);
      });
      rm.setAttribute('aria-label', `Remove ${p.title}`);
      line.append(cb, l, h('span', 'tf-music-hint', 'Shuffle'), rm);
      mine.append(line);
    }
    const add = button('tf-btn', 'Add MIDI file...', () => picker.click());
    add.dataset['key'] = 'add-midi';
    mine.append(add);
    if (message) {
      const m = h('p', 'tf-modal-text tf-music-msg', message);
      m.setAttribute('role', 'status');
      mine.append(m);
    }
    root.append(mine, picker);
    const done = button('tf-btn tf-btn--primary tf-btn--xl', 'Back', () => leave());
    done.dataset['key'] = 'music-back';
    root.append(done);
    const target = focused ? root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`) : null;
    (target ?? done).focus({ preventScroll: true });
  };

  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    picker.value = '';
    void (async () => {
      const msgs: string[] = [];
      for (const f of files) {
        if (f.size > s0().maxKB * 1024) {
          msgs.push(`${f.name}: over ${s0().maxKB} KB.`);
          continue;
        }
        try {
          const r = await api.addFile(f.name, await f.arrayBuffer());
          msgs.push(r.ok ? r.message : `${f.name}: ${r.message}`);
        } catch {
          msgs.push(`${f.name}: could not be read.`);
        }
      }
      message = msgs.join(' ');
      render();
    })();
  });
  const s0 = (): MusicPanelState => api.state();
  const unsub = api.subscribe(() => {
    if (document.activeElement?.classList.contains('tf-music-range')) return; // do not rebuild under a dragged slider
    render();
  });
  const leave = (): void => {
    unsub();
    back();
  };
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    leave();
  });
  render();
  return root;
}
