/**
 * "How chess pieces move": the tutorial for the chess parley, ported from the owner's puzzle repo (web/js/tutorials/chess.js). Each lesson is
 * a tiny position, a few short lines of teaching and the move it asks for. The hero plays White. Pure data: the board is src/ui/chessParley.ts.
 *
 * goal: 'any' accepts every legal move, 'check' any checking move, 'mate' any checkmate; otherwise the move must be `solution[0]`.
 */
export interface ChessLesson {
  id: string;
  title: string;
  /** The teaching, a few short sentences. */
  text: string;
  prompt: string;
  fen: string;
  solution: string[];
  goal?: 'any' | 'check' | 'mate';
  /** Feedback for specific wrong moves (UCI), then for any other wrong move. */
  wrong?: Record<string, string>;
  wrongDefault?: string;
  /** Shown once it is solved. */
  done: string;
}

export const CHESS_LESSONS: ChessLesson[] = [
  {
    id: 'rook',
    title: 'The rook',
    text: 'You play White. Players take turns moving one piece. The rook (the tower) slides in straight lines, up, down or sideways, as far as it likes until something is in the way. Landing on an enemy piece captures it.',
    prompt: 'Capture the black pawn with your rook.',
    fen: 'k7/8/8/3p4/8/8/8/K2R4 w - - 0 1',
    solution: ['d1d5'],
    wrongDefault: 'Not quite. The pawn is straight above the rook. Tap the rook, then the pawn.',
    done: 'Captured! Rooks are strong on open rows and columns.',
  },
  {
    id: 'bishop',
    title: 'The bishop',
    text: 'The bishop slides diagonally, as far as it likes. It always stays on squares of one colour.',
    prompt: 'Capture the black pawn with your bishop.',
    fen: 'k7/8/6p1/8/8/3B4/8/K7 w - - 0 1',
    solution: ['d3g6'],
    wrongDefault: 'Follow the diagonal up and to the right. The pawn is three squares along it.',
    done: 'Captured! Bishops are long-range pieces on the diagonals.',
  },
  {
    id: 'queen',
    title: 'The queen',
    text: 'The queen is the strongest piece. She moves like a rook and a bishop together: straight or diagonally, any distance.',
    prompt: 'Capture the black bishop with your queen.',
    fen: 'k7/8/8/7b/8/8/8/K2Q4 w - - 0 1',
    solution: ['d1h5'],
    wrongDefault: 'The bishop is on a diagonal from your queen. Slide her up and to the right.',
    done: 'Captured! The queen reaches much of the board in one move.',
  },
  {
    id: 'knight',
    title: 'The knight',
    text: 'The knight (the horse) moves in an L: two squares one way, then one to the side. It is the only piece that can jump over others.',
    prompt: 'Capture the black pawn with your knight.',
    fen: 'k7/8/8/8/4p3/8/3N4/K7 w - - 0 1',
    solution: ['d2e4'],
    wrongDefault: 'Count the L: two squares up and one to the right lands on the pawn.',
    done: 'Captured! The knight is tricky because of that jump.',
  },
  {
    id: 'king',
    title: 'The king',
    text: 'The king moves one square in any direction. He is slow, but the whole game is about him.',
    prompt: 'Capture the black pawn with your king.',
    fen: 'k7/8/8/8/8/8/3p4/3K4 w - - 0 1',
    solution: ['d1d2'],
    wrongDefault: 'The pawn is right in front of the king. One step forward captures it.',
    done: 'Captured! Even the king can take pieces next to him.',
  },
  {
    id: 'pawn-move',
    title: 'Pawns move forward',
    text: 'Pawns move straight forward one square and never backwards. On its first move a pawn may go two squares.',
    prompt: 'Move your pawn two squares forward.',
    fen: 'k7/8/8/8/8/8/4P3/K7 w - - 0 1',
    solution: ['e2e4'],
    wrong: { e2e3: 'That is legal, but one square. This pawn has not moved yet, so it may go two.' },
    wrongDefault: 'Tap the pawn, then the square two steps in front of it.',
    done: 'Right. After its first move a pawn goes one square at a time.',
  },
  {
    id: 'pawn-capture',
    title: 'Pawns capture sideways',
    text: 'A pawn captures one square diagonally forward. It cannot capture the piece straight in front of it. That piece just blocks it.',
    prompt: 'Capture a black pawn with your pawn.',
    fen: 'k7/8/8/8/3pp3/4P3/8/K7 w - - 0 1',
    solution: ['e3d4'],
    wrongDefault: 'The pawn in front blocks yours. Capture the other one: one square diagonally forward, to the left.',
    done: 'Captured! Forward to move, diagonal to capture.',
  },
  {
    id: 'promotion',
    title: 'Promotion',
    text: 'A pawn that reaches the far end of the board is promoted. It becomes a queen, rook, bishop or knight. Nearly always you want a queen.',
    prompt: 'Move the pawn to the last row and choose a queen.',
    fen: '8/4P3/8/8/8/k7/8/K7 w - - 0 1',
    solution: ['e7e8q'],
    wrong: {
      e7e8r: 'A rook is good, but a queen does everything a rook does and more. Choose the queen.',
      e7e8b: 'A queen is far stronger than a bishop. Choose the queen.',
      e7e8n: 'A queen is far stronger than a knight. Choose the queen.',
    },
    wrongDefault: 'Push the pawn one square forward onto the last row.',
    done: 'A new queen! This is why pawns far up the board are dangerous.',
  },
  {
    id: 'values',
    title: 'What pieces are worth',
    text: 'Players count pieces in points: pawn 1, knight 3, bishop 3, rook 5, queen 9. Before you capture, check whether the piece is guarded. If it is, your piece will be captured back.',
    prompt: 'One black piece is unguarded. Capture it with your queen.',
    fen: 'k7/1p6/2n5/8/8/8/2Q3r1/K7 w - - 0 1',
    solution: ['c2g2'],
    wrong: { c2c6: 'The knight is guarded by the pawn, which would capture your queen. You would lose 9 points to win 3. Find the piece nothing guards.' },
    wrongDefault: 'Look along the row your queen is on. The black rook there has nothing guarding it.',
    done: 'A free rook, 5 points for nothing. Spotting unguarded pieces wins games.',
  },
  {
    id: 'check',
    title: 'Check',
    text: 'When a piece attacks the enemy king, that is check. The king is never captured. A player in check must get out of it at once.',
    prompt: 'Give check: attack the black king with your rook.',
    fen: '4k3/8/8/8/8/8/8/K6R w - - 0 1',
    solution: ['h1h8'],
    goal: 'check',
    wrongDefault: 'After that move nothing attacks the black king. Put the rook on the same row or column as the king.',
    done: 'Check! The king is under attack and Black must deal with it.',
  },
  {
    id: 'escape',
    title: 'Getting out of check',
    text: 'Now you are in check: the black rook attacks your king down the column. Get out by moving the king, capturing the attacker, or putting a piece in the way. The board will not allow a move that stays in check.',
    prompt: 'Move your king out of check.',
    fen: '4r2k/8/8/8/8/8/8/4K3 w - - 0 1',
    solution: ['e1d2'],
    goal: 'any',
    done: 'Safe. You could not step forward: that square is still on the rook\'s column.',
  },
  {
    id: 'mate-rook',
    title: 'Checkmate',
    text: 'If the king is in check and has no way out, that is checkmate. The game is over and you win. Here the black king is stuck behind his own pawns.',
    prompt: 'Checkmate the black king in one move.',
    fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
    solution: ['a1a8'],
    goal: 'mate',
    done: 'Checkmate! The king is attacked, cannot move, and nothing can block or capture the rook.',
  },
  {
    id: 'mate-queen',
    title: 'Checkmate with help',
    text: 'A queen next to the king is checkmate only if the king cannot capture her. She needs a friend guarding her. Your king is helping here.',
    prompt: 'Checkmate the black king in one move.',
    fen: 'k7/8/1K6/8/8/8/8/7Q w - - 0 1',
    solution: ['h1h8'],
    goal: 'mate',
    done: 'Checkmate! Your king guards the escape squares while the queen attacks.',
  },
  {
    id: 'mate-real',
    title: 'A real position',
    text: 'This is a full board a few moves into a game. Your queen and bishop both aim at the same weak square beside the black king. A guarded piece cannot be captured by the king.',
    prompt: 'Checkmate the black king in one move.',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 0 1',
    solution: ['f3f7'],
    goal: 'mate',
    done: 'Checkmate! The bishop guards the queen, so the king cannot take her. You are ready.',
  },
];

/** The first five lessons: how each piece moves. A player who has never played chess is shown these once, before the first game. */
export const MOVES_COURSE = ['rook', 'bishop', 'queen', 'knight', 'king'];
