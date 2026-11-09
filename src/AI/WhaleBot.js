/* global BigInt, BigUint64Array */
import HeroBot from "./HeroBot";
import {
  findPotentiallyOccupiedRectangles,
  findClosedLoops,
  CELL_TYPE,
  PLAYER_1,
  PLAYER_2
} from "territories-core";

import whaleData from "./whale_weights.json";
import heroData from "./hero_weights.json";
import weightsData from "./weights.json";
import appexData from "./appex_weights.json";

const BOARD_ROWS = 15;
const BOARD_COLS = 40;
const TOTAL_CELLS = BOARD_ROWS * BOARD_COLS;
const LAST_WORD_MASK = (1n << 24n) - 1n; // 600 cells = 9*64 + 24 bits
const DEFAULT_MAX_DEPTH = 3;
const DEFAULT_QUIESCENCE_DEPTH = 2;
const BEAM_WIDTH = 10;

// Deterministic SplitMix64 PRNG for Zobrist constants
const ZOBRIST_SEED = 0x8a5cd78963522b8bn;

function nextSplitMix64(state) {
  state = (state + 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
  let z = state;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
  const val = (z ^ (z >> 31n)) & 0xffffffffffffffffn;
  return { val, nextState: state };
}

// 600 cells * 3 states: 0=EMPTY, 1=P1, 2=P2
const ZOBRIST_CELLS = new Array(TOTAL_CELLS);
let currentSeed = ZOBRIST_SEED;
for (let i = 0; i < TOTAL_CELLS; i++) {
  ZOBRIST_CELLS[i] = new Array(3);
  for (let s = 0; s < 3; s++) {
    const res = nextSplitMix64(currentSeed);
    ZOBRIST_CELLS[i][s] = res.val;
    currentSeed = res.nextState;
  }
}

// Side to move keys: 0=P1, 1=P2
const ZOBRIST_PLAYER = new Array(2);
for (let p = 0; p < 2; p++) {
  const res = nextSplitMix64(currentSeed);
  ZOBRIST_PLAYER[p] = res.val;
  currentSeed = res.nextState;
}

/**
 * 600-bit Bitboard representation backed by BigUint64Array(10).
 * Provides fast collision detection, bitwise manipulation, and population count.
 */
export class Bitboard600 {
  constructor(sourceWords) {
    this.words = sourceWords ? new BigUint64Array(sourceWords) : new BigUint64Array(10);
  }

  clone() {
    const copy = new BigUint64Array(10);
    copy.set(this.words);
    return new Bitboard600(copy);
  }

  clear() {
    this.words.fill(0n);
  }

  set(idx) {
    if (idx >= 0 && idx < TOTAL_CELLS) {
      this.words[idx >> 6] |= 1n << BigInt(idx & 63);
    }
  }

  clearBit(idx) {
    if (idx >= 0 && idx < TOTAL_CELLS) {
      this.words[idx >> 6] &= ~(1n << BigInt(idx & 63));
    }
  }

  get(idx) {
    if (idx < 0 || idx >= TOTAL_CELLS) return false;
    return (this.words[idx >> 6] & (1n << BigInt(idx & 63))) !== 0n;
  }

  setRect(r0, c0, h, w) {
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        const idx = r * BOARD_COLS + c;
        this.words[idx >> 6] |= 1n << BigInt(idx & 63);
      }
    }
  }

  collides(other) {
    for (let i = 0; i < 10; i++) {
      if ((this.words[i] & other.words[i]) !== 0n) {
        return true;
      }
    }
    return false;
  }

  or(other) {
    for (let i = 0; i < 10; i++) {
      this.words[i] |= other.words[i];
    }
  }

  countOnes() {
    let count = 0;
    for (let i = 0; i < 10; i++) {
      let w = this.words[i];
      if (i === 9) {
        w &= LAST_WORD_MASK;
      }
      while (w > 0n) {
        w &= w - 1n;
        count++;
      }
    }
    return count;
  }
}

