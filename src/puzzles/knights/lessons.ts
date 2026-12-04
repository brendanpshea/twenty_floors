/**
 * Practice lessons for the parley's knights and knaves game (ported from the owner's puzzle repo, web/js/tutorials/knights.js, and
 * written again for the dungeon). Each lesson is a tiny puzzle with a few lines of teaching and the answer it has. The first seven are
 * the basic course, played once before a first parley (and again from "How to play"). The others each teach one new idea and are shown
 * before the first puzzle of that type. Pure data: the view is in src/ui/parley.ts.
 *
 * Text names the people with {A}, {B} and {C}; `buildLessons` swaps in the names it is given (the game's own made-up names).
 */
import { FACTS } from './index';
import type { KnightsType } from './pack';
import { SPY_ROLES, renderTexts, solve, type Answer, type Ask, type Claim, type KnightsData, type Setup, type Statement } from './logic';

export interface KnightsLesson {
  id: string;
  title: string;
  /** The teaching, a few short sentences. */
  text: string;
  prompt: string;
  data: KnightsData;
  /** The true answer per person, then per question about the dungeon. */
  answer: Answer[];
  /** Shown once it is solved. */
  done: string;
  /** The table must be crossed off in full as well as the answer being right. */
  requireTable: boolean;
  /** A puzzle type this lesson introduces. Without it, the lesson is part of the basic course. */
  teaches?: KnightsType;
}

/** How many names `buildLessons` needs. */
export const LESSON_PEOPLE = 3;

const [A, B, C] = [0, 1, 2];
const PROMPT = 'What is each one?';

type Claimed = [number | null, Claim] | Ask;

interface Spec {
  id: string;
  title: string;
  text: string;
  people: number;
  claims: Claimed[];
  done: string;
  prompt?: string;
  requireTable?: boolean;
  teaches?: KnightsType;
  setup?: Setup;
}

