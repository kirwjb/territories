import AI, { BOT_TYPES, MODELS_CATALOG } from "./index";
import HeroBot from "./HeroBot";
import AppexBot from "./AppexBot";
import { PASSPORTS_DATA } from "../AiLabPage/passportData";
import { Game, PLAYER_1, PLAYER_2, CELL_TYPE } from "territories-core";

describe("HeroBot Implementation and Registration", () => {
  it("should be properly registered in BOT_TYPES and MODELS_CATALOG", () => {
    expect(BOT_TYPES.HERO).toBe("HERO");

    const heroMeta = MODELS_CATALOG.find(m => m.id === BOT_TYPES.HERO);
    expect(heroMeta).toBeDefined();
    expect(heroMeta.name).toBe("Hero");
    expect(heroMeta.tier).toBe("S+");
    expect(heroMeta.badge).toBe("Глубокий поиск (10 ходов)");
    expect(heroMeta.color).toBe("#E74C3C");
  });

  it("should have complete passport data in PASSPORTS_DATA", () => {
    const passport = PASSPORTS_DATA[BOT_TYPES.HERO];
    expect(passport).toBeDefined();
    expect(passport.tier).toBe("S+");
    expect(passport.architectureCards).toHaveLength(4);
    expect(passport.metrics.length).toBeGreaterThanOrEqual(4);
    expect(passport.radar).toBeDefined();
    expect(passport.radarParameters).toBeDefined();
    expect(passport.protocol.length).toBeGreaterThanOrEqual(5);
  });

  it("should be instantiated via AI factory and inherit from AppexBot", () => {
    const bot = AI({ playerID: PLAYER_2, type: BOT_TYPES.HERO, name: "Hero" });
    expect(bot).toBeInstanceOf(HeroBot);
    expect(bot).toBeInstanceOf(AppexBot);
  });

  it("should generate legal move and populate lastDecisionTree with Top 10 candidates", () => {
    const bot = new HeroBot({ playerID: PLAYER_2 });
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

    const tree = bot.getDecisionTree();
    expect(tree).toBeDefined();
    expect(tree.player).toBe(PLAYER_2);
    expect(tree.dices).toEqual([2, 3]);
    expect(tree.totalCandidates).toBeGreaterThan(0);
    expect(tree.candidates.length).toBeLessThanOrEqual(10);
    expect(tree.candidates.length).toBeGreaterThan(0);

    const bestCandidate = tree.candidates[0];
    expect(bestCandidate.rank).toBe(1);
    expect(bestCandidate.selected).toBe(true);
    expect(bestCandidate.rect.rowIndex).toBe(move.rowIndex);
    expect(bestCandidate.rect.columnIndex).toBe(move.columnIndex);

    // Verify breakdown structure
    expect(bestCandidate.breakdown).toBeDefined();
    const { breakdown } = bestCandidate;
    expect(breakdown).toHaveProperty("area");
    expect(breakdown).toHaveProperty("compactness");
    expect(breakdown).toHaveProperty("loopCapture");
    expect(breakdown).toHaveProperty("loopDenial");
    expect(breakdown).toHaveProperty("voronoiDelta");
    expect(breakdown).toHaveProperty("safeTerritory");
    expect(breakdown).toHaveProperty("spatialMatrix");
    expect(breakdown).toHaveProperty("frontier");
    expect(breakdown).toHaveProperty("oppChoke");
    expect(breakdown).toHaveProperty("bottleneck");
    expect(breakdown).toHaveProperty("chokepointPenalty");

    // Verify counterThreat structure
    expect(bestCandidate.counterThreat).toBeDefined();
    expect(bestCandidate.counterThreat).toHaveProperty("threatCells");
    expect(bestCandidate.counterThreat).toHaveProperty("penalty");
    expect(bestCandidate.counterThreat).toHaveProperty("finalScore");
  });

  it("should handle Player 1 with 180° rotation invariance", () => {
    const bot = new HeroBot({ playerID: PLAYER_1 });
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
    // For P1 on empty board, should be placed near top-left (0, 0)
    expect(move.rowIndex).toBe(0);
    expect(move.columnIndex).toBe(0);

    const tree = bot.getDecisionTree();
    expect(tree).toBeDefined();
    expect(tree.candidates[0].rect.rowIndex).toBe(0);
    expect(tree.candidates[0].rect.columnIndex).toBe(0);
  });
});