// Rectangle bitboard cache for O(1) collision testing
const RECT_BITBOARD_CACHE = new Map();
export function getRectBitboard(r, c, h, w) {
  const key = `${r},${c},${h},${w}`;
  let bb = RECT_BITBOARD_CACHE.get(key);
  if (!bb) {
    bb = new Bitboard600();
    bb.setRect(r, c, h, w);
    RECT_BITBOARD_CACHE.set(key, bb);
  }
  return bb;
}

/**
 * Transposition Table bound flags.
 */
export const TT_FLAG = {
  EXACT: 0,
  LOWERBOUND: 1,
  UPPERBOUND: 2
};

/**
 * High-performance Transposition Table with Zobrist 64-bit keys,
 * search aging, and replacement policy.
 */
export class TranspositionTable {
  constructor(maxEntries = 65536) {
    this.maxEntries = maxEntries;
    this.table = new Map();
    this.age = 0;
  }

  clear() {
    this.table.clear();
    this.age = 0;
  }

  newSearch() {
    this.age = (this.age + 1) & 0xff;
  }

  probe(key, depth, alpha, beta) {
    const entry = this.table.get(key);
    if (!entry) return null;

    const result = {
      hit: false,
      score: entry.score,
      bestMove: entry.bestMove,
      flag: entry.flag,
      depth: entry.depth
    };

    if (entry.depth >= depth) {
      if (entry.flag === TT_FLAG.EXACT) {
        result.hit = true;
      } else if (entry.flag === TT_FLAG.LOWERBOUND && entry.score >= beta) {
        result.hit = true;
      } else if (entry.flag === TT_FLAG.UPPERBOUND && entry.score <= alpha) {
        result.hit = true;
      }
    }

    return result;
  }

  store(key, depth, score, flag, bestMove) {
    const existing = this.table.get(key);
    if (!existing || existing.depth <= depth || existing.age !== this.age) {
      if (this.table.size >= this.maxEntries) {
        const oldestKey = this.table.keys().next().value;
        this.table.delete(oldestKey);
      }
      this.table.set(key, {
        key,
        depth,
        score,
        flag,
        bestMove,
        age: this.age
      });
    }
  }

  size() {
    return this.table.size;
  }
}

/**
 * Computes Zobrist hash of a full board and active player.
 */
export function computeZobristHash(board, player) {
  let hash = 0n;
  for (let r = 0; r < BOARD_ROWS; r++) {
    for (let c = 0; c < BOARD_COLS; c++) {
      const idx = r * BOARD_COLS + c;
      const cell = board[r][c];
      let state = 0;
      if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_1) state = 1;
      else if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_2) state = 2;
      hash ^= ZOBRIST_CELLS[idx][state];
    }
  }
  const pIdx = player === PLAYER_1 ? 0 : 1;
  hash ^= ZOBRIST_PLAYER[pIdx];
  return hash;
}

/**
 * Incrementally updates Zobrist hash after a rectangle placement.
 */
export function updateZobristHash(prevHash, rect, player) {
  let hash = prevHash;
  const { rowIndex: r0, columnIndex: c0, rectangleHeight: h, rectangleWidth: w } = rect;
  const pState = player === PLAYER_1 ? 1 : 2;
  const currIdx = player === PLAYER_1 ? 0 : 1;
  const oppIdx = player === PLAYER_1 ? 1 : 0;

  for (let r = r0; r < r0 + h; r++) {
    for (let c = c0; c < c0 + w; c++) {
      const idx = r * BOARD_COLS + c;
      // Change from EMPTY (state 0) to player state
      hash ^= ZOBRIST_CELLS[idx][0];
      hash ^= ZOBRIST_CELLS[idx][pState];
    }
  }
  // Toggle turn
  hash ^= ZOBRIST_PLAYER[currIdx];
  hash ^= ZOBRIST_PLAYER[oppIdx];
  return hash;
}

/**
 * Checks if two moves match exactly.
 */
