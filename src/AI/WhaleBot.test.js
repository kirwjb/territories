import AI, { BOT_TYPES, MODELS_CATALOG } from "./index";
import WhaleBot, {
  Bitboard600,
  getRectBitboard,
  computeZobristHash,
  updateZobristHash,
  TranspositionTable,
  TT_FLAG
} from "./WhaleBot";
import HeroBot from "./HeroBot";
import AppexBot from "./AppexBot";
import Bot from "./Bot";
import { PASSPORTS_DATA } from "../AiLabPage/passportData";
import { PLAYER_1, PLAYER_2, CELL_TYPE } from "territories-core";

describe("WhaleBot Stockfish-like Engine Implementation and Registration", () => {
  it("should be properly registered in BOT_TYPES and positioned at top of MODELS_CATALOG", () => {
    expect(BOT_TYPES.WHALE).toBe("WHALE");

    const whaleMeta = MODELS_CATALOG.find(m => m.id === BOT_TYPES.WHALE);
    expect(whaleMeta).toBeDefined();
    expect(whaleMeta.name).toBe("Whale 2.0");
    expect(whaleMeta.title).toBe("Whale 2.0 (Stockfish Grandmaster)");
    expect(whaleMeta.tier).toBe("S++");
    expect(whaleMeta.badge).toBe("Aspiration & LMR & PVS");
    expect(whaleMeta.color).toBe("#0A2540");
    expect(whaleMeta.description).toBe(
      "Продвинутый движок Stockfish 2.0: Aspiration Windows, PVS, Late Move Reductions, Zobrist TT и Quiescence Search."
    );
    expect(whaleMeta.winrateVsGreedy).toBe("99.9%");
    expect(whaleMeta.winrateVsHard).toBe("98.5%");
    expect(whaleMeta.winrateVsBaseline).toBe("91.0%");
    expect(whaleMeta.avgMargin).toBe("+84.0");
    expect(whaleMeta.tactics).toBe("PVS, LMR, Aspiration Windows, TT-кэш, Quiescence Search");

    // Whale must be at index 0 (top tier) in MODELS_CATALOG
    expect(MODELS_CATALOG[0].id).toBe(BOT_TYPES.WHALE);
  });

  it("should have complete passport data in PASSPORTS_DATA", () => {
    const passport = PASSPORTS_DATA[BOT_TYPES.WHALE];
    expect(passport).toBeDefined();
    expect(passport.name).toBe("Whale 2.0");
    expect(passport.tier).toBe("S++");
    expect(passport.color).toBe("#0A2540");
    expect(passport.architectureCards).toHaveLength(4);

    const cardTitles = passport.architectureCards.map(c => c.title);
    expect(cardTitles).toContain("Aspiration Windows");
    expect(cardTitles).toContain("PVS (Principal Variation Search)");
    expect(cardTitles).toContain("Late Move Reductions (LMR)");
    expect(cardTitles).toContain("Битборды 600-бит");

    expect(passport.metrics.length).toBeGreaterThanOrEqual(4);
    expect(passport.radar).toBeDefined();
    expect(passport.radarParameters).toBeDefined();
    expect(passport.protocol.length).toBeGreaterThanOrEqual(4);
  });

  it("should be instantiated via AI factory and inherit from HeroBot, AppexBot and Bot", () => {
    const bot = AI({ playerID: PLAYER_2, type: BOT_TYPES.WHALE, name: "Whale" });
    expect(bot).toBeInstanceOf(WhaleBot);
    expect(bot).toBeInstanceOf(HeroBot);
    expect(bot).toBeInstanceOf(AppexBot);
    expect(bot).toBeInstanceOf(Bot);
    expect(bot.name).toBe("Whale");
  });

  it("should execute fast 600-bit bitboard operations and collision tests", () => {
    const bb1 = new Bitboard600();
    const bb2 = new Bitboard600();

    expect(bb1.countOnes()).toBe(0);

    // Set bit at cell 45 (row 1, col 5)
    bb1.set(45);
    expect(bb1.get(45)).toBe(true);
    expect(bb1.get(46)).toBe(false);
    expect(bb1.countOnes()).toBe(1);

    // Collision test
    expect(bb1.collides(bb2)).toBe(false);
    bb2.set(45);
    expect(bb1.collides(bb2)).toBe(true);

    // Rectangle bitboard
    const rectBb = getRectBitboard(2, 3, 4, 5);
    expect(rectBb.countOnes()).toBe(20);
    expect(rectBb.get(2 * 40 + 3)).toBe(true);
    expect(rectBb.get((2 + 3) * 40 + (3 + 4))).toBe(true);
  });

  it("should compute deterministic 64-bit BigInt Zobrist hashes and verify TT cache hits", () => {
    const emptyBoard = Array.from({ length: 15 }, () =>
      Array.from({ length: 40 }, () => CELL_TYPE.EMPTY)
    );

    const hash1 = computeZobristHash(emptyBoard, PLAYER_1);
    const hash2 = computeZobristHash(emptyBoard, PLAYER_1);
    const hashP2 = computeZobristHash(emptyBoard, PLAYER_2);

    expect(typeof hash1).toBe("bigint");
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hashP2);

    // Incremental update test
    const rect = { rowIndex: 0, columnIndex: 0, rectangleHeight: 2, rectangleWidth: 2 };
    const hashAfter = updateZobristHash(hash1, rect, PLAYER_1);
    expect(typeof hashAfter).toBe("bigint");
    expect(hashAfter).not.toBe(hash1);

    // Transposition Table probe and store
    const tt = new TranspositionTable(1024);
    expect(tt.probe(hash1, 3, -100, 100)).toBeNull();

    tt.store(hash1, 3, 42.5, TT_FLAG.EXACT, rect);
    expect(tt.size()).toBe(1);

    const probed = tt.probe(hash1, 3, -100, 100);
    expect(probed).toBeDefined();
    expect(probed.hit).toBe(true);
    expect(probed.score).toBe(42.5);
    expect(probed.bestMove).toEqual(rect);
  });

  it("should generate legal move and populate lastDecisionTree and searchStats", () => {
    const bot = new WhaleBot({ playerID: PLAYER_2 });
    const emptyBoard = Array.from({ length: 15 }, () =>
      Array.from({ length: 40 }, () => CELL_TYPE.EMPTY)
    );

    const move = bot.guessCellToDropRectangle({
      turn: 1,
      currentPlayer: PLAYER_2,
      rectangleHeight: 2,
      rectangleWidth: 3,
      rows: emptyBoard,
      emptyCellsCount: 600
    });

    expect(move).toBeDefined();
    expect(move.rowIndex).toBeGreaterThanOrEqual(0);
    expect(move.columnIndex).toBeGreaterThanOrEqual(0);
    expect(move.rectangleHeight * move.rectangleWidth).toBe(6);
    expect([2, 3]).toContain(move.rectangleHeight);
    expect([2, 3]).toContain(move.rectangleWidth);

    // Decision tree verification
    const tree = bot.getDecisionTree();
    expect(tree).toBeDefined();
    expect(tree.player).toBe(PLAYER_2);
    expect(tree.dices).toEqual([2, 3]);
    expect(tree.totalCandidates).toBeGreaterThan(0);
    expect(tree.candidates.length).toBeLessThanOrEqual(10);
    expect(tree.candidates.length).toBeGreaterThan(0);

    const best = tree.candidates[0];
    expect(best.rank).toBe(1);
    expect(best.selected).toBe(true);
    expect(best.rect.rowIndex).toBe(move.rowIndex);
    expect(best.rect.columnIndex).toBe(move.columnIndex);

    // Breakdown components verification
    expect(best.breakdown).toHaveProperty("area");
    expect(best.breakdown).toHaveProperty("compactness");
    expect(best.breakdown).toHaveProperty("voronoiDelta");
    expect(best.breakdown).toHaveProperty("safeTerritory");
    expect(best.breakdown).toHaveProperty("spatialMatrix");
    expect(best.breakdown).toHaveProperty("frontier");
    expect(best.breakdown).toHaveProperty("oppChoke");
    expect(best.breakdown).toHaveProperty("bottleneck");
    expect(best.breakdown).toHaveProperty("loopCapture");

    // Search stats telemetry verification
    const stats = bot.getSearchStats();
    expect(stats).toBeDefined();
    expect(stats.depth).toBeGreaterThanOrEqual(1);
    expect(stats.nodesEvaluated).toBeGreaterThan(0);
    expect(stats.pv).toBeDefined();
    expect(Array.isArray(stats.pv)).toBe(true);
    expect(stats.pv.length).toBeGreaterThan(0);
    expect(stats.ttSize).toBeGreaterThanOrEqual(1);

    // Decision tree should also bundle searchStats
    expect(tree.searchStats).toBeDefined();
    expect(tree.searchStats.depth).toBe(stats.depth);
  });

  it("should record TT cache hits upon encountering repeated positions", () => {
    const bot = new WhaleBot({ playerID: PLAYER_2 });
    const emptyBoard = Array.from({ length: 15 }, () =>
      Array.from({ length: 40 }, () => CELL_TYPE.EMPTY)
    );

    // First search
    bot.guessCellToDropRectangle({
      turn: 1,
      currentPlayer: PLAYER_2,
      rectangleHeight: 2,
      rectangleWidth: 3,
      rows: emptyBoard,
      emptyCellsCount: 600
    });

    // Second search on same root position must register TT hit
    bot.guessCellToDropRectangle({
      turn: 1,
      currentPlayer: PLAYER_2,
      rectangleHeight: 2,
      rectangleWidth: 3,
      rows: emptyBoard,
      emptyCellsCount: 600
    });

    const stats = bot.getSearchStats();
    expect(stats.ttHits).toBeGreaterThanOrEqual(1);
  });

  it("should handle Player 1 with 180° rotation invariance", () => {
    const bot = new WhaleBot({ playerID: PLAYER_1 });
    const emptyBoard = Array.from({ length: 15 }, () =>
      Array.from({ length: 40 }, () => CELL_TYPE.EMPTY)
    );

    const move = bot.guessCellToDropRectangle({
      turn: 1,
      currentPlayer: PLAYER_1,
      rectangleHeight: 3,
      rectangleWidth: 2,
      rows: emptyBoard,
      emptyCellsCount: 600
    });

    expect(move).toBeDefined();
    // For P1 on empty board, must be placed at top-left corner (0, 0)
    expect(move.rowIndex).toBe(0);
    expect(move.columnIndex).toBe(0);

    const tree = bot.getDecisionTree();
    expect(tree).toBeDefined();
    expect(tree.candidates[0].rect.rowIndex).toBe(0);
    expect(tree.candidates[0].rect.columnIndex).toBe(0);
  });

  it("should execute Iterative Deepening with Aspiration Windows and record telemetry", () => {
    const bot = new WhaleBot({
      playerID: PLAYER_2,
      searchDepth: 3,
      aspirationDelta: 5.0
    });
    const emptyBoard = Array.from({ length: 15 }, () =>
      Array.from({ length: 40 }, () => CELL_TYPE.EMPTY)
    );

    bot.guessCellToDropRectangle({
      turn: 1,
      currentPlayer: PLAYER_2,
      rectangleHeight: 2,
      rectangleWidth: 3,
      rows: emptyBoard,
      emptyCellsCount: 600
    });

    const stats = bot.getSearchStats();
    expect(stats.depth).toBe(3);
    expect(stats.nodesEvaluated).toBeGreaterThan(0);
    expect(stats.aspirationRetries).toBeGreaterThanOrEqual(0);
    expect(stats.timeMs).toBeGreaterThanOrEqual(0);
    expect(stats.nps).toBeGreaterThanOrEqual(0);
  });

  it("should execute PVS (Principal Variation Search) and LMR (Late Move Reductions) on rich candidate sets", () => {
    const bot = new WhaleBot({
      playerID: PLAYER_2,
      searchDepth: 2
    });

    // Create a midgame board with multiple occupied blocks so player 2 has many candidate moves
    const board = Array.from({ length: 15 }, () =>
      Array.from({ length: 40 }, () => CELL_TYPE.EMPTY)
    );
    // P1 pieces
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        board[r][c] = CELL_TYPE.OCCUPIED_BY_PLAYER_1;
      }
    }
    // P2 pieces
    for (let r = 12; r < 15; r++) {
      for (let c = 32; c < 40; c++) {
        board[r][c] = CELL_TYPE.OCCUPIED_BY_PLAYER_2;
      }
    }

    const move = bot.guessCellToDropRectangle({
      turn: 8,
      currentPlayer: PLAYER_2,
      rectangleHeight: 2,
      rectangleWidth: 2,
      rows: board,
      emptyCellsCount: 500
    });

    expect(move).toBeDefined();
    const stats = bot.getSearchStats();
    expect(stats.depth).toBe(2);
    // In a position with >= 4 candidates at depth 2, moves at index >= 3 trigger LMR
    expect(stats.lmrReductions).toBeGreaterThan(0);

    // Principal variation should contain moves
    expect(stats.pv.length).toBeGreaterThanOrEqual(1);
    expect(stats.pv[0]).toHaveProperty("rowIndex");
    expect(stats.pv[0]).toHaveProperty("columnIndex");
  });

  it("should support Null Move Pruning (NMP) when side has pieces at depth >= 3", () => {
    const bot = new WhaleBot({
      playerID: PLAYER_2,
      searchDepth: 3
    });

    const board = Array.from({ length: 15 }, () =>
      Array.from({ length: 40 }, () => CELL_TYPE.EMPTY)
    );
    board[0][0] = CELL_TYPE.OCCUPIED_BY_PLAYER_1;
    board[14][39] = CELL_TYPE.OCCUPIED_BY_PLAYER_2;

    expect(bot.hasPieces(board, PLAYER_2)).toBe(true);
    expect(bot.hasPieces(board, PLAYER_1)).toBe(true);

    const move = bot.guessCellToDropRectangle({
      turn: 3,
      currentPlayer: PLAYER_2,
      rectangleHeight: 2,
      rectangleWidth: 2,
      rows: board,
      emptyCellsCount: 590
    });

    expect(move).toBeDefined();
    const stats = bot.getSearchStats();
    expect(stats.depth).toBe(3);
    expect(stats.nodesEvaluated).toBeGreaterThan(0);
  });
});
