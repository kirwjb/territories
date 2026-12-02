const { INVALID_MOVE } = require('boardgame.io/core');

const WIDTH = 40;
const HEIGHT = 15;
const NUM_CELLS = WIDTH * HEIGHT;
const WIN_SCORE = 301;
const KOMI = 18;

function rollPair() {
  return [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
}

function isLegalPlacement(grid, player, x, y, w, h) {
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > WIDTH || y + h > HEIGHT) {
    return false;
  }
  let hasOwn = false;
  for (let i = 0; i < NUM_CELLS; i++) {
    if (grid[i] === player) {
      hasOwn = true;
      break;
    }
  }
  let touchesAnchor = false;
  if (!hasOwn) {
    if (player === 1 && x === 0 && y === 0) touchesAnchor = true;
    if (player === 2 && x + w === WIDTH && y + h === HEIGHT) touchesAnchor = true;
  }
  for (let dy = 0; dy < h; dy++) {
    const cy = y + dy;
    for (let dx = 0; dx < w; dx++) {
      const cx = x + dx;
      if (grid[cy * WIDTH + cx] !== 0) {
        return false;
      }
      if (hasOwn && !touchesAnchor) {
        if (
          (cx > 0 && grid[cy * WIDTH + (cx - 1)] === player) ||
          (cx + 1 < WIDTH && grid[cy * WIDTH + (cx + 1)] === player) ||
          (cy > 0 && grid[(cy - 1) * WIDTH + cx] === player) ||
          (cy + 1 < HEIGHT && grid[(cy + 1) * WIDTH + cx] === player)
        ) {
          touchesAnchor = true;
        }
      }
    }
  }
  return touchesAnchor;
}

function captureClosedLoops(grid, player) {
  let hasP1 = false;
  let hasP2 = false;
  for (let i = 0; i < NUM_CELLS; i++) {
    if (grid[i] === 1) hasP1 = true;
    else if (grid[i] === 2) hasP2 = true;
    if (hasP1 && hasP2) break;
  }
  if (!hasP1 || !hasP2) return [];

  const opp = player === 1 ? 2 : 1;
  const visited = new Uint8Array(NUM_CELLS);
  const queue = new Int32Array(NUM_CELLS);
  const captured = [];

  for (let start = 0; start < NUM_CELLS; start++) {
    if (grid[start] !== 0 || visited[start]) continue;

    let head = 0;
    let tail = 0;
    visited[start] = 1;
    queue[tail++] = start;
    let touchesPlayer = false;
    let touchesOpp = false;

    while (head < tail) {
      const idx = queue[head++];
      const cx = idx % WIDTH;
      const cy = (idx - cx) / WIDTH;

      const neighbors = [];
      if (cx > 0) neighbors.push(idx - 1);
      if (cx + 1 < WIDTH) neighbors.push(idx + 1);
      if (cy > 0) neighbors.push(idx - WIDTH);
      if (cy + 1 < HEIGHT) neighbors.push(idx + WIDTH);

      for (let k = 0; k < neighbors.length; k++) {
        const n = neighbors[k];
        const v = grid[n];
        if (v === 0) {
          if (!visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        } else if (v === player) {
          touchesPlayer = true;
        } else if (v === opp) {
          touchesOpp = true;
        }
      }
    }

    if (touchesPlayer && !touchesOpp) {
      for (let j = 0; j < tail; j++) {
        const cell = queue[j];
        grid[cell] = player;
        captured.push(cell);
      }
    }
  }

  return captured;
}

function countScores(grid) {
  let p1 = 0;
  let p2 = KOMI;
  for (let i = 0; i < NUM_CELLS; i++) {
    if (grid[i] === 1) p1++;
    else if (grid[i] === 2) p2++;
  }
  return { p1Score: p1, p2Score: p2 };
}

const TerritoriesGame = {
  name: 'territories',
  minPlayers: 2,
  maxPlayers: 2,
  setup: () => ({
    grid: new Array(NUM_CELLS).fill(0),
    p1Score: 0,
    p2Score: KOMI,
    komi: KOMI,
    turn: 0,
    consecutivePasses: 0,
    dice: rollPair(),
    lastMove: null,
    capturedCells: [],
  }),
  turn: {
    minMoves: 1,
    maxMoves: 1,
  },
  moves: {
    placeRect: ({ G, ctx, events }, x, y, w, h) => {
      const player = ctx.currentPlayer === '0' ? 1 : 2;
      const [d1, d2] = G.dice;
      const validDims = (w === d1 && h === d2) || (w === d2 && h === d1);
      if (!validDims || !isLegalPlacement(G.grid, player, x, y, w, h)) {
        return INVALID_MOVE;
      }
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          G.grid[(y + dy) * WIDTH + (x + dx)] = player;
        }
      }
      const captured = captureClosedLoops(G.grid, player);
      const { p1Score, p2Score } = countScores(G.grid);
      G.p1Score = p1Score;
      G.p2Score = p2Score;
      G.turn += 1;
      G.consecutivePasses = 0;
      G.lastMove = { x, y, w, h, player };
      G.capturedCells = captured;
      G.dice = rollPair();
      events.endTurn();
    },
    passTurn: ({ G, events }) => {
      G.turn += 1;
      G.consecutivePasses += 1;
      G.lastMove = null;
      G.capturedCells = [];
      G.dice = rollPair();
      events.endTurn();
    },
  },
  endIf: ({ G }) => {
    if (G.p1Score >= WIN_SCORE) return { winner: '0' };
    if (G.p2Score >= WIN_SCORE) return { winner: '1' };
    let occupied = 0;
    for (let i = 0; i < NUM_CELLS; i++) {
      if (G.grid[i] !== 0) occupied++;
    }
    if (G.consecutivePasses >= 2 || occupied >= NUM_CELLS) {
      if (G.p1Score > G.p2Score) return { winner: '0' };
      if (G.p2Score > G.p1Score) return { winner: '1' };
      return { draw: true };
    }
    return undefined;
  },
};

module.exports = { TerritoriesGame };