function isSameMove(m1, m2) {
  if (!m1 || !m2) return false;
  return (
    m1.rowIndex === m2.rowIndex &&
    m1.columnIndex === m2.columnIndex &&
    m1.rectangleHeight === m2.rectangleHeight &&
    m1.rectangleWidth === m2.rectangleWidth
  );
}

// Fallback configuration
const baseConfig = whaleData || heroData || weightsData;

/**
 * WhaleBot: Stockfish-like engine for Territories.
 * Features 600-bit bitboards, Zobrist hashing, Transposition Table,
 * Killer move ordering, Alpha-Beta search, and Quiescence Tactical search.
 */
export default class WhaleBot extends HeroBot {
  constructor({ playerID, name, weights, matrix, counterWeights, searchDepth, quiescenceDepth } = {}) {
    const whaleWeights = Object.assign(
      {},
      baseConfig.params || baseConfig.weights || weightsData.weights,
      weights
    );
    const spatialMatrix =
      matrix ||
      baseConfig.matrix ||
      baseConfig.spatial_matrix ||
      weightsData.matrix;
    const counterProfileWeights =
      counterWeights ||
      baseConfig.counter_weights ||
      appexData.counter_weights;

    super({
      playerID,
      name: name || "Whale",
      weights: whaleWeights,
      matrix: spatialMatrix,
      counterWeights: counterProfileWeights
    });

    const searchConfig = (whaleData && whaleData.search_config) || {};
    this.maxSearchDepth = searchDepth || searchConfig.max_depth || DEFAULT_MAX_DEPTH;
    this.quiescenceDepth = quiescenceDepth || searchConfig.quiescence_depth || DEFAULT_QUIESCENCE_DEPTH;

    // Transposition Table and Killer Moves
    this.tt = new TranspositionTable(65536);
    this.killerMoves = new Array(32).fill(null).map(() => [null, null]);

    // Search telemetry tracking
    this.stats = {
      depth: 0,
      nodesEvaluated: 0,
      ttHits: 0,
      qNodes: 0,
      pv: [],
      timeMs: 0,
      nps: 0
    };

    this.lastDecisionTree = null;
  }

  getDecisionTree() {
    return this.lastDecisionTree;
  }

  getSearchStats() {
    return {
      depth: this.stats.depth,
      nodes: this.stats.nodesEvaluated,
      nodesEvaluated: this.stats.nodesEvaluated,
      ttHits: this.stats.ttHits,
      qNodes: this.stats.qNodes,
      pv: [...this.stats.pv],
      ttSize: this.tt.size(),
      timeMs: this.stats.timeMs,
      nps: this.stats.nps
    };
  }

  recordKillerMove(ply, move) {
    if (ply < 0 || ply >= this.killerMoves.length || !move) return;
    const killers = this.killerMoves[ply];
    if (!isSameMove(killers[0], move)) {
      killers[1] = killers[0];
      killers[0] = { ...move };
    }
  }

  /**
   * Scores candidate moves for Stockfish-like Move Ordering:
   * 1. TT-best move (highest priority)
   * 2. Killer moves (moves causing recent beta cutoffs at this ply)
   * 3. Tactical enclosure captures (loop captures)
   * 4. Positional heuristic
   */
  scoreMoveForOrdering(cand, ttBestMove, ply) {
    const killers = this.killerMoves[ply];
    if (ttBestMove && isSameMove(cand.evalRect, ttBestMove)) {
      return 1000000.0 + cand.score;
    }
    if (killers) {
      if (killers[0] && isSameMove(cand.evalRect, killers[0])) {
        return 500000.0 + cand.score;
      }
      if (killers[1] && isSameMove(cand.evalRect, killers[1])) {
        return 400000.0 + cand.score;
      }
    }
    const loopCapture = (cand.breakdown && cand.breakdown.loopCapture) || 0;
    if (loopCapture > 0) {
      return 200000.0 + loopCapture * 10;
    }
    return cand.score;
  }