const SPECS: Spec[] = [
  {
    id: 'knight',
    title: 'Knights tell the truth',
    text: 'Everyone here is a knight or a knave, and they look alike. Knights always tell the truth. You are told {A} is a knight, so what {A} says is true. Pick what each one is, then Check answer. You can ignore the table for now.',
    people: 2,
    claims: [[null, ['is', A, 'knight']], [A, ['is', B, 'knave']]],
    done: 'Right. A knight said it, so it is true.',
  },
  {
    id: 'knave',
    title: 'Knaves lie',
    text: 'Knaves always lie: everything a knave says is false. This time you are told {A} is a knave, so the truth is the opposite of what {A} says.',
    people: 2,
    claims: [[null, ['is', A, 'knave']], [A, ['is', B, 'knave']]],
    done: 'Yes. A knave said {B} is a knave, so {B} is a knight.',
  },
  {
    id: 'table',
    title: 'Crossing off rows',
    text: 'Usually nobody tells you who is who. The table lists every way it could be, one per row. Test each row against what was said. If a knight would be saying something false, or a knave something true, that row is impossible: tap it to cross it off. In the first row {A} is a knight, but the statement would be false. Cross off every impossible row, then answer.',
    people: 2,
    claims: [[A, ['count', 'eq', 2, 'knave']]],
    done: 'One row is left, and it is the answer.',
    requireTable: true,
  },
  {
    id: 'at-least',
    title: 'What a knave cannot say',
    text: 'Nobody can say "I am a knave": a knight would be lying and a knave would be telling the truth. So when a statement would be true if the speaker were a knave, the speaker is a knight. Check the rows where {A} is a knave.',
    people: 2,
    claims: [[A, ['count', 'min', 1, 'knave']]],
    done: 'If {A} were a knave the statement would be true, and a knave cannot say that.',
    requireTable: true,
  },
  {
    id: 'two-speakers',
    title: 'Two statements',
    text: 'When two speak, a row stays only if it fits both statements. A row that breaks either one is crossed off.',
    people: 2,
    claims: [[A, ['is', B, 'knave']], [B, ['count', 'eq', 2, 'knight']]],
    done: "{A}'s statement leaves two rows, and {B}'s removes one of them.",
    requireTable: true,
  },
  {
    id: 'cannot-tell',
    title: "When you can't tell",
    text: "Sometimes more than one row is left. If someone is the same in every row left, you know what they are. If they are a knight in one row and a knave in another, the honest answer is \"Can't tell\".",
    people: 2,
    claims: [[A, ['same', A, B]]],
    done: "Two rows are left. {B} is a knight in both, but {A} differs, so you can't tell what {A} is.",
    requireTable: true,
  },
  {
    id: 'three',
    title: 'Three of them',
    text: 'With three there are eight rows, and the method is the same: take one statement at a time and cross off the rows it breaks. You need not finish the table this time.',
    people: 3,
    claims: [[A, ['is', B, 'knave']], [B, ['is', C, 'knave']], [C, ['and', ['is', A, 'knave'], ['is', B, 'knave']]]],
    done: 'That is the whole method. Harder games add new ideas, and each is explained the first time you meet it.',
  },
  {
    id: 'if',
    title: 'If... then',
    text: 'An "if" statement makes one promise: when the first part is true, the second is too. It is false only when the first part is true and the second false. When the first part is false, the promise is not broken, so the statement is true.',
    people: 2,
    claims: [[A, ['if', ['is', A, 'knight'], ['is', B, 'knight']]]],
    done: 'A knave could not say it: with the first part false, the statement would be true.',
    requireTable: true,
    teaches: 'conditional',
  },
  {
    id: 'report',
    title: 'Who said what',
    text: 'Sometimes one reports what another said. If the reporter is a knight, it was really said, so it must be something that person could say. If the reporter is a knave, the report is a lie: it was never said, and it tells you nothing.',
    people: 3,
    claims: [[B, ['said', A, ['is', A, 'knave']]], [C, ['is', B, 'knave']]],
    done: 'Nobody can say "I am a knave", so the report is a lie. {A} never spoke, so nothing is known about {A}.',
    teaches: 'report',
  },
  {
    id: 'spy',
    title: 'The spy',
    text: 'Some games add a spy, who may lie or tell the truth, so a spy can say anything. Then there is exactly one knight, one knave and one spy, and the table has a row for each way round.',
    people: 3,
    claims: [[A, ['is', B, 'spy']], [B, ['is', B, 'knave']]],
    done: "Only a spy can claim to be the knave. That makes {A}'s statement true, so {A} is the knight.",
    prompt: 'One is a knight, one a knave and one a spy. Who is who?',
    teaches: 'spy',
    setup: { roles: SPY_ROLES, distinct: true },
  },
  {
    id: 'fact',
    title: 'Questions about the dungeon',
    text: 'Some games ask about the dungeon too. The table gets a column for it, so each row is a whole picture: what {A} is, and whether the key is in the chest. "If and only if" means both parts are true or both are false. You can sometimes answer the question without knowing who you are talking to.',
    people: 1,
    claims: [[A, ['iff', ['is', A, 'knight'], ['is', 1, 'yes']]]],
    done: 'The key is in the chest either way. A knight says it truthfully, and a knave could only make it false if the key were there. What {A} is stays unknown.',
    prompt: 'Is the key in the iron chest? And what is {A}?',
    requireTable: true,
    teaches: 'fact',
    setup: { facts: [FACTS['chest'] as NonNullable<Setup['facts']>[number]] },
  },
  {
    id: 'meta',
    title: 'The visitor',
    text: 'In these games a visitor who heard everything you did asks one of them a yes-or-no question. You do not hear the answer, only whether it was enough for the visitor to work things out. For each row, decide what the answer would be (a knave answers falsely). Rows with the same answer look alike to the visitor. If the visitor knew, cross off every row whose answer is shared with another row.',
    people: 2,
    claims: [{ of: A, about: ['count', 'eq', 2, 'knight'], target: 'all', knew: true }],
    done: 'Three rows give "yes" and only one gives "no". The visitor could only have known after hearing "no". When the visitor could not tell, it works the other way: cross off the rows whose answer would have settled it.',
    requireTable: true,
    teaches: 'meta',
  },
];

const fill = (text: string, names: readonly string[]): string => text.replace(/\{([ABC])\}/g, (_, k: string) => names['ABC'.indexOf(k)] ?? k);

/** The lessons, with the given names for the people in them (at least LESSON_PEOPLE). */
export function buildLessons(names: readonly string[]): KnightsLesson[] {
  void C;
  return SPECS.map((s) => {
    const who = names.slice(0, s.people);
    const setup: Setup = s.setup ?? {};
    const raw: Statement[] = s.claims.map((c) => (Array.isArray(c) ? { by: c[0], says: c[1], text: '' } : { by: null, ask: c, text: '' }));
    const data: KnightsData = { names: who, statements: renderTexts(who, raw, setup), ...setup };
    return {
      id: s.id,
      title: s.title,
      text: fill(s.text, names),
      prompt: fill(s.prompt ?? PROMPT, names),
      data,
      answer: solve(who.length, data.statements, data) as Answer[],
      done: fill(s.done, names),
      requireTable: s.requireTable === true,
      ...(s.teaches ? { teaches: s.teaches } : {}),
    };
  });
}

/** The basic course: the lessons that teach no particular type. */
export const basicCourse = (lessons: readonly KnightsLesson[]): KnightsLesson[] => lessons.filter((l) => !l.teaches);

/** The lesson that introduces a puzzle type, if it has one. */
export const lessonFor = (lessons: readonly KnightsLesson[], type: string): KnightsLesson | undefined => lessons.find((l) => l.teaches === type);
