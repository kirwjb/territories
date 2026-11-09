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
  });

  it("captures decisionTree in history when simulatorEngine runs with a bot providing getDecisionTree", () => {
    // Run match between G40 and Greedy
    const result = simulateSingleMatch({
      seed: 123,
      maxTurns: 5,
      recordHistory: true
    });

    expect(result.history.length).toBeGreaterThan(0);
    // history steps must contain decisionTree field (either null or object)
    result.history.forEach(step => {
      expect(step).toHaveProperty("decisionTree");
    });
  });
});