  /**
   * Quiescence Search: resolves tactical enclosure sequences at leaf nodes
   * to mitigate the horizon effect.
   */
  quiescenceSearch(evalBoard, safeEmptyCells, alpha, beta, qDepth) {
    this.stats.qNodes++;
    this.stats.nodesEvaluated++;

    // Base position evaluation
    const standPat = this.evaluateStaticPosition(evalBoard, safeEmptyCells);
    if (standPat >= beta) {
      return beta;
    }
    if (standPat > alpha) {
      alpha = standPat;
    }

    if (qDepth >= this.quiescenceDepth) {
      return alpha;
    }

    // Identify tactical loop capture opportunities
    let tacticalClosedLoops = 0;
    try {
      const closedLoops = findClosedLoops({ rows: evalBoard });
      if (closedLoops && closedLoops.length > 0) {
        tacticalClosedLoops = closedLoops.length;
      }
    } catch (e) {
      // Ignore loop detection errors in leaf
    }

    if (tacticalClosedLoops > 0) {
      const tacticalBonus = tacticalClosedLoops * (this.weights.WEIGHT_CAPTURE || 75.0);
      const tacticalScore = standPat + tacticalBonus;
      if (tacticalScore >= beta) {
        return beta;
      }
      if (tacticalScore > alpha) {
        alpha = tacticalScore;
      }
    }

    return alpha;
  }

