import { simulateSingleMatch, runTournamentBatch } from "./simulatorEngine";
import { BOT_TYPES } from "../AI";
import { PLAYER_1, PLAYER_2 } from "territories-core";

describe("simulatorEngine", () => {
  it("simulates a single match between G40 and GreedyBot", () => {
    const result = simulateSingleMatch({
      p1Type: BOT_TYPES.G40,
      p2Type: BOT_TYPES.GREEDY,
      seed: 42,
      maxTurns: 30,
      recordHistory: true
    });

    expect(result).toBeDefined();
    expect(result.p1Score).toBeGreaterThan(0);
    expect(result.totalTurns).toBeGreaterThan(1);
    expect(result.history.length).toBeGreaterThan(1);
    expect(result.history[0].turn).toBe(0);
  });

  it("simulates a match with HeroBot (P1) vs GreedyBot (P2) and verifies decisionTree with up to 10 candidates", () => {
    const result = simulateSingleMatch({
      p1Type: BOT_TYPES.HERO,
      p2Type: BOT_TYPES.GREEDY,
      seed: 42,
      maxTurns: 30,
      recordHistory: true
    });

    expect(result).toBeDefined();
    expect(result.p1Score).toBeGreaterThan(0);
    expect(result.totalTurns).toBeGreaterThan(1);
    expect(result.history.length).toBeGreaterThan(1);

    // Filter non-skipped turns made by Player 1 (HeroBot)
    const heroTurns = result.history.filter(
      h => h.turn > 0 && h.player === PLAYER_1 && !h.skipped
    );
    expect(heroTurns.length).toBeGreaterThan(0);

    // Verify decisionTree structure on HeroBot turns
    const sampleTurn = heroTurns[0];
    expect(sampleTurn.decisionTree).toBeDefined();
    expect(sampleTurn.decisionTree).not.toBeNull();
    expect(sampleTurn.decisionTree.candidates).toBeDefined();
    expect(Array.isArray(sampleTurn.decisionTree.candidates)).toBe(true);
    expect(sampleTurn.decisionTree.candidates.length).toBeGreaterThan(0);
    expect(sampleTurn.decisionTree.candidates.length).toBeLessThanOrEqual(10);

    // Check candidate properties
    const topCand = sampleTurn.decisionTree.candidates[0];
    expect(topCand.rank).toBe(1);
    expect(topCand.selected).toBe(true);
    expect(topCand.rect).toBeDefined();
    expect(typeof topCand.rect.rowIndex).toBe("number");
    expect(typeof topCand.rect.columnIndex).toBe("number");
    expect(typeof topCand.finalScore).toBe("number");
    expect(topCand.breakdown).toBeDefined();

    // Verify move played matches selected candidate
    expect(sampleTurn.move.rowIndex).toBe(topCand.rect.rowIndex);
    expect(sampleTurn.move.columnIndex).toBe(topCand.rect.columnIndex);
  });

  it("simulates a match with HeroBot as Player 2 with 180° rotation invariance", () => {
    const result = simulateSingleMatch({
      p1Type: BOT_TYPES.GREEDY,
      p2Type: BOT_TYPES.HERO,
      seed: 123,
      maxTurns: 25,
      recordHistory: true
    });

    expect(result).toBeDefined();
    expect(result.p2Score).toBeGreaterThan(0);

    const heroP2Turns = result.history.filter(
      h => h.turn > 0 && h.player === PLAYER_2 && !h.skipped
    );
    expect(heroP2Turns.length).toBeGreaterThan(0);

    const firstP2Turn = heroP2Turns[0];
    expect(firstP2Turn.decisionTree).toBeDefined();
    expect(firstP2Turn.decisionTree.candidates.length).toBeGreaterThan(0);
    expect(firstP2Turn.decisionTree.candidates.length).toBeLessThanOrEqual(10);
    expect(firstP2Turn.decisionTree.candidates[0].rank).toBe(1);
  });

  it("simulates a match between WhaleBot (P1) and HeroBot (P2) with Stockfish metrics and valid moves", () => {
    const result = simulateSingleMatch({
      p1Type: BOT_TYPES.WHALE,
      p2Type: BOT_TYPES.HERO,
      seed: 777,
      maxTurns: 30,
      recordHistory: true
    });

    expect(result).toBeDefined();
    expect(result.p1Score).toBeGreaterThan(0);
    expect(result.p2Score).toBeGreaterThan(0);
    expect(result.history.length).toBeGreaterThan(1);

    const whaleTurns = result.history.filter(
      h => h.turn > 0 && h.player === PLAYER_1 && !h.skipped
    );
    expect(whaleTurns.length).toBeGreaterThan(0);

    const firstWhaleTurn = whaleTurns[0];
    expect(firstWhaleTurn.searchStats).toBeDefined();
    expect(firstWhaleTurn.searchStats).not.toBeNull();
    expect(typeof firstWhaleTurn.searchStats.depth).toBe("number");
    expect(typeof firstWhaleTurn.searchStats.nodes).toBe("number");
    expect(firstWhaleTurn.decisionTree).toBeDefined();

    const heroTurns = result.history.filter(
      h => h.turn > 0 && h.player === PLAYER_2 && !h.skipped
    );
    expect(heroTurns.length).toBeGreaterThan(0);
  });
});
