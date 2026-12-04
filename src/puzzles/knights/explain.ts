// Feedback for knights and knaves: why an answer is wrong, why a row of the table is impossible, and what to look at next.
// Ported from the owner's puzzle repo (web/js/kinds/knights-explain.js). No DOM.
import { UNKNOWN, analyse, fits, solve, worldText, targetText, type Analysis, type Answer, type Ask, type Claim, type KnightsData, type World } from './logic';

const quote = (text: string): string => `"${text.replace(/\.$/, '')}"`;
const an = (role: string): string => `a ${role}`;

/** analyse() for a puzzle's data. The functions below take its result as `a`. */
export const look = (data: KnightsData): Analysis => analyse(data.names.length, data.statements, data);

interface AskDetail {
  ask: Ask;
  answer: string | undefined;
  peer: number;
}

/** For row i, ruled out by a visitor's question: the answer given there, and (when the visitor knew) another row the visitor could not have told it from. */
function askDetail(a: Analysis, data: KnightsData, i: number): AskDetail {
  const { statements } = data;
  const k = a.broken[i] as number;
  const ask = (statements[k] as { ask: Ask }).ask;
  const asked = statements.slice(0, k + 1).filter((s) => s.ask).length;
  const key = (j: number): string => (a.answers[j] as string[]).slice(0, asked).join();
  const slots = ask.target === 'all' ? (a.rows[0] as World).map((_, c) => c) : [ask.target];
  const peer = !ask.knew ? -1 : a.rows.findIndex((w, j) => ((a.broken[j] as number) < 0 || (a.broken[j] as number) >= k) && key(j) === key(i) && slots.some((c) => w[c] !== (a.rows[i] as World)[c]));
  return { ask, answer: (a.answers[i] as string[])[asked - 1], peer };
}

/** Short reason for the table: why row i is impossible, or 'Possible'. */
export function rowReason(a: Analysis, data: KnightsData, i: number): string {
  const { names, statements } = data;
  const world = a.rows[i] as World;
  const s = statements[a.broken[i] as number];
  if (!s) return 'Possible';
  if (s.ask) {
    const d = askDetail(a, data, i);
    return d.ask.knew ? `${names[d.ask.of]} would answer ${d.answer}, as in another possible row, so the visitor could not have known` : `${names[d.ask.of]} would answer ${d.answer}, and the visitor would then have known`;
  }
  if (s.by === null) return 'Goes against what you were told';
  return world[s.by] === 'knight' ? `${names[s.by]}, a knight, would be lying` : `${names[s.by]}, a knave, would be telling the truth`;
}

/** The same as a clause for a sentence, with a second row to highlight if there is one (else -1). */
function whyImpossible(a: Analysis, data: KnightsData, i: number): { peer: number; text: string } {
  const { names, statements } = data;
  const world = a.rows[i] as World;
  const s = statements[a.broken[i] as number] as (typeof statements)[number];
  if (s.ask) {
    const d = askDetail(a, data, i);
    const start = `${names[d.ask.of]} would answer "${d.answer}" to the visitor`;
    const target = targetText(d.ask, names, data);
    return d.ask.knew
      ? { peer: d.peer, text: `${start}, and so would the other highlighted row, which was also possible at that point, so the visitor could not have known ${target}` }
      : { peer: -1, text: `${start}, and every row still possible with that answer agrees, so the visitor would have known ${target}` };
  }
  let text: string;
  const says = s.says as Claim;
  if (s.by === null) text = `you were told that ${quote(s.text)}`;
  else if (says[0] === 'said') {
    // Only a knight's report can fail: the other islander could not have said it.
    const [, who, claim] = says;
    text = `${names[s.by]} would be a knight, so ${names[who]} really said it, but ${names[who]} would be ${an(world[who] as string)} and ${fits({ by: null, says: claim }, world) ? 'it would be true' : 'it would be false'}`;
  } else {
    text = world[s.by] === 'knight' ? `${names[s.by]} would be a knight, but ${quote(s.text)} would be false` : `${names[s.by]} would be a knave, but ${quote(s.text)} would be true`;
  }
  return { peer: -1, text };
}

function whyPossible(a: Analysis, data: KnightsData, i: number): string {
  const { names, statements } = data;
  const world = a.rows[i] as World;
  let asked = 0;
  const parts = statements
    .filter((s) => s.ask || s.by !== null)
    .map((s) => {
      if (s.ask) return `${names[s.ask.of]} would answer "${(a.answers[i] as string[])[asked++]}", which ${s.ask.knew ? 'settles it for the visitor' : 'leaves the visitor unsure'}`;
      const role = world[s.by as number] as string;
      return `${names[s.by as number]}, ${an(role)}, ${role === 'spy' ? 'may say anything' : role === 'knight' ? 'would be telling the truth' : 'would be lying'}`;
    });
  return parts.length ? parts.join(' and ') : 'it agrees with what you were told';
}