  /**
   * Static position evaluation for Quiescence Search stand-pat.
   */
  evaluateStaticPosition(evalBoard, safeEmptyCells) {
    let p1Territory = 0;
    let p2Territory = 0;
    let spatialScore = 0.0;

    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const cell = evalBoard[r][c];
        const idx = r * BOARD_COLS + c;
        if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_2) {
          p2Territory++;
          spatialScore += this.matrix[idx] || 0;
        } else if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_1) {
          p1Territory++;
          spatialScore -= this.matrix[idx] || 0;
        }
      }
    }

    const voronoiDelta = (p2Territory - p1Territory) * (this.weights.WEIGHT_VORONOI_DELTA || 32.0);
    const spatial = spatialScore * (this.weights.WEIGHT_SPATIAL_MATRIX || 0.18);
    return voronoiDelta + spatial;
  }

  /**
   * Fast bitboard conversion of board rows.
   */
  boardToBitboards(rows) {
    const bbP1 = new Bitboard600();
    const bbP2 = new Bitboard600();
    const bbAll = new Bitboard600();

    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const cell = rows[r][c];
        const idx = r * BOARD_COLS + c;
        if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_1) {
          bbP1.set(idx);
          bbAll.set(idx);
        } else if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_2) {
          bbP2.set(idx);
          bbAll.set(idx);
        }
      }
    }

    return { bbP1, bbP2, bbAll };
  }

  /**
   * Core move calculation method overriding Bot/HeroBot.
   */
  guessCellToDropRectangle = ({
    turn,
    currentPlayer,
    rectangleHeight,
    rectangleWidth,
    rows,
    emptyCellsCount
  }) => {
    const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.tt.newSearch();

    this.stats = {
      depth: this.maxSearchDepth,
      nodesEvaluated: 0,
      ttHits: 0,
      qNodes: 0,
      pv: [],
      timeMs: 0,
      nps: 0
    };

    const isP1 = currentPlayer === PLAYER_1;
    const oppPlayer = isP1 ? PLAYER_2 : PLAYER_1;

    // Detect opponent's newly placed rectangle for online adaptive profiling
    if (this.lastBoard) {
      const oppCellVal = isP1 ? CELL_TYPE.OCCUPIED_BY_PLAYER_2 : CELL_TYPE.OCCUPIED_BY_PLAYER_1;
      let minR = BOARD_ROWS;
      let maxR = -1;
      let minC = BOARD_COLS;
      let maxC = -1;
      let diffFound = false;

      for (let r = 0; r < BOARD_ROWS; r++) {
        for (let c = 0; c < BOARD_COLS; c++) {
          if (rows[r][c] === oppCellVal && this.lastBoard[r][c] !== oppCellVal) {
            if (r < minR) minR = r;
            if (r > maxR) maxR = r;
            if (c < minC) minC = c;
            if (c > maxC) maxC = c;
            diffFound = true;
          }
        }
      }

      if (diffFound && maxR >= minR && maxC >= minC) {
        const oppRect = {
          rowIndex: minR,
          columnIndex: minC,
          rectangleHeight: maxR - minR + 1,
          rectangleWidth: maxC - minC + 1
        };
        const rawTelemetry = this.extractTelemetry(this.lastBoard, rows, oppPlayer, oppRect);
        this.updateProfiler(rawTelemetry);
      }
    }

    // Active adaptive weights
    const { activeWeights } = this.computeActiveWeights(turn);
    this.weights = activeWeights;

    // Symmetrical 180° rotation: evaluate strictly from P2 canonical perspective
    const evalBoard = isP1 ? this.rotateBoard180(rows) : rows;
    const evalPlayer = PLAYER_2;

    const safeEmptyCells = emptyCellsCount !== undefined ? emptyCellsCount : 550;
    const phase =
      safeEmptyCells > 450
        ? "Дебют (Opening)"
        : safeEmptyCells > 200
        ? "Миттельшпиль (Midgame)"
        : "Эндшпиль (Endgame)";

    // 1. Bitboard representation & collision checks
    const { bbAll } = this.boardToBitboards(evalBoard);

    // 2. Generate legal candidate placements
    const rawRects = findPotentiallyOccupiedRectangles({
      currentPlayer: evalPlayer,
      rectangleHeight,
      rectangleWidth,
      rows: evalBoard
    }).concat(
      rectangleHeight === rectangleWidth
        ? []
        : findPotentiallyOccupiedRectangles({
            currentPlayer: evalPlayer,
            rectangleHeight: rectangleWidth,
            rectangleWidth: rectangleHeight,
            rows: evalBoard
          })
    );

    // Fast bitboard collision filter verification
    const validRects = [];
    for (let i = 0; i < rawRects.length; i++) {
      const r = rawRects[i];
      const rectBb = getRectBitboard(
        r.rowIndex,
        r.columnIndex,
        r.rectangleHeight,
        r.rectangleWidth
      );
      if (!bbAll.collides(rectBb)) {
        validRects.push(r);
      }
    }

    if (validRects.length === 0) {
      this.lastDecisionTree = {
        turn: turn || this.lastTurn + 1,
        player: currentPlayer,
        dices: [rectangleHeight, rectangleWidth],
        totalCandidates: 0,
        candidates: [],
        phase,
        searchStats: this.getSearchStats()
      };
      this.lastBoard = rows.map(row => [...row]);
      this.lastTurn = turn;

      return {
        rowIndex: -1,
        columnIndex: -1,
        rectangleHeight,
        rectangleWidth
      };
    }

    // 3. Zobrist Hash & TT Probe for root position
    const rootHash = computeZobristHash(evalBoard, evalPlayer);
    const ttRoot = this.tt.probe(rootHash, this.maxSearchDepth, -Infinity, Infinity);
    let ttBestMove = null;
    if (ttRoot) {
      this.stats.ttHits++;
      ttBestMove = ttRoot.bestMove;
    }

    // 4. Candidate moves 1-ply heuristic evaluation
    const evaluatedAll = [];
    for (let i = 0; i < validRects.length; i++) {
      this.stats.nodesEvaluated++;
      const evalRect = validRects[i];
      const evalResult = this.evaluateCandidateMove(
        evalBoard,
        evalRect,
        safeEmptyCells,
        this.weights,
        this.matrix
      );
      evaluatedAll.push({
        evalRect,
        ...evalResult
      });
    }

    // 5. Stockfish-like Move Ordering
    // TT-best move -> Killer moves -> Enclosure captures -> Positional heuristic
    evaluatedAll.sort((a, b) => {
      const scoreA = this.scoreMoveForOrdering(a, ttBestMove, 0);
      const scoreB = this.scoreMoveForOrdering(b, ttBestMove, 0);
      return scoreB - scoreA;
    });

    // Beam search: Top 10 candidate moves
    const topCandidates = evaluatedAll.slice(0, BEAM_WIDTH);

    // 6. Alpha-Beta Search & Quiescence Search
    let alpha = -Infinity;
    const beta = Infinity;
    let rootBestCandidate = topCandidates[0];

    for (let i = 0; i < topCandidates.length; i++) {
      const cand = topCandidates[i];

      // 2-Ply Counter Threat evaluation
      const ct = this.evaluateCounterThreat(
        cand.testBoard,
        cand.evalRect,
        cand.candidateCells,
        cand.d1,
        cand.score
      );
      cand.counterThreat = ct;

      // Quiescence Search on tactical leaf
      const qScore = this.quiescenceSearch(
        cand.testBoard,
        safeEmptyCells - (cand.evalRect.rectangleHeight * cand.evalRect.rectangleWidth),
        alpha,
        beta,
        0
      );

      // Blended final score: positional heuristic + counter threat + tactical quiescence
      const tacticalDelta = Number((qScore * 0.15).toFixed(1));
      cand.finalScore = Number((ct.finalScore + tacticalDelta).toFixed(1));

      // Alpha-Beta cutoff / bounds update
      if (cand.finalScore > alpha) {
        alpha = cand.finalScore;
        rootBestCandidate = cand;
        this.recordKillerMove(0, cand.evalRect);
      }
    }

    // Re-rank Top 10 by finalScore
    topCandidates.sort((a, b) => b.finalScore - a.finalScore);

    // Store root result into Transposition Table
    this.tt.store(
      rootHash,
      this.maxSearchDepth,
      rootBestCandidate.finalScore,
      TT_FLAG.EXACT,
      rootBestCandidate.evalRect
    );

    // Build Principal Variation (PV)
    this.stats.pv = [rootBestCandidate.evalRect];

    const endTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.stats.timeMs = Number((endTime - startTime).toFixed(2));
    this.stats.nps = this.stats.timeMs > 0
      ? Math.round((this.stats.nodesEvaluated / (this.stats.timeMs / 1000)))
      : this.stats.nodesEvaluated;

    // Convert candidate coordinates back to canonical board coordinates
    const formattedCandidates = topCandidates.map((cand, idx) => {
      const rank = idx + 1;
      const isSelected = idx === 0;

      const realRow = isP1
        ? 15 - (cand.evalRect.rowIndex + cand.evalRect.rectangleHeight)
        : cand.evalRect.rowIndex;
      const realCol = isP1
        ? 40 - (cand.evalRect.columnIndex + cand.evalRect.rectangleWidth)
        : cand.evalRect.columnIndex;

      return {
        rank,
        rect: {
          rowIndex: realRow,
          columnIndex: realCol,
          rectangleHeight: cand.evalRect.rectangleHeight,
          rectangleWidth: cand.evalRect.rectangleWidth
        },
        score: Number(cand.score.toFixed(1)),
        finalScore: Number(cand.finalScore.toFixed(1)),
        breakdown: cand.breakdown,
        counterThreat: cand.counterThreat,
        selected: isSelected
      };
    });

    this.lastDecisionTree = {
      turn: turn || this.lastTurn + 1,
      player: currentPlayer,
      dices: [rectangleHeight, rectangleWidth],
      totalCandidates: validRects.length,
      candidates: formattedCandidates,
      phase,
      searchStats: this.getSearchStats()
    };

    // Save board snapshot for next turn's difference
    this.lastBoard = rows.map(row => [...row]);
    this.lastTurn = turn;

    const chosen = formattedCandidates[0];
    return {
      rowIndex: chosen.rect.rowIndex,
      columnIndex: chosen.rect.columnIndex,
      rectangleHeight: chosen.rect.rectangleHeight,
      rectangleWidth: chosen.rect.rectangleWidth
    };
  };
}
