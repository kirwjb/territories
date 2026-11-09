import AppexBot from "./AppexBot";
import {
  findPotentiallyOccupiedRectangles,
  findClosedLoops,
  CELL_TYPE,
  PLAYER_1,
  PLAYER_2
} from "territories-core";

import heroData from "./hero_weights.json";
import weightsData from "./weights.json";
import appexData from "./appex_weights.json";

const BOARD_ROWS = 15;
const BOARD_COLS = 40;
const TOTAL_CELLS = BOARD_ROWS * BOARD_COLS;
const INF = 9999;
const BEAM_WIDTH = 10;

const CLUSTER_NAMES = [
  "Anti-Rush",
  "Anti-Wall/Loop",
  "Anti-Turtle/Greedy",
  "Anti-Brawler"
];

const baseHeroData = heroData || weightsData;

export default class HeroBot extends AppexBot {
  constructor({ playerID, name, weights, matrix, counterWeights } = {}) {
    const heroWeights = Object.assign(
      {},
      baseHeroData.params || baseHeroData.weights || weightsData.weights,
      weights
    );
    const spatialMatrix =
      matrix ||
      baseHeroData.matrix ||
      baseHeroData.spatial_matrix ||
      weightsData.matrix;
    const counterProfileWeights =
      counterWeights ||
      baseHeroData.counter_weights ||
      appexData.counter_weights;

    super({
      playerID,
      name: name || "Hero",
      weights: heroWeights,
      matrix: spatialMatrix,
      counterWeights: counterProfileWeights
    });

    if (baseHeroData.projection_weights) {
      this.projectionWeights = baseHeroData.projection_weights;
    }
    if (baseHeroData.bias_vector) {
      this.biasVector = baseHeroData.bias_vector;
    }

    this.lastDecisionTree = null;
  }

  getDecisionTree() {
    return this.lastDecisionTree;
  }

