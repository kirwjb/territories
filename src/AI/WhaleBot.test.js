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
    expect(whaleMeta.name).toBe("Whale");
    expect(whaleMeta.title).toBe("Whale (Stockfish Engine)");
    expect(whaleMeta.tier).toBe("S++");
    expect(whaleMeta.badge).toBe("Alpha-Beta & TT-Кэш");
    expect(whaleMeta.color).toBe("#0F4C81");
    expect(whaleMeta.winrateVsGreedy).toBe("99.9%");
    expect(whaleMeta.winrateVsHard).toBe("97.0%");
    expect(whaleMeta.winrateVsBaseline).toBe("88.0%");
    expect(whaleMeta.avgMargin).toBe("+72.5");

    // Whale must be at index 0 (top tier) in MODELS_CATALOG
    expect(MODELS_CATALOG[0].id).toBe(BOT_TYPES.WHALE);
  });

  it("should have complete passport data in PASSPORTS_DATA", () => {
    const passport = PASSPORTS_DATA[BOT_TYPES.WHALE];
    expect(passport).toBeDefined();
    expect(passport.tier).toBe("S++");
    expect(passport.color).toBe("#0F4C81");
    expect(passport.architectureCards).toHaveLength(4);

    const cardTitles = passport.architectureCards.map(c => c.title);
    expect(cardTitles).toContain("Битборды 600-бит");
    expect(cardTitles).toContain("Zobrist Hashing & TT-кэш");
    expect(cardTitles).toContain("Alpha-Beta & Quiescence Search");
    expect(cardTitles).toContain("Killer Moves & Сортировка ходов");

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
});
