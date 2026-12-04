// Knights and knaves logic (ported from the owner's puzzle repo, web/js/kinds/knights-logic.js, with types added).
//
// A world gives every islander a role: ['knight', 'knave'] means the first is a knight and the second a knave. A claim is a small tree
// (see `Claim`). A statement is { by, says, text }: islander `by` makes the claim `says`; by === null is a fact from the narrator, which is
// always true. A statement may instead be a question put by a visitor: { by: null, ask, text }. The visitor, who has heard every ordinary
// statement, asks islander `of` whether the claim `about` is true and gets a yes or no that the player is not told. `knew` says whether the
// visitor could then tell `target` (a world slot, or 'all'). These come after the ordinary statements, in the order they were asked.
//
// A setup is { roles, distinct, facts }. roles defaults to knight and knave; a third role, spy, may say anything. distinct means no two
// islanders share a role. facts are yes/no questions about the island: each adds a slot to the world after the islanders, holding
// 'yes' or 'no', and ['is', n + k, 'yes'] is the claim that fact k holds (n = number of islanders).

export type Role = 'knight' | 'knave' | 'spy';
export type Slot = Role | 'yes' | 'no';
export type World = Slot[];

export type Claim =
  | ['is', number, Slot]
  | ['same', number, number]
  | ['diff', number, number]
  | ['count', 'eq' | 'min' | 'max', number, Role]
  | ['and', Claim, Claim]
  | ['or', Claim, Claim]
  | ['if', Claim, Claim]
  | ['iff', Claim, Claim]
  | ['said', number, Claim];

export interface Fact {
  label: string;
  yes: string;
  no: string;
  ask: string;
}

export interface Ask {
  of: number;
  about: Claim;
  target: number | 'all';
  knew: boolean;
}

export interface Statement {
  by: number | null;
  says?: Claim;
  ask?: Ask;
  text: string;
}

export interface Setup {
  roles?: readonly Role[];
  distinct?: boolean;
  facts?: readonly Fact[];
}

/** The data of one puzzle: islanders, what they say, and the setup. */
export interface KnightsData extends Setup {
  names: string[];
  statements: Statement[];
}

export const ROLES: readonly Role[] = ['knight', 'knave'];
export const SPY_ROLES: readonly Role[] = ['knight', 'knave', 'spy'];
export const UNKNOWN = 'unknown';
export type Answer = Slot | typeof UNKNOWN;

/** Every world for n islanders, knights first: KK, KN, NK, NN. */
export function worlds(n: number, setup: Setup = {}): World[] {
  const roles = setup.roles ?? ROLES;
  const out: World[] = [];
  const size = n + (setup.facts?.length ?? 0);
  const build = (world: World): void => {
    if (world.length === size) {
      out.push(world);
      return;
    }
    if (world.length >= n) {
      build([...world, 'yes']);
      build([...world, 'no']);
      return;
    }
    for (const role of roles) if (!setup.distinct || !world.includes(role)) build([...world, role]);
  };
  build([]);
  return out;
}

/** Is the claim true in this world? */
export function holds(claim: Claim, world: World): boolean {
  switch (claim[0]) {
    case 'is':
      return world[claim[1]] === claim[2];
    case 'same':
      return world[claim[1]] === world[claim[2]];
    case 'diff':
      return world[claim[1]] !== world[claim[2]];
    case 'count': {
      const k = world.filter((r) => r === claim[3]).length;
      return claim[1] === 'eq' ? k === claim[2] : claim[1] === 'min' ? k >= claim[2] : k <= claim[2];
    }
    case 'and':
      return holds(claim[1], world) && holds(claim[2], world);
    case 'or':
      return holds(claim[1], world) || holds(claim[2], world);
    case 'if':
      return !holds(claim[1], world) || holds(claim[2], world);
    case 'iff':
      return holds(claim[1], world) === holds(claim[2], world);
    default:
      throw new Error(`unknown claim "${String(claim[0])}"`);
  }
}

/**
 * Could the statement be made in this world? Knights say only true things, knaves only false ones, spies anything. A report ("Alice said ...")
 * from a knight means the other islander did say it, so they must have been able to; from a knave it means they did not, which rules nothing out.
 */
