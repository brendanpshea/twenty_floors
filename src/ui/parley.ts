import './parley.css';
import type { ParleyOfferInfo, ParleyRequest, ParleyResult } from '../core/types';
import { UNKNOWN, ROLES, explainWrong, look, nextHint, rowReason, solve, type Answer } from '../puzzles/knights';
import { h } from './dom';
import { ensureMonsterAtlas, setMonsterPortrait } from './monsterPortraits';

/**
 * The parley (HOUSE RULE, docs/DESIGN.md "Parley"): the offer card as a foe that talks meets the hero (Fight or Play), and the knights and
 * knaves puzzle as a modal over the paused floor. One attempt: a wrong answer shows why (the worlds table with the reason for every row)
 * and the fight begins. Textual content only (textContent), no innerHTML.
 */

const capital = (w: string): string => (w[0] ?? '').toUpperCase() + w.slice(1);

/** The offer card: the foe's portrait, name, one spoken line, what is at stake, and Fight / Play. Resolves with the choice. */
export class ParleyOfferCard {
  private el: HTMLElement | null = null;
  private done: ((c: 'fight' | 'play') => void) | null = null;

  constructor(private readonly layer: HTMLElement) {}

  show(info: ParleyOfferInfo): Promise<'fight' | 'play'> {
    this.close();
    ensureMonsterAtlas(info.depth);
    const el = h('div', 'tf-bi tf-pk-offer');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `${info.name} offers a game`);
    const card = h('div', 'tf-bi-card');
    const head = h('div', 'tf-bi-head');
    const port = h('div', 'tf-bi-port');
    const mp = h('div', 'tf-mport');
    if (setMonsterPortrait(mp, info.defId, info.key, info.depth, 'target')) port.append(mp);
    else port.append(h('div', 'tf-bi-letter', info.name.charAt(0).toUpperCase()));
    const names = h('div', 'tf-bi-names');
    names.append(h('div', 'tf-bi-name', info.name));
    if (info.epithet) names.append(h('div', 'tf-bi-epithet', info.epithet));
    names.append(h('div', 'tf-bi-type', `${info.typeLabel} · offers a game`));
    head.append(port, names);
    card.append(head, h('div', 'tf-bi-line', `“${info.line}”`));
    const stakes = h('div', 'tf-pk-stakes');
    stakes.append(h('div', 'tf-pk-win', `Win: ${info.win}`), h('div', 'tf-pk-lose', `Lose: ${info.lose}`));
    card.append(stakes);
    const btns = h('div', 'tf-bi-btns');
    const fight = h('button', 'tf-btn tf-btn--small tf-bi-fight', 'Fight') as HTMLButtonElement;
    fight.type = 'button';
    const play = h('button', 'tf-btn tf-btn--small tf-btn--primary tf-pk-play', 'Play') as HTMLButtonElement;
    play.type = 'button';
    btns.append(fight, play);
    card.append(btns);
    el.append(card);
    this.layer.append(el);
    this.layer.classList.add('is-open', 'tf-pk-open');
    this.el = el;
    return new Promise<'fight' | 'play'>((resolve) => {
      const choose = (c: 'fight' | 'play'): void => {
        this.done = null;
        resolve(c);
      };
      this.done = choose;
      fight.addEventListener('click', () => choose('fight'));
      play.addEventListener('click', () => choose('play'));
      play.focus({ preventScroll: true });
    });
  }

  /** Take the card down (a quick fade). A choice not yet made becomes Fight. */
  close(): void {
    this.done?.('fight');
    this.done = null;
    const el = this.el;
    this.el = null;
    this.layer.classList.remove('is-open', 'tf-pk-open');
    if (!el) return;
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 200);
  }
}

/** The puzzle modal. `play` resolves once, with how it ended. */
export function createParleyView(root: HTMLElement): { play(req: ParleyRequest): Promise<ParleyResult> } {
  return {
    play(req) {
      return new Promise<ParleyResult>((resolve) => mount(root, req, resolve));
    },
  };
}