  /**
   * Evaluates a candidate rectangle placement for Player 2 on evalBoard.
   * Computes individual heuristic components for the decision tree breakdown.
   */
  evaluateCandidateMove(evalBoard, rect, emptyCellsCount, weights, matrix) {
    const { rowIndex: r0, columnIndex: c0, rectangleHeight: h, rectangleWidth: w } = rect;

    // 1. Area score
    const area = h * w;
    const areaScore = area * (weights.WEIGHT_AREA || 50.0);

    // 2. Compactness score
    const minDim = Math.min(h, w);
    let compactnessScore = 0.0;
    if (emptyCellsCount <= 490) {
      if (minDim >= 2) {
        compactnessScore = weights.WEIGHT_COMPACTNESS || 16.5;
      } else if (minDim === 1 && area > 2) {
        compactnessScore = -1.5 * (weights.WEIGHT_COMPACTNESS || 16.5);
      }
    }

    // 3. Multi-source BFS for Voronoi influence
    const d1 = new Int16Array(TOTAL_CELLS).fill(INF);
    const d2 = new Int16Array(TOTAL_CELLS).fill(INF);
    const q1 = [];
    const q2 = [];

    const candidateCells = new Set();
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        candidateCells.add(r * BOARD_COLS + c);
      }
    }

    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const idx = r * BOARD_COLS + c;
        const cell = evalBoard[r][c];

        if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_1) {
          d1[idx] = 0;
          q1.push(idx);
        } else if (cell === CELL_TYPE.OCCUPIED_BY_PLAYER_2 || candidateCells.has(idx)) {
          d2[idx] = 0;
          q2.push(idx);
        }
      }
    }

    // BFS d1 (opponent)
    let head = 0;
    while (head < q1.length) {
      const curr = q1[head++];
      const dist = d1[curr];
      const r = Math.floor(curr / BOARD_COLS);
      const c = curr % BOARD_COLS;

      const neighbors = [
        r > 0 ? (r - 1) * BOARD_COLS + c : -1,
        r < BOARD_ROWS - 1 ? (r + 1) * BOARD_COLS + c : -1,
        c > 0 ? r * BOARD_COLS + (c - 1) : -1,
        c < BOARD_COLS - 1 ? r * BOARD_COLS + (c + 1) : -1
      ];

      for (let i = 0; i < 4; i++) {
        const nIdx = neighbors[i];
        if (nIdx !== -1 && d1[nIdx] === INF) {
          const nR = Math.floor(nIdx / BOARD_COLS);
          const nC = nIdx % BOARD_COLS;
          if (
            evalBoard[nR][nC] !== CELL_TYPE.OCCUPIED_BY_PLAYER_2 &&
            !candidateCells.has(nIdx)
          ) {
            d1[nIdx] = dist + 1;
            q1.push(nIdx);
          }
        }
      }
    }

    // BFS d2 (player)
    head = 0;
    while (head < q2.length) {
      const curr = q2[head++];
      const dist = d2[curr];
      const r = Math.floor(curr / BOARD_COLS);
      const c = curr % BOARD_COLS;

      const neighbors = [
        r > 0 ? (r - 1) * BOARD_COLS + c : -1,
        r < BOARD_ROWS - 1 ? (r + 1) * BOARD_COLS + c : -1,
        c > 0 ? r * BOARD_COLS + (c - 1) : -1,
        c < BOARD_COLS - 1 ? r * BOARD_COLS + (c + 1) : -1
      ];

      for (let i = 0; i < 4; i++) {
        const nIdx = neighbors[i];
        if (nIdx !== -1 && d2[nIdx] === INF) {
          const nR = Math.floor(nIdx / BOARD_COLS);
          const nC = nIdx % BOARD_COLS;
          if (evalBoard[nR][nC] !== CELL_TYPE.OCCUPIED_BY_PLAYER_1) {
            d2[nIdx] = dist + 1;
            q2.push(nIdx);
          }
        }
      }
    }

    let p1Territory = 0;
    let p2Territory = 0;
    let p1SafeTerritory = 0;
    let p2SafeTerritory = 0;
    let spatialScore = 0.0;
    let oppChokedCells = 0;

    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const idx = r * BOARD_COLS + c;
        if (evalBoard[r][c] === CELL_TYPE.EMPTY && !candidateCells.has(idx)) {
          const dist1 = d1[idx];
          const dist2 = d2[idx];

          if (dist2 < dist1) {
            p2Territory++;
            spatialScore += matrix[idx];
            if (dist1 === INF) {
              p2SafeTerritory++;
              spatialScore += 2.0 * matrix[idx];
            }
          } else if (dist1 < dist2) {
            p1Territory++;
            spatialScore -= matrix[idx];
            if (dist2 === INF) {
              p1SafeTerritory++;
              spatialScore -= 2.0 * matrix[idx];
            }
          }

          if (dist1 <= 2 && dist2 <= dist1 + 1) {
            oppChokedCells++;
          }
        }
      }
    }

    const voronoiDeltaScore = (p2Territory - p1Territory) * (weights.WEIGHT_VORONOI_DELTA || 32.0);
    const safeTerritoryScore = (p2SafeTerritory - p1SafeTerritory) * (weights.WEIGHT_SAFE_TERRITORY || 24.0);
    const spatialMatrixScore = spatialScore * (weights.WEIGHT_SPATIAL_MATRIX || 0.18);
    const oppChokeScore = oppChokedCells * (weights.WEIGHT_OPP_CHOKE || 18.0);

    // 4. Frontier advancement
    const frontierScore =
      ((39.0 - c0) / 39.0 + 1.0 - Math.abs(r0 + 0.5 * h - 7.5) / 7.5) *
      (weights.WEIGHT_FRONTIER || 14.5);

    // 5. Bottleneck and outer edge bonus
    let bottleneckScore = 0.0;
    if (r0 === 0 || r0 + h === 15 || c0 === 0 || c0 + w === 40) {
      if (c0 < 25) {
        bottleneckScore = weights.WEIGHT_BOTTLENECK || 13.5;
      }
    }

    // 6. Fast Loop Capture Check
    const testBoard = evalBoard.map(row => row.slice());
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        testBoard[r][c] = CELL_TYPE.OCCUPIED_BY_PLAYER_2;
      }
    }

    let loopCaptureScore = 0.0;
    try {
      const closedLoops = findClosedLoops({ rows: testBoard });
      if (closedLoops && closedLoops.length > 0) {
        let capturedCount = 0;
        for (let i = 0; i < closedLoops.length; i++) {
          const loop = closedLoops[i];
          if (loop && loop.player === PLAYER_2) {
            capturedCount += loop.cells ? loop.cells.length : 0;
          }
        }
        loopCaptureScore = capturedCount * (weights.WEIGHT_CAPTURE || 75.0);
      }
    } catch (e) {
      // Loop detection fallback
    }

    // 7. Loop Denial (blocking opponent advances)
    let touchesOpponentFront = 0;
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        const idx = r * BOARD_COLS + c;
        if (d1[idx] <= 2) {
          touchesOpponentFront++;
        }
      }
    }
    const loopDenialScore =
      touchesOpponentFront > 0
        ? Math.min(touchesOpponentFront * 4.0, (weights.WEIGHT_DENY_CAPTURE || 118.0) * 0.35)
        : 0.0;

    // 8. Chokepoint Penalty (avoid self-inflicted narrow bottlenecks)
    let chokepointPenalty = 0.0;
    if (minDim === 1 && area >= 4 && c0 > 28) {
      chokepointPenalty = 12.0;
    }

    const rawScore =
      areaScore +
      compactnessScore +
      voronoiDeltaScore +
      safeTerritoryScore +
      spatialMatrixScore +
      frontierScore +
      oppChokeScore +
      bottleneckScore +
      loopCaptureScore +
      loopDenialScore -
      chokepointPenalty;

    const breakdown = {
      area: Number(areaScore.toFixed(1)),
      compactness: Number(compactnessScore.toFixed(1)),
      loopCapture: Number(loopCaptureScore.toFixed(1)),
      loopDenial: Number(loopDenialScore.toFixed(1)),
      voronoiDelta: Number(voronoiDeltaScore.toFixed(1)),
      safeTerritory: Number(safeTerritoryScore.toFixed(1)),
      spatialMatrix: Number(spatialMatrixScore.toFixed(1)),
      frontier: Number(frontierScore.toFixed(1)),
      oppChoke: Number(oppChokeScore.toFixed(1)),
      bottleneck: Number(bottleneckScore.toFixed(1)),
      chokepointPenalty: Number(chokepointPenalty.toFixed(1))
    };

    return {
      score: rawScore,
      breakdown,
      testBoard,
      candidateCells,
      d1
    };
  }

  /**
   * 2-Ply Counter Threat probe: evaluates opponent's counter responses against candidate placement.
   */
  evaluateCounterThreat(testBoard, rect, candidateCells, d1, rawScore) {
    const { rowIndex: r0, columnIndex: c0, rectangleHeight: h, rectangleWidth: w } = rect;
    let threatCellsCount = 0;
    const checkedEmpty = new Set();

    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        const neighbors = [
          [r - 1, c],
          [r + 1, c],
          [r, c - 1],
          [r, c + 1]
        ];

        for (let i = 0; i < neighbors.length; i++) {
          const [nr, nc] = neighbors[i];
          if (nr >= 0 && nr < BOARD_ROWS && nc >= 0 && nc < BOARD_COLS) {
            const nIdx = nr * BOARD_COLS + nc;
            if (testBoard[nr][nc] === CELL_TYPE.EMPTY && !checkedEmpty.has(nIdx)) {
              checkedEmpty.add(nIdx);
              let oppNeighbors = 0;
              if (nr > 0 && testBoard[nr - 1][nc] === CELL_TYPE.OCCUPIED_BY_PLAYER_1) oppNeighbors++;
              if (nr < BOARD_ROWS - 1 && testBoard[nr + 1][nc] === CELL_TYPE.OCCUPIED_BY_PLAYER_1) oppNeighbors++;
              if (nc > 0 && testBoard[nr][nc - 1] === CELL_TYPE.OCCUPIED_BY_PLAYER_1) oppNeighbors++;
              if (nc < BOARD_COLS - 1 && testBoard[nr][nc + 1] === CELL_TYPE.OCCUPIED_BY_PLAYER_1) oppNeighbors++;

              if (oppNeighbors >= 2) {
                threatCellsCount++;
              }
            }
          }
        }
      }
    }

    const penalty = threatCellsCount > 0 ? Number((threatCellsCount * 6.5).toFixed(1)) : 0.0;
    const finalScore = Number((rawScore - penalty).toFixed(1));

    return {
      threatCells: threatCellsCount,
      penalty,
      finalScore
    };
  }

  guessCellToDropRectangle = ({
    turn,
    currentPlayer,
    rectangleHeight,
    rectangleWidth,
    rows,
    emptyCellsCount
  }) => {
    const oppPlayer =
      currentPlayer === PLAYER_1 ? PLAYER_2 : PLAYER_1;

    // Detect opponent's newly placed rectangle from board diff
    if (this.lastBoard) {
      const oppCellVal =
        oppPlayer === PLAYER_1
          ? CELL_TYPE.OCCUPIED_BY_PLAYER_1
          : CELL_TYPE.OCCUPIED_BY_PLAYER_2;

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
        const rawTelemetry = this.extractTelemetry(
          this.lastBoard,
          rows,
          oppPlayer,
          oppRect
        );
        this.updateProfiler(rawTelemetry);
      }
    }

    // Blend active heuristic weights (Appex adaptive engine)
    const { activeWeights, alpha, entropy } = this.computeActiveWeights(turn);
    this.weights = activeWeights;

    this.telemetry = {
      turn: turn || this.lastTurn + 1,
      probabilities: [...this.probabilities],
      entropy,
      alpha,
      dominantCluster: CLUSTER_NAMES[this.confirmedDominant] || CLUSTER_NAMES[0],
      activeWeights: Object.assign({}, activeWeights),
      smoothedFeatures: [...this.smoothedFeatures]
    };

    const isP1 = currentPlayer === PLAYER_1;

    // Symmetrical 180° rotation: evaluate strictly from P2 perspective
    const evalBoard = isP1 ? this.rotateBoard180(rows) : rows;
    const evalPlayer = PLAYER_2;

    const rects = findPotentiallyOccupiedRectangles({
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

    const safeEmptyCells = emptyCellsCount !== undefined ? emptyCellsCount : 550;
    const phase =
      safeEmptyCells > 450
        ? "Дебют (Opening)"
        : safeEmptyCells > 200
        ? "Миттельшпиль (Midgame)"
        : "Эндшпиль (Endgame)";

    if (!rects || rects.length === 0) {
      this.lastDecisionTree = {
        turn: turn || this.lastTurn + 1,
        player: currentPlayer,
        dices: [rectangleHeight, rectangleWidth],
        totalCandidates: 0,
        candidates: [],
        phase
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

    // 1-Ply evaluation for all legal placements
    const evaluatedAll = [];
    for (let i = 0; i < rects.length; i++) {
      const evalRect = rects[i];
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

    // Sort descending by 1-ply raw score
    evaluatedAll.sort((a, b) => b.score - a.score);

    // Beam search: extract Top 10 candidate moves
    const topCandidates = evaluatedAll.slice(0, BEAM_WIDTH);

    // 2-Ply Counter Threat evaluation for all candidates in the beam
    for (let i = 0; i < topCandidates.length; i++) {
      const cand = topCandidates[i];
      const ct = this.evaluateCounterThreat(
        cand.testBoard,
        cand.evalRect,
        cand.candidateCells,
        cand.d1,
        cand.score
      );
      cand.counterThreat = ct;
      cand.finalScore = ct.finalScore;
    }

    // Re-rank Top 10 by finalScore
    topCandidates.sort((a, b) => b.finalScore - a.finalScore);

    // Convert candidate rectangles back to canonical board coordinates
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
      totalCandidates: rects.length,
      candidates: formattedCandidates,
      phase
    };

    // Save board snapshot for next turn's diff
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