export function fits(statement: { by: number | null; says?: Claim }, world: World): boolean {
  const { by, says } = statement;
  if (!says) return true;
  const role: Slot = by === null ? 'knight' : (world[by] as Slot);
  if (role === 'spy') return true;
  if (says[0] === 'said') return role === 'knave' || fits({ by: says[1], says: says[2] }, world);
  return holds(says, world) === (role === 'knight');
}

/** What an islander answers when asked whether the claim is true: a knave says the opposite. */
export const answerOf = (ask: Ask, world: World): 'yes' | 'no' => (holds(ask.about, world) === (world[ask.of] === 'knight') ? 'yes' : 'no');

export interface Analysis {
  rows: World[];
  /** Per row, the index of the statement that rules it out, or -1 if it is possible. */
  broken: number[];
  /** Per row, the answer to each visitor's question in order. */
  answers: string[][];
}

/**
 * Work through the statements over every world. A visitor's question cannot be judged one row at a time: the visitor cannot tell apart the
 * rows still possible that give the same answers, so a row survives "the visitor knew" only if all of those agree on the target, and
 * survives "the visitor could not tell" only if they do not.
 */
export function analyse(n: number, statements: readonly Statement[], setup: Setup = {}): Analysis {
  const rows = worlds(n, setup);
  const broken = rows.map((w) => statements.findIndex((s) => !s.ask && !fits(s, w)));
  const answers: string[][] = rows.map(() => []);
  statements.forEach((s, k) => {
    const ask = s.ask;
    if (!ask) return;
    rows.forEach((w, i) => (answers[i] as string[]).push(answerOf(ask, w)));
    const alive = rows.map((_, i) => i).filter((i) => (broken[i] as number) < 0);
    const slots = ask.target === 'all' ? (rows[0] as World).map((_, c) => c) : [ask.target];
    const out = alive.filter((i) => {
      const group = alive.filter((j) => (answers[j] as string[]).join() === (answers[i] as string[]).join());
      const settled = slots.every((c) => group.every((j) => (rows[j] as World)[c] === (rows[i] as World)[c]));
      return settled !== ask.knew;
    });
    for (const i of out) broken[i] = k;
  });
  return { rows, broken, answers };
}

export function survivors(n: number, statements: readonly Statement[], setup: Setup): World[] {
  const { rows, broken } = analyse(n, statements, setup);
  return rows.filter((_, i) => (broken[i] as number) < 0);
}

/** What can be said of each islander, then of each fact: its value, or UNKNOWN. Null if the statements are contradictory. */
export function solve(n: number, statements: readonly Statement[], setup: Setup): Answer[] | null {
  const left = survivors(n, statements, setup);
  const first = left[0];
  if (!first) return null;
  return first.map((_, c) => (left.every((w) => w[c] === first[c]) ? (first[c] as Slot) : UNKNOWN));
}

// --- English ------------------------------------------------------------------------------

const capital = (text: string): string => (text[0] ?? '').toUpperCase() + text.slice(1);
const NUM = ['zero', 'one', 'two', 'three', 'four'];

function clause(claim: Claim, by: number | null, names: readonly string[], setup: Setup): string {
  const n = names.length;
  const us = by === null ? 'them' : 'us';
  const sub = (c: Claim, speaker: number | null = by): string => clause(c, speaker, names, setup);
  switch (claim[0]) {
    case 'is': {
      if (claim[1] >= n) return (setup.facts?.[claim[1] - n] as Fact)[claim[2] as 'yes' | 'no'];
      const a = setup.distinct ? 'the' : 'a'; // with one of each, "the spy"
      return claim[1] === by ? `I am ${a} ${claim[2]}` : `${names[claim[1]]} is ${a} ${claim[2]}`;
    }
    case 'same':
    case 'diff': {
      const [a, b] = claim[1] === by ? [claim[2], claim[1]] : [claim[1], claim[2]];
      const pair = b === by ? `${names[a]} and I` : `${names[a]} and ${names[b]}`;
      return `${pair} are ${claim[0] === 'same' ? 'the same type' : 'different types'}`;
    }
    case 'count': {
      const [, op, k, role] = claim;
      const some = k === 1 ? `is a ${role}` : `are ${role}s`;
      if (op === 'min') return `At least ${NUM[k]} of ${us} ${some}`;
      if (op === 'max') return `At most ${NUM[k]} of ${us} ${some}`;
      if (k === n) return `${n === 2 ? 'Both' : `All ${NUM[n]}`} of ${us} are ${role}s`;
      if (k === 0) return `${n === 2 ? 'Neither' : 'None'} of ${us} is a ${role}`;
      return `Exactly ${NUM[k]} of ${us} ${some}`;
    }
    case 'and':
      return `${sub(claim[1])} and ${sub(claim[2])}`;
    case 'or':
      return `${sub(claim[1])} or ${sub(claim[2])} (or both)`;
    case 'if':
      return `If ${sub(claim[1])}, then ${sub(claim[2])}`;
    case 'iff':
      return `${sub(claim[1])} if and only if ${sub(claim[2])}`;
    case 'said':
      return `${names[claim[1]]} said, ‘${capital(sub(claim[2], claim[1]))}.’`;
    default:
      throw new Error(`unknown claim "${String(claim[0])}"`);
  }
}

