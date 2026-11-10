---
trigger: always_on
description: Complete architectural map, symbol index, bot hierarchies, invariants, and FFI contracts for the Territories project.
---

# Territories Codebase Architectural Index & Memory Map

This rule provides instant access to the structural architecture, symbol contracts, and file locations across the entire Territories repository. **Agents must consult this document instead of performing repetitive full-file reads or blind file discovery.**

---

## 1. Core Domain Invariants & Coordinate Geometry

* **Board Geometry**: 15 rows $\times$ 40 columns = 600 cells (`BOARD_ROWS = 15`, `BOARD_COLS = 40`, `TOTAL_CELLS = 600`).
* **Flat Indexing**: `index = row * 40 + col` ($0 \le \text{index} < 600$).
* **Cell Types** (`territories-core`):
  * `0`: `CELL_TYPE.EMPTY`
  * `1`: `CELL_TYPE.OCCUPIED_BY_PLAYER_1` (Blue, starts at $[0, 0]$)
  * `2`: `CELL_TYPE.OCCUPIED_BY_PLAYER_2` (Orange, starts at $[14, 39]$)
* **Rotational Symmetry (180°)**:
  $M[r, c] \equiv M[14-r, 39-c]$ and $\text{flat\_idx}' = 599 - \text{flat\_idx}$.
  Player 2 search is canonicalized by 180° rotation so search engines only need Player 1 perspective logic.
* **Strict Numeraire**: `WEIGHT_AREA = 50.0` is an immutable numeraire constant across all heuristic weights files.

---

## 2. AI Bot Hierarchy & Model Catalog

| Bot Model | Class / File | Tier | Search & Eval Architecture | Weights File |
| :--- | :--- | :--- | :--- | :--- |
| **Whale 3.0** | [`WhaleBot.js`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/WhaleBot.js) | **S+++** | Stockfish NNUE (1200->256->32->1) + PVS + LMR + Aspiration Windows + 64-bit Zobrist TT + NMP + Quiescence | `whale_weights.json`, `whale_3_0_nnue_weights.json`, `models/whale_3_0.nnue` |
| **Hero** | [`HeroBot.js`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/HeroBot.js) | **S+** | Appex-derived, 10-candidate tree lookahead (`CANDIDATE_POOL_SIZE = 10`), 2-ply counter-threat eval | `hero_weights.json` |
| **Appex** | [`AppexBot.js`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/AppexBot.js) | **S** | Adaptive cluster profiling, corridor choke detection, Voronoi influence | `appex_weights.json` |
| **G40** | `Bot.js` | **A** | Genetic baseline, 1-ply greedy-spatial evaluation | `weights.json` |

---

## 3. Stockfish Engine Architecture (Whale 3.0)

### A. Rust PyRust Engine (`src/AI/PyRust/src/`)
* **[`nnue.rs`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/PyRust/src/nnue.rs)**:
  * Inputs: 1200 binary features (600 friendly, 600 enemy, 180° normalized).
  * Accumulator: `[i16; 256]` initialized from `feature_bias`. Updated in $O(K)$ via `update_add` / `update_sub`.
  * Quantized Layers: Accumulator $\to$ `ClippedReLU(0..127)` $\to$ Dense 1 ($256 \to 32$) $\to$ `ClippedReLU` $\to$ Dense 2 ($32 \to 32$) $\to$ `ClippedReLU` $\to$ Dense 3 ($32 \to 1$).
  * Binary Model: Embedded via `include_bytes!("../models/whale_3_0.nnue")` with magic `WNNU`, version 1.
