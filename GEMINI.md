# Territories Project Context & Rules

This project is an AI-driven competitive territorial board game engine (15x40 = 600 cells).

## Quick Architectural Reference
- Complete Architectural Index: [.agents/rules/territories_architecture.md](.agents/rules/territories_architecture.md)
- Core Bot Models:
  - **Whale 3.0** (`src/AI/WhaleBot.js`, `src/AI/PyRust/src/whale.rs`, `src/AI/PyRust/src/nnue.rs`): Stockfish NNUE engine (1200->256->32->1) with PVS, LMR, Aspiration Windows, Zobrist TT, and Hybrid evaluation.
  - **Hero** (`src/AI/HeroBot.js`): Top-10 candidate lookahead with Appex cluster profiling.
  - **Appex** (`src/AI/AppexBot.js`): Adaptive cluster profiling and corridor choke detection.
- Core Invariants:
  - Board dimensions: 15 rows x 40 cols = 600 cells.
  - Strict Numeraire: `WEIGHT_AREA = 50.0` is immutable.
  - 180° Rotational Symmetry: $M[r, c] == M[14-r, 39-c]$.
- Commands:
  - JS Tests: `CI=true npm test -- --watchAll=false`
  - Rust Tests: `cargo test --manifest-path src/AI/PyRust/Cargo.toml --lib --no-default-features`
  - Build: `npm run build`