/** The claim as the speaker would say it ("Bob and I are the same type."). */
export function statementText(claim: Claim, by: number | null, names: readonly string[], setup: Setup = {}): string {
  const text = capital(clause(claim, by, names, setup));
  return claim[0] === 'said' ? text : `${text}.`;
}

function question(claim: Claim, of: number, names: readonly string[], setup: Setup): string {
  const n = names.length;
  switch (claim[0]) {
    case 'is':
      if (claim[1] >= n) return (setup.facts?.[claim[1] - n] as Fact).ask;
      return claim[1] === of ? `Are you a ${claim[2]}?` : `Is ${names[claim[1]]} a ${claim[2]}?`;
    case 'same':
    case 'diff': {
      const [a, b] = claim[1] === of ? [claim[2], claim[1]] : [claim[1], claim[2]];
      const pair = b === of ? `you and ${names[a]}` : `${names[a]} and ${names[b]}`;
      return `Are ${pair} ${claim[0] === 'same' ? 'the same type' : 'different types'}?`;
    }
    case 'count': {
      const [, op, k, role] = claim;
      if (op === 'eq' && k === n) return `Are ${n === 2 ? 'you both' : `all ${NUM[n]} of you`} ${role}s?`;
      const amount = `${op === 'eq' ? 'exactly' : op === 'min' ? 'at least' : 'at most'} ${NUM[k]}`;
      return k === 1 ? `Is ${amount} of you a ${role}?` : `Are ${amount} of you ${role}s?`;
    }
    default:
      throw new Error(`cannot ask about "${String(claim[0])}"`);
  }
}

/** "what Bob was", "whether there is gold on the island" */
export function targetText(ask: Ask, names: readonly string[], setup: Setup = {}): string {
  if (ask.target === 'all') return 'what each islander was';
  return ask.target < names.length ? `what ${names[ask.target]} was` : `whether ${(setup.facts?.[ask.target - names.length] as Fact).yes}`;
}

/** The sentence for a visitor's question. first: it is the first one in the puzzle. */
export function askText(ask: Ask, first: boolean, names: readonly string[], setup: Setup = {}): string {
  const who = names[ask.of];
  const outcome = !ask.knew ? 'but the visitor still could not tell' : first ? 'and the visitor then knew' : 'and now the visitor knew';
  return `${first ? 'A visitor' : 'The visitor then'} asked ${who}, ‘${question(ask.about, ask.of, names, setup)}’ ${who} answered, ${outcome} ${targetText(ask, names, setup)}.`;
}

/** "Alice is a knight and Bob is a knave" */
export function worldText(world: World, names: readonly string[], setup: Setup = {}): string {
  const parts = world.map((value, i) => (i < names.length ? `${names[i]} is a ${value}` : (setup.facts?.[i - names.length] as Fact)[value as 'yes' | 'no']));
  return parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Regenerate every statement's text from its claim tree, with the given islander names (the pack's own names are never used). */
export function renderTexts(names: readonly string[], statements: readonly Statement[], setup: Setup): Statement[] {
  let asked = 0;
  return statements.map((s) => {
    if (s.ask) return { ...s, text: askText(s.ask, asked++ === 0, names, setup) };
    return { ...s, text: statementText(s.says as Claim, s.by, names, setup) };
  });
}