* **[`whale.rs`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/PyRust/src/whale.rs)**:
  * `WhaleBot`: Struct holding TT, killer tables, history heuristic, weights, spatial matrix.
  * `select_move_internal`: Iterative deepening (1 to 6 plies).
  * `aspiration_window_search`: Dynamic $[\text{score} - \Delta, \text{score} + \Delta]$ window with fail-low/fail-high widening.
  * `pvs`: Principal Variation Search (PV moves with full window, non-PV with null window $[- \alpha - 1, - \alpha]$).
  * `lmr`: Late Move Reductions for quiet moves with index $\ge 3$ at depth $\ge 2$.
  * `nmp`: Null Move Pruning ($R=2$) when pieces are established.
  * `quiescence_search`: Stand-pat cutoff with closed-loop captures exploration.
  * `evaluate_board_state`: Hybrid static evaluation: $0.85 \cdot \text{NNUE} + 0.15 \cdot \text{HCE}$.
* **[`bitboard.rs`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/PyRust/src/bitboard.rs)**:
  * `Bitboard`: 600-bit board stored in `[u64; 10]`.
  * Precomputed bitmasks for all $(h, w)$ rectangle shapes at each $(r, c)$.
* **[`zobrist.rs`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/PyRust/src/zobrist.rs)**:
  * 64-bit Zobrist hashing with SplitMix64 PRNG table ($600 \times 3$ states + player turn).
* **[`tt.rs`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/PyRust/src/tt.rs)**:
  * Power-of-two direct-mapped Transposition Table with depth-preferred replacement.

### B. JavaScript Frontend Engine (`src/AI/WhaleBot.js`)
* `Bitboard600`: BigUint64Array bitboard representation.
* `NnueEvaluator`: Pure JS typed array implementation of the 1200->256->32->1 NNUE network loaded from `whale_3_0_nnue_weights.json`.
* `WhaleBot`: Subclasses `HeroBot` -> `AppexBot` -> `Bot`.
  * Exposes: `guessCellToDropRectangle(options)`, `getSearchStats()`, `getDecisionTree()`.
  * Telemetry: `hasNnueStats: true`, `nnueScore`, `hceScore`, `hybridScore`, `accumulatorUpdates`, `nodesEvaluated`, `ttHits`, `lmrReductions`, `aspirationRetries`.

---

## 4. UI & Laboratory Telemetry Components

* **[`src/AiLabPage/DecisionTreeViewer.js`](file:///Users/kirillizotov/Developer/territories/territories/src/AiLabPage/DecisionTreeViewer.js)**:
  * Stockfish Analysis HUD:
    * Chip: `NNUE Active: (Score / Hybrid)`
    * Chip: `Accumulator: 256 units (N updates)`
    * Chip: `Aspiration: [alpha, beta] • Retries: N`
    * Metric Grid: Nodes, Depth, TT Hit Rate, Quiescence Search, Killer Moves, LMR Cutoffs, NNUE Neural Evaluation box.
    * Tree Svg: Gold border (`#fbbf24`), cyan curves (`#06b6d4`), and `PVS PV` badge for principal variation moves.
* **[`src/AI/index.js`](file:///Users/kirillizotov/Developer/territories/territories/src/AI/index.js)**:
  * `BOT_TYPES`: Map of bot identifiers.
  * `MODELS_CATALOG`: Tier rankings, winrates, descriptions, and metadata.
* **[`src/AiLabPage/passportData.js`](file:///Users/kirillizotov/Developer/territories/territories/src/AiLabPage/passportData.js)**:
  * `PASSPORTS_DATA`: Badges, metrics, radar charts, and architecture cards.

---

## 5. Verification Commands (Testing & Build Runbook)

* **JavaScript Tests**:
  ```bash
  CI=true npm test -- --watchAll=false
  ```
* **WhaleBot Unit Tests**:
  ```bash
  CI=true npm test -- src/AI/WhaleBot.test.js --watchAll=false
  ```
* **Rust Tests**:
  ```bash
  cargo test --manifest-path src/AI/PyRust/Cargo.toml --lib --no-default-features
  ```
* **Production Build**:
  ```bash
  npm run build
  ```
  *(Note: automatically uses `NODE_OPTIONS=--openssl-legacy-provider`).*