function mount(root: HTMLElement, req: ParleyRequest, resolve: (r: ParleyResult) => void): void {
  const { data } = req;
  const n = data.names.length;
  const analysis = look(data);
  const { rows, broken } = analysis;
  const truth = solve(n, data.statements, data) as Answer[];
  const started = performance.now();
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const roleChoices: [string, string][] = [...(data.roles ?? ROLES).map((r) => [r, capital(r)] as [string, string]), [UNKNOWN, "Can't tell"]];
  const columns = [
    ...data.names.map((name) => ({ label: name, ask: `What is ${name}?`, choices: roleChoices })),
    ...(data.facts ?? []).map((f) => ({ label: f.label, ask: f.ask, choices: [['yes', 'Yes'], ['no', 'No'], [UNKNOWN, "Can't tell"]] as [string, string][] })),
  ];
  const crossed = new Set<number>();
  const revealed = new Set<number>();
  const answer: (Answer | null)[] = columns.map(() => null);
  let marked: number[] = [];
  let hintRow = -1;
  let hintStatement = -1;
  let locked = false;
  let hints = 0;
  let finished = false;
  let verdict = false;

  const el = h('div', 'tf-pz tf-pk');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', req.title);
  const panel = h('div', 'tf-pz-panel');
  const head = h('div', 'tf-pz-head');
  const headText = h('div', 'tf-pz-headtext');
  headText.append(h('div', 'tf-pz-kicker', 'Parley'), h('h2', 'tf-pz-title', req.title), h('p', 'tf-pz-instruction', req.prompt));
  head.append(headText);
  const main = h('div', 'tf-pk-main');

  // What the islanders say.
  const says = h('ul', 'tf-pk-says');
  const statementEls = data.statements.map((s) => {
    const li = h('li');
    if (s.ask) li.append(document.createTextNode(s.text));
    else if (s.by === null) li.append(h('span', 'tf-pk-name', 'You are told: '), document.createTextNode(s.text));
    else li.append(h('span', 'tf-pk-name', data.names[s.by] ?? ''), document.createTextNode(` says: “${s.text}”`));
    says.append(li);
    return li;
  });
  const silent = data.names.filter((_, i) => !data.statements.some((s) => s.by === i || s.ask?.of === i));
  if (silent.length > 0) says.append(h('li', 'tf-pk-muted', `${silent.join(' and ')} ${silent.length > 1 ? 'say' : 'says'} nothing.`));

  // The worlds table: every possibility, one per row, a scratchpad.
  const tbody = h('tbody');
  const rowEls = rows.map((world, i) => {
    const toggle = h('button', 'tf-pk-cross') as HTMLButtonElement;
    toggle.type = 'button';
    toggle.setAttribute('aria-label', `Cross off: ${world.map((v, c) => `${columns[c]?.label ?? ''} ${v}`).join(', ')}`);
    const why = h('td', 'tf-pk-why');
    const tr = h('tr');
    const first = h('td');
    first.append(toggle);
    tr.append(first, ...world.map((role) => h('td', `tf-pk-role tf-pk-${role}`, role)), why);
    tr.dataset['row'] = String(i);
    tbody.append(tr);
    return { tr, toggle, why };
  });
  const headRow = h('tr');
  headRow.append(h('th'), ...columns.map((c) => h('th', '', c.label)), h('th', 'tf-pk-why'));
  const table = h('table', 'tf-pk-table');
  const thead = h('thead');
  thead.append(headRow);
  table.append(h('caption', '', 'Every possibility. Tap a row to cross it off.'), thead, tbody);
  const tableWrap = h('div', 'tf-pk-tablewrap');
  tableWrap.append(table);

  // The answer.
  const answers = h('div', 'tf-pk-answers');
  const choiceEls = columns.map((col, c) => {
    const group = h('div', 'tf-pk-answer');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', col.ask);
    const label = h('span', 'tf-pk-name', c === req.bossIndex ? `${col.label} (the one you face)` : col.label);
    group.append(label);
    const buttons = col.choices.map(([value, text]) => {
      const b = h('button', 'tf-pz-btn tf-pk-choice', text) as HTMLButtonElement;
      b.type = 'button';
      b.dataset['c'] = String(c);
      b.dataset['value'] = value;
      group.append(b);
      return b;
    });
    answers.append(group);
    return buttons;
  });

  const note = h('div', 'tf-pk-note');
  note.setAttribute('role', 'status');
  const actions = h('div', 'tf-pk-actions');
  const check = h('button', 'tf-pz-btn tf-pz-btn--primary', 'Check answer') as HTMLButtonElement;
  check.type = 'button';
  const hintBtn = h('button', 'tf-pz-btn', 'Hint') as HTMLButtonElement;
  hintBtn.type = 'button';
  const back = h('button', 'tf-pz-btn tf-pz-btn--danger', 'Fight instead') as HTMLButtonElement;
  back.type = 'button';
  const go = h('button', 'tf-pz-btn tf-pz-btn--primary', 'Continue') as HTMLButtonElement;
  go.type = 'button';
  go.hidden = true;
  actions.append(back, hintBtn, check, go);

  main.append(says, tableWrap, answers, note, actions);
  panel.append(head, main);
  el.append(panel);
  root.append(el);
  requestAnimationFrame(() => el.classList.add('is-in'));

  function render(): void {
    statementEls.forEach((li, i) => li.classList.toggle('is-hint', i === hintStatement));
    rowEls.forEach(({ tr, toggle, why }, i) => {
      tr.classList.toggle('is-crossed', crossed.has(i));
      tr.classList.toggle('is-hint', i === hintRow);
      tr.classList.toggle('is-marked', marked.includes(i));
      toggle.textContent = crossed.has(i) ? '✕' : '';
      toggle.setAttribute('aria-pressed', String(crossed.has(i)));
      toggle.disabled = locked;
      why.textContent = revealed.has(i) ? rowReason(analysis, data, i) : '';
    });
    choiceEls.forEach((buttons, c) =>
      buttons.forEach((b) => {
        b.setAttribute('aria-pressed', String(answer[c] === b.dataset['value']));
        b.disabled = locked;
      }),
    );
    check.disabled = locked || answer.includes(null);
    check.hidden = locked;
    hintBtn.hidden = locked;
    back.hidden = locked;
    go.hidden = !locked;
  }
  const clearMarks = (): void => {
    marked = [];
    hintRow = -1;
    hintStatement = -1;
  };
  const setNote = (text: string, tone: '' | 'good' | 'bad' = ''): void => {
    note.textContent = text;
    note.className = `tf-pk-note${tone ? ` is-${tone}` : ''}`;
  };

  function finish(solved: boolean, backedOut: boolean): void {
    if (finished) return;
    finished = true;
    window.removeEventListener('keydown', onKey, true);
    el.classList.remove('is-in');
    window.setTimeout(() => el.remove(), 200);
    previous?.focus({ preventScroll: true });
    resolve({ solved, hintsUsed: hints, seconds: Math.round((performance.now() - started) / 1000), backedOut });
  }
  /** Lock the puzzle and show the finished table with the reason for every impossible row. */
  function reveal(): void {
    locked = true;
    clearMarks();
    crossed.clear();
    rows.forEach((_, i) => {
      revealed.add(i);
      if ((broken[i] as number) >= 0) crossed.add(i);
    });
    truth.forEach((t, c) => {
      answer[c] = t;
    });
  }

  tableWrap.addEventListener('click', (e) => {
    const tr = (e.target as HTMLElement).closest('tr[data-row]') as HTMLElement | null;
    if (locked || !tr) return;
    const i = Number(tr.dataset['row']);
    if (crossed.has(i)) crossed.delete(i);
    else crossed.add(i);
    clearMarks();
    render();
  });
  answers.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button[data-value]') as HTMLElement | null;
    if (locked || !b) return;
    answer[Number(b.dataset['c'])] = b.dataset['value'] as Answer;
    clearMarks();
    render();
  });
  hintBtn.addEventListener('click', () => {
    if (locked) return;
    const hint = nextHint(data, crossed);
    hints += 1;
    marked = [];
    hintRow = hint.row;
    hintStatement = hint.statement;
    setNote(hint.text);
    render();
  });
  check.addEventListener('click', () => {
    if (locked || answer.includes(null)) return;
    const why = explainWrong(data, answer, crossed);
    if (!why) {
      verdict = true;
      reveal();
      setNote(`${req.foe} yields. You get the key, and ${req.foe} joins you for this floor.`, 'good');
      go.textContent = 'Continue';
      render();
      go.focus({ preventScroll: true });
      return;
    }
    // One attempt: show why, and the full table.
    const rowsMarked = why.rows;
    reveal();
    marked = rowsMarked;
    setNote(`${why.text} ${req.foe} attacks.`, 'bad');
    go.textContent = 'Fight';
    render();
    go.focus({ preventScroll: true });
  });
  back.addEventListener('click', () => finish(false, true));
  go.addEventListener('click', () => finish(verdict, false));
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !locked) {
      e.stopPropagation();
      finish(false, true);
    }
  };
  window.addEventListener('keydown', onKey, true);
  setNote('One try. A wrong answer ends the game.');
  render();
  check.focus({ preventScroll: true });
}