/** Null if the answer is right, else the text and the rows to highlight. `crossed`: rows (indexes into worlds(n)) the player crossed off. */
export function explainWrong(data: KnightsData, answer: readonly (Answer | null)[], crossed: ReadonlySet<number> = new Set()): { text: string; rows: number[] } | null {
  const { names, statements } = data;
  const a = look(data);
  const { rows } = a;
  const possible = a.broken.map((k) => k < 0);
  const truth = solve(names.length, statements, data) as Answer[];
  const wrongAt = truth.findIndex((t, c) => answer[c] !== t);
  const lost = rows.findIndex((_, i) => possible[i] && crossed.has(i));
  const marked = (i: number, why: { peer: number }): number[] => [i, why.peer].filter((r) => r >= 0);

  if (wrongAt < 0) return null;

  // A possible row crossed off is usually the cause of a wrong answer.
  if (lost >= 0) {
    return { rows: [lost], text: `You crossed off the row where ${worldText(rows[lost] as World, names, data)}, but nothing rules it out: ${whyPossible(a, data, lost)}.` };
  }

  const name = names[wrongAt];
  const fact = data.facts?.[wrongAt - names.length]; // set when the wrong entry is about the island
  const said = answer[wrongAt];
  if (truth[wrongAt] === UNKNOWN) {
    const first = rows.findIndex((_, i) => possible[i]);
    const second = rows.findIndex((w, i) => possible[i] && w[wrongAt] !== (rows[first] as World)[wrongAt]);
    const x = (rows[first] as World)[wrongAt] as string;
    const y = (rows[second] as World)[wrongAt] as string;
    const text = fact
      ? `You cannot tell whether ${fact.yes}. Both highlighted rows fit everything that was said: in one ${fact[x as 'yes' | 'no']}, and in the other ${fact[y as 'yes' | 'no']}.`
      : `You cannot tell what ${name} is. Both highlighted rows fit everything that was said, and ${name} is ${an(x)} in one and ${an(y)} in the other.`;
    return { rows: [first, second], text };
  }
  if (said === UNKNOWN || said === null || said === undefined) {
    return { rows: [], text: `You can work out ${fact ? `whether ${fact.yes}` : `what ${name} is`}. Cross off each row that cannot be, then see what the rows left have in common.` };
  }
  // Every row with that value is impossible; show one the player has not already dealt with.
  const candidates = rows.map((_, i) => i).filter((i) => (rows[i] as World)[wrongAt] === said);
  const example = candidates.find((i) => !crossed.has(i)) ?? (candidates[0] as number);
  const why = whyImpossible(a, data, example);
  return {
    rows: marked(example, why),
    text: `${fact ? `It cannot be that ${fact[said as 'yes' | 'no']}` : `${name} cannot be a ${said}`}: every row where that is so is ruled out. In the ${why.peer < 0 ? 'highlighted' : 'first highlighted'} row, ${why.text}.`,
  };
}

/** What to look at next, given the rows crossed off so far (row / statement are -1 when there is nothing to highlight). */
export function nextHint(data: KnightsData, crossed: ReadonlySet<number> = new Set()): { text: string; row: number; statement: number } {
  const { names, statements } = data;
  const { rows, broken } = look(data);
  const lost = rows.findIndex((_, i) => (broken[i] as number) < 0 && crossed.has(i));
  if (lost >= 0) return { row: lost, statement: -1, text: 'The highlighted row is still possible. Put it back.' };
  // Earlier statements first: a visitor's question depends on the rows already gone.
  const open = rows.map((_, i) => i).filter((i) => (broken[i] as number) >= 0 && !crossed.has(i));
  if (!open.length) return { row: -1, statement: -1, text: 'Every impossible row is crossed off. Look at what the rows left have in common.' };
  const row = open.reduce((best, i) => ((broken[i] as number) < (broken[best] as number) ? i : best));
  const s = statements[broken[row] as number] as (typeof statements)[number];
  let text: string;
  const says = s.says;
  if (s.ask) text = `Look at the highlighted row. What would ${names[s.ask.of]} answer there? Then see which other rows still possible give the same answer.`;
  else if (s.by === null) text = 'Compare the highlighted row with what you were told.';
  else if (says && says[0] === 'said') text = `Look at the highlighted row. ${names[s.by]} is a knight there, so ${names[says[1]]} really said it. Could ${names[says[1]]}, ${an((rows[row] as World)[says[1]] as string)} in that row, say that?`;
  else text = `Look at the highlighted row. ${names[s.by]} is a ${(rows[row] as World)[s.by] as string} there. Could a ${(rows[row] as World)[s.by] as string} say that?`;
  return { row, statement: broken[row] as number, text };
}
