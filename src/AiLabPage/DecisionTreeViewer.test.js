import React from "react";
import ReactDOM from "react-dom";
import DecisionTreeViewer from "./DecisionTreeViewer";
import { simulateSingleMatch } from "./simulatorEngine";
import { PLAYER_1, PLAYER_2 } from "territories-core";

describe("DecisionTreeViewer", () => {
  let container = null;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    container = null;
  });

  it("renders fallback message when decision tree is null or empty", () => {
    ReactDOM.render(<DecisionTreeViewer decisionTree={null} />, container);

    expect(container.textContent).toContain("Дерево решений недоступно");
    expect(container.textContent).toContain(
      "Для данного бота дерево решений недоступно. Выберите модель Hero, Appex или G40"
    );
  });

  it("renders tree with candidates, 9 breakdown components and counter threat", () => {
    const mockDecisionTree = {
      turn: 12,
      player: PLAYER_1,
      dices: [4, 3],
      totalCandidates: 38,
      phase: "Миттельшпиль (Midgame)",
      candidates: [
        {
          rank: 1,
          selected: true,
          rect: {
            rowIndex: 6,
            columnIndex: 18,
            rectangleHeight: 4,
            rectangleWidth: 3
          },
          score: 135.5,
          finalScore: 135.5,
          breakdown: {
            area: 12.0,
            compactness: 14.5,
            voronoiDelta: 31.0,
            safeTerritory: 24.0,
            spatialMatrix: 19.5,
            frontier: 16.0,
            oppChoke: 18.5,
            bottleneck: 0.0,
            loopCapture: 0.0
          },
          counterThreat: {
            threatCells: 0,
            penalty: 0,
            finalScore: 135.5
          }
        },
        {
          rank: 2,
          selected: false,
          rect: {
            rowIndex: 8,
            columnIndex: 15,
            rectangleHeight: 3,
            rectangleWidth: 4
          },
          score: 140.0,
          finalScore: 110.0,
          breakdown: {
            area: 12.0,
            compactness: 14.0,
            voronoiDelta: 28.0,
            safeTerritory: 20.0,
            spatialMatrix: 18.0,
            frontier: 15.0,
            oppChoke: 12.0,
            bottleneck: 0.0,
            loopCapture: 0.0
          },
          counterThreat: {
            threatCells: 3,
            penalty: 30.0,
            finalScore: 110.0
          }
        }
      ]
    };

    ReactDOM.render(
      <DecisionTreeViewer
        decisionTree={mockDecisionTree}
        turn={12}
        player={PLAYER_1}
        dices={[4, 3]}
      />,
      container
    );

    // Header and Root checks
    expect(container.textContent).toContain("Дерево решений");
    expect(container.textContent).toContain("Ход #12");
    expect(container.textContent).toContain("Игрок 1 (P1)");
    expect(container.textContent).toContain("4 × 3");
    expect(container.textContent).toContain("38");

    // Candidate #1 BEST check
    expect(container.textContent).toContain("★ ВЫБРАННЫЙ ХОД / BEST");
    expect(container.textContent).toContain("[6, 18]");
    expect(container.textContent).toContain("4 × 3");
    expect(container.textContent).toContain("135.5");

    // Candidate #2 with threat penalty
    expect(container.textContent).toContain("Ранг #2");
    expect(container.textContent).toContain("[8, 15]");
    expect(container.textContent).toContain("-30.0");
    expect(container.textContent).toContain("110.0");

    // 9 Components verification
    expect(container.textContent).toContain("Площадь (Area)");
    expect(container.textContent).toContain("Компактность");
    expect(container.textContent).toContain("Дельта Вороного");
    expect(container.textContent).toContain("Безопасная территория");
    expect(container.textContent).toContain("Пространственная матрица");
    expect(container.textContent).toContain("Фронтир");
    expect(container.textContent).toContain("Блокировка соперника");
    expect(container.textContent).toContain("Узкие места и углы");
    expect(container.textContent).toContain("Захват контуром");
    // Ensure Stockfish HUD is NOT rendered for standard models without searchStats
    expect(container.querySelector('[data-testid="stockfish-hud"]')).toBeNull();
    expect(container.textContent).not.toContain("Stockfish Engine Analysis");
  });

  it("renders Stockfish Engine Analysis HUD when decisionTree.searchStats is present", () => {
    const mockDecisionTree = {
      turn: 14,
      player: PLAYER_1,
      dices: [4, 3],
      searchStats: {
        depth: 6,
        nodes: 18450,
        nps: 425000,
        ttHits: 428,
        ttProbes: 1000,
        ttHitRate: 42.8,
        qsNodes: 3120,
        killerHits: 142,
        timeMs: 43,
        pv: [
          { rect: { rowIndex: 6, columnIndex: 18, rectangleHeight: 4, rectangleWidth: 3 }, score: 135.5 },
          { rect: { rowIndex: 2, columnIndex: 10, rectangleHeight: 3, rectangleWidth: 3 }, score: -45.0 }
        ]
      },
      candidates: [
        {
          rank: 1,
          selected: true,
          rect: { rowIndex: 6, columnIndex: 18, rectangleHeight: 4, rectangleWidth: 3 },
          score: 135.5,
          finalScore: 135.5
        }
      ]
    };

    ReactDOM.render(
      <DecisionTreeViewer
        decisionTree={mockDecisionTree}
        turn={14}
        player={PLAYER_1}
        dices={[4, 3]}
      />,
      container
    );

    // 1. HUD Card existence & title
    const hud = container.querySelector('[data-testid="stockfish-hud"]');
    expect(hud).not.toBeNull();
    expect(container.textContent).toContain("Stockfish Engine Analysis");
    expect(container.textContent).toContain("WHALE TELEMETRY");

    // 2. Search Depth badge
    expect(container.textContent).toContain("Depth: 6 plies");

    // 3. Nodes Evaluated & NPS
    expect(container.textContent).toContain("Nodes Evaluated");
    expect(container.textContent).toContain("18,450");
    expect(container.textContent).toContain("425k NPS");

    // 4. Transposition Table Hit Rate
    expect(container.textContent).toContain("TT Hits: 42.8%");
    expect(container.textContent).toContain("428 / 1,000 probes");

    // 5. Quiescence Search Nodes count
    expect(container.textContent).toContain("QS Nodes: 3,120");
    expect(container.textContent).toContain("Quiescence Search Nodes count");

    // 6. Killer Move hits counter
    expect(container.textContent).toContain("Killer Hits: 142");
    expect(container.textContent).toContain("Killer Move hits counter");

    // 7. Principal Variation (PV) ribbon
    expect(container.textContent).toContain("Principal Variation (PV) Ribbon");
    expect(container.textContent).toContain("Ply 1");
    expect(container.textContent).toContain("[6, 18] 4×3");
    expect(container.textContent).toContain("Ply 2");
    expect(container.textContent).toContain("[2, 10] 3×3");
  });

  it("renders Stockfish HUD when decisionTree.whaleStats is present", () => {
    const mockTreeWithWhaleStats = {
      turn: 8,
      player: PLAYER_2,
      dices: [3, 2],
      whaleStats: {
        depth: 8,
        nodesEvaluated: 45000,
        nodesPerSecond: 600000,
        ttHitRate: 0.512,
        quiescenceNodes: 4800,
        killerMoveHits: 215,
        pv: ["[4, 12] 3x2", "[7, 15] 2x3"]
      },
      candidates: [
        {
          rank: 1,
          selected: true,
          rect: { rowIndex: 4, columnIndex: 12, rectangleHeight: 3, rectangleWidth: 2 },
          score: 85.0
        }
      ]
    };

    ReactDOM.render(
      <DecisionTreeViewer
        decisionTree={mockTreeWithWhaleStats}
        turn={8}
        player={PLAYER_2}
        dices={[3, 2]}
      />,
      container
    );

    expect(container.querySelector('[data-testid="stockfish-hud"]')).not.toBeNull();
    expect(container.textContent).toContain("Depth: 8 plies");
    expect(container.textContent).toContain("45,000");
    expect(container.textContent).toContain("600k NPS");
    expect(container.textContent).toContain("TT Hits: 51.2%");
    expect(container.textContent).toContain("QS Nodes: 4,800");
    expect(container.textContent).toContain("Killer Hits: 215");
    expect(container.textContent).toContain("[4, 12] 3x2");
  });

  it("renders Stockfish HUD when botType is WHALE even with minimal stats", () => {
    const minimalTree = {
      turn: 5,
      player: PLAYER_1,
      dices: [5, 2],
      botType: "WHALE",
      candidates: [
        {
          rank: 1,
          selected: true,
          rect: { rowIndex: 2, columnIndex: 5, rectangleHeight: 5, rectangleWidth: 2 },
          score: 60.0
        }
      ]
    };

    ReactDOM.render(
      <DecisionTreeViewer
        decisionTree={minimalTree}
        botType="WHALE"
        turn={5}
        player={PLAYER_1}
        dices={[5, 2]}
      />,
      container
    );

    expect(container.querySelector('[data-testid="stockfish-hud"]')).not.toBeNull();
    expect(container.textContent).toContain("Stockfish Engine Analysis");
    expect(container.textContent).toContain("Depth: 6 plies");
    expect(container.textContent).toContain("Principal Variation (PV) Ribbon");
  });

  it("displays Stockfish 2.0 Grandmaster telemetry: Aspiration Window status, LMR cutoffs, PVS highlighting, and Singular Extensions", () => {
    const mockTreeWithGrandmasterTelemetry = {
      turn: 16,
      player: PLAYER_1,
      dices: [4, 3],
      searchStats: {
        depth: 8,
        nodes: 84000,
        nps: 950000,
        aspirationWindow: [-50, 50],
        aspirationRetries: 1,
        lmrCutoffs: 18,
        reducedPlies: 42,
        singularExtensions: 3,
        ttHitRate: 58.4,
        qsNodes: 6200,
        killerHits: 340,
        timeMs: 88,
        pv: [
          { rect: { rowIndex: 4, columnIndex: 12, rectangleHeight: 3, rectangleWidth: 2 }, score: 85.0 },
          { rect: { rowIndex: 7, columnIndex: 15, rectangleHeight: 2, rectangleWidth: 3 }, score: -40.0 },
          { rect: { rowIndex: 10, columnIndex: 20, rectangleHeight: 4, rectangleWidth: 2 }, score: 65.0 }
        ]
      },
      candidates: [
        {
          rank: 1,
          selected: true,
          singularExtended: true,
          rect: { rowIndex: 4, columnIndex: 12, rectangleHeight: 3, rectangleWidth: 2 },
          score: 85.0,
          finalScore: 85.0
        },
        {
          rank: 2,
          selected: false,
          rect: { rowIndex: 8, columnIndex: 14, rectangleHeight: 2, rectangleWidth: 2 },
          score: 70.0,
          finalScore: 70.0
        }
      ]
    };

    ReactDOM.render(
      <DecisionTreeViewer
        decisionTree={mockTreeWithGrandmasterTelemetry}
        turn={16}
        player={PLAYER_1}
        dices={[4, 3]}
      />,
      container
    );

    // 1. Stockfish HUD exists
    const hud = container.querySelector('[data-testid="stockfish-hud"]');
    expect(hud).not.toBeNull();

    // 2. Aspiration Window status & retries
    expect(container.textContent).toContain("Aspiration: [-50, 50]");
    expect(container.textContent).toContain("Retries: 1");
    expect(container.querySelector('[data-testid="aspiration-chip"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="retries-chip"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="aspiration-metric-box"]')).not.toBeNull();

    // 3. LMR (Late Move Reductions) counter
    expect(container.textContent).toContain("LMR: 18 cutoffs");
    expect(container.textContent).toContain("Reduced Plies: 42");
    expect(container.querySelector('[data-testid="lmr-metric-box"]')).not.toBeNull();

    // 4. PVS (Principal Variation Search) indicator
    expect(container.textContent).toContain("PVS: PV Branch Active");
    expect(container.querySelector('[data-testid="pvs-indicator-chip"]')).not.toBeNull();

    // PVS-move branch highlighting in SVG decision tree graph with gold border (#fbbf24)
    const pvBranchGroup = container.querySelector('[data-testid="pvs-pv-branch"]');
    expect(pvBranchGroup).not.toBeNull();
    expect(pvBranchGroup.getAttribute("data-pvs-pv")).toBe("true");
    const goldRect = pvBranchGroup.querySelector('rect[stroke="#fbbf24"]');
    expect(goldRect).not.toBeNull();
    expect(pvBranchGroup.textContent).toContain("PVS PV");

    // 5. Singular Extensions chip
    expect(container.textContent).toContain("Singular Extensions: +3 (+1 ply)");
    expect(container.querySelector('[data-testid="singular-extensions-chip"]')).not.toBeNull();
    // Candidate-level singular extension chip
    expect(container.textContent).toContain("★ Singular Extension (+1 ply)");
    expect(container.querySelector('[data-testid="candidate-singular-chip"]')).not.toBeNull();

    // 6. Enhanced PV Ribbon: sequence of plies with visual badges [Ply 1] -> [Ply 2] -> [Ply 3]
    expect(container.textContent).toContain("[Ply 1]");
    expect(container.textContent).toContain("[Ply 2]");
    expect(container.textContent).toContain("[Ply 3]");
    expect(container.textContent).toContain("->");
    expect(container.textContent).toContain("→");
  });

  it("ensures backward compatibility for Hero, Appex, and G40 without Stockfish HUD", () => {
    const heroTree = {
      turn: 7,
      player: PLAYER_2,
      dices: [3, 5],
      botType: "HERO",
      candidates: [
        {
          rank: 1,
          selected: true,
          rect: { rowIndex: 5, columnIndex: 10, rectangleHeight: 3, rectangleWidth: 5 },
          score: 120.0,
          finalScore: 120.0,
          breakdown: {
            area: 15.0,
            compactness: 10.0,
            voronoiDelta: 20.0,
            safeTerritory: 18.0,
            spatialMatrix: 15.0,
            frontier: 12.0,
            oppChoke: 10.0,
            bottleneck: 0.0,
            loopCapture: 0.0
          }
        }
      ]
    };

    ReactDOM.render(
      <DecisionTreeViewer
        decisionTree={heroTree}
        botType="HERO"
        turn={7}
        player={PLAYER_2}
        dices={[3, 5]}
      />,
      container
    );

    // Stockfish HUD must NOT be rendered for Hero bot
    expect(container.querySelector('[data-testid="stockfish-hud"]')).toBeNull();
    expect(container.textContent).not.toContain("Stockfish Engine Analysis");
    expect(container.textContent).not.toContain("PVS: PV Branch Active");
    expect(container.textContent).not.toContain("PVS PV");

    // Must render standard best candidate with green border (#10b981)
    expect(container.textContent).toContain("★ ВЫБРАННЫЙ ХОД / BEST");
    const greenRect = container.querySelector('svg rect[stroke="#10b981"]');
    expect(greenRect).not.toBeNull();

    // 9 breakdown components must be visible
    expect(container.textContent).toContain("Площадь (Area)");
    expect(container.textContent).toContain("Компактность");
  });

  it("captures decisionTree and searchStats in history when simulatorEngine runs with a bot providing getSearchStats", () => {
    // Run match between G40 and Greedy
    const result = simulateSingleMatch({
      seed: 123,
      maxTurns: 5,
      recordHistory: true
    });

    expect(result.history.length).toBeGreaterThan(0);
    // history steps must contain decisionTree and searchStats fields
    result.history.forEach(step => {
      expect(step).toHaveProperty("decisionTree");
      expect(step).toHaveProperty("searchStats");
    });
  });
});
