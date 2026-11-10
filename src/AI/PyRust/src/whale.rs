//! Stockfish-inspired Whale 2.0 Search Engine for Territories.
//!
//! Provides:
//! - Iterative Deepening root search with narrow Aspiration Windows (`[score - delta, score + delta]`).
//! - Principal Variation Search (PVS / Negascout) with full-window PV probe and null-window late probes.
//! - Late Move Reductions (LMR) for quiet non-tactical moves late in the move ordering.
//! - Null Move Pruning (NMP) at non-root plies with moderate board contact and sufficient piece counts.
//! - Singular Extensions verifying singularly best TT moves with +1 ply search extension.
//! - Upgraded 5-tier move ordering: TT move -> Killer moves -> Enclosure captures -> Countermoves -> History heuristic.
//! - Quiescence Search (QS) extending tactical loop closures and threat denial.
//! - Transposition Table (TT) probing and storage with aging and bound flags.
//! - `WhaleBot`: High-performance move selection with stats tracking.

use crate::bitboard::{is_placement_empty, rect_neighbor_mask, Bitboard};
use crate::game::{
    can_close_loop, compute_voronoi_influence_v2, generate_default_v2_matrix, Board,
    HeuristicWeights, Move, Player, BOARD_HEIGHT, BOARD_WIDTH, PLAYER_1, PLAYER_2, TOTAL_CELLS,
};
use crate::tt::{TTFlag, TranspositionTable};
use crate::zobrist::hash_board;

pub const DEFAULT_WHALE_DEPTH: u8 = 3;
pub const MAX_SEARCH_DEPTH: usize = 32;

/// Maximum branches evaluated at non-root search plies (Late Move / Move-count pruning).
const MAX_PLY_BRANCHES: usize = 8;

/// Aspiration window delta around previous iteration's score (~35.0..50.0).
const ASPIRATION_DELTA: f64 = 40.0;

/// Singular extension margin below TT score.
const SINGULAR_MARGIN: f64 = 40.0;

/// Statistics gathered during a search execution.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WhaleStats {
    pub nodes_searched: usize,
    pub tt_hits: usize,
    pub q_nodes: usize,
    pub depth_reached: u8,
}

/// Stockfish-inspired AI Bot utilizing bitboards, Zobrist TT, killer moves, countermoves,
/// PVS, LMR, NMP, singular extensions, and quiescence search.
pub struct WhaleBot {
    pub max_depth: u8,
    pub tt: TranspositionTable,
    pub killer_moves: [[Option<Move>; 2]; MAX_SEARCH_DEPTH],
    pub countermoves: [[Option<Move>; TOTAL_CELLS]; 2],
    pub history: [[u32; TOTAL_CELLS]; 2],
    pub stats: WhaleStats,
    pub weights: HeuristicWeights,
    pub matrix: [f64; TOTAL_CELLS],
}

impl Default for WhaleBot {
    fn default() -> Self {
        Self::new(HeuristicWeights::default(), generate_default_v2_matrix())
    }
}

impl WhaleBot {
    /// Creates a new `WhaleBot` with custom weights and spatial matrix.
    pub fn new(weights: HeuristicWeights, matrix: [f64; TOTAL_CELLS]) -> Self {
        Self {
            max_depth: DEFAULT_WHALE_DEPTH,
            tt: TranspositionTable::default(),
            killer_moves: [[None; 2]; MAX_SEARCH_DEPTH],
            countermoves: [[None; TOTAL_CELLS]; 2],
            history: [[0u32; TOTAL_CELLS]; 2],
            stats: WhaleStats::default(),
            weights,
            matrix,
        }
    }

    /// Sets the maximum search depth.
    pub fn with_depth(mut self, depth: u8) -> Self {
        self.max_depth = depth.clamp(1, 16);
        self
    }

    /// Resets search statistics for a new turn.
    pub fn reset_stats(&mut self) {
        self.stats = WhaleStats::default();
    }

    /// Selects the best move for `player` given the current dice roll `(d1, d2)`.
    pub fn select_move(
        &mut self,
        board: &Board,
        player: Player,
        d1: usize,
        d2: usize,
    ) -> Option<Move> {
        self.select_move_internal(board, player, d1, d2).map(|(mv, _)| mv)
    }

    /// Selects the best move and returns its search evaluation score.
    pub fn select_move_with_score(
        &mut self,
        board: &Board,
        player: Player,
        d1: usize,
        d2: usize,
    ) -> Option<(Move, f64)> {
        self.select_move_internal(board, player, d1, d2)
    }

    /// Core search routine with Iterative Deepening, Aspiration Windows, PVS, and LMR.
    pub fn select_move_internal(
        &mut self,
        board: &Board,
        player: Player,
        d1: usize,
        d2: usize,
    ) -> Option<(Move, f64)> {
        self.reset_stats();
        self.tt.new_search();

        // 1. Generate legal moves for the root dice roll using bitboard tables
        let legal_moves = generate_legal_moves_bitboard(board, player, d1, d2);
        if legal_moves.is_empty() {
            return None;
        }

        if legal_moves.len() == 1 {
            let score = evaluate_board_state(board, player, &self.weights, &self.matrix);
            return Some((legal_moves[0], score));
        }

        let mut best_move = legal_moves[0];
        let mut best_score = -f64::INFINITY;
        let root_hash = hash_board(board, player);

        // 2. Iterative Deepening from depth 1 to max_depth
        for depth in 1..=self.max_depth {
            // Aspiration Windows:
            // For depth >= 2, use narrow aspiration window around previous iteration's score:
            // [prev_score - delta, prev_score + delta].
            // If fail low (score <= alpha), widen to [-INF, beta].
            // If fail high (score >= beta), widen to [alpha, INF].
            let (mut alpha, mut beta) = if depth >= 2 && best_score.is_finite() && best_score.abs() < 40_000.0 {
                (best_score - ASPIRATION_DELTA, best_score + ASPIRATION_DELTA)
            } else {
                (-f64::INFINITY, f64::INFINITY)
            };

            let mut iter_best_move;
            let mut iter_best_score;

            loop {
                let search_alpha = alpha;
                let search_beta = beta;

                let tt_hint = self.tt.probe(root_hash).and_then(|e| e.best_move);
                let mut ordered_moves = legal_moves.clone();
                self.order_moves_fast(&mut ordered_moves, board, player, tt_hint, 0, None);

                let mut current_best_mv = ordered_moves[0];
                let mut current_best_score = -f64::INFINITY;
                let mut current_alpha = search_alpha;

                for (idx, mv) in ordered_moves.iter().enumerate() {
                    self.stats.nodes_searched += 1;
                    let mut next_board = board.clone();
                    next_board.apply_move(player, mv);
                    if next_board.p1_score > 0 && next_board.p2_score > 0 {
                        next_board.apply_closed_loops();
                    }
                    next_board.turn += 1;
                    next_board.passes = 0;

                    let score = if idx == 0 {
                        // PV move: search with full window [alpha, beta]
                        -self.negamax(
                            &next_board,
                            depth - 1,
                            -search_beta,
                            -current_alpha,
                            player.opponent(),
                            1,
                            Some(*mv),
                            true,
                        )
                    } else {
                        // Late moves: search with null/zero window [-alpha - 1.0, -alpha]
                        let mut s = -self.negamax(
                            &next_board,
                            depth - 1,
                            -current_alpha - 1.0,
                            -current_alpha,
                            player.opponent(),
                            1,
                            Some(*mv),
                            true,
                        );

                        // If null-window search yields a score > alpha and < beta, re-search with full window
                        if s > current_alpha && s < search_beta {
                            s = -self.negamax(
                                &next_board,
                                depth - 1,
                                -search_beta,
                                -current_alpha,
                                player.opponent(),
                                1,
                                Some(*mv),
                                true,
                            );
                        }
                        s
                    };

                    if score > current_best_score {
                        current_best_score = score;
                        current_best_mv = *mv;
                    }
                    if score > current_alpha {
                        current_alpha = score;
                    }
                    if current_alpha >= search_beta {
                        break;
                    }
                }

                iter_best_move = current_best_mv;
                iter_best_score = current_best_score;

                // Check aspiration window cutoffs
                if depth >= 2 && search_alpha.is_finite() {
                    if iter_best_score <= search_alpha {
                        // Fail low: widen window to [-INF, beta]
                        alpha = -f64::INFINITY;
                        beta = search_beta;
                        continue;
                    }
                }
                if depth >= 2 && search_beta.is_finite() {
                    if iter_best_score >= search_beta {
                        // Fail high: widen window to [alpha, INF]
                        alpha = search_alpha;
                        beta = f64::INFINITY;
                        continue;
                    }
                }

                break;
            }

            best_move = iter_best_move;
            best_score = iter_best_score;
            self.stats.depth_reached = depth;

            self.tt.store(
                root_hash,
                depth,
                best_score,
                TTFlag::Exact,
                Some(best_move),
            );
        }

        Some((best_move, best_score))
    }

    /// Negamax search with Alpha-Beta pruning, PVS, LMR, NMP, Singular Extensions, TT, and killer/countermoves.
    fn negamax(
        &mut self,
        board: &Board,
        depth: u8,
        mut alpha: f64,
        mut beta: f64,
        player: Player,
        ply: usize,
        prev_move: Option<Move>,
        allow_nmp: bool,
    ) -> f64 {
        self.stats.nodes_searched += 1;

        // 1. Terminal / Victory conditions
        if board.p1_score > 300 {
            return if player == Player::Player1 {
                50_000.0 - (ply as f64)
            } else {
                -50_000.0 + (ply as f64)
            };
        }
        if board.p2_score > 300 {
            return if player == Player::Player2 {
                50_000.0 - (ply as f64)
            } else {
                -50_000.0 + (ply as f64)
            };
        }
        if board.passes >= 4 {
            let p_score = board.score(player) as f64;
            let opp_score = board.score(player.opponent()) as f64;
            return (p_score - opp_score) * 1000.0;
        }

        let original_alpha = alpha;

        // 2. Transposition Table Probe
        let hash = hash_board(board, player);
        let mut tt_move = None;
        let mut tt_score = None;
        let mut tt_depth = 0;
        let mut tt_flag = TTFlag::UpperBound;

        if let Some(entry) = self.tt.probe(hash) {
            self.stats.tt_hits += 1;
            tt_move = entry.best_move;
            tt_score = Some(entry.score);
            tt_depth = entry.depth;
            tt_flag = entry.flag;

            if entry.depth >= depth {
                match entry.flag {
                    TTFlag::Exact => return entry.score,
                    TTFlag::LowerBound => {
                        alpha = alpha.max(entry.score);
                        if alpha >= beta {
                            return entry.score;
                        }
                    }
                    TTFlag::UpperBound => {
                        beta = beta.min(entry.score);
                        if alpha >= beta {
                            return entry.score;
                        }
                    }
                }
            }
        }

        // 3. Leaf Node: Quiescence Search
        if depth == 0 {
            return self.quiescence_search(board, alpha, beta, player, 1);
        }

        // 4. Null Move Pruning (NMP):
        // At non-root plies with depth >= 3 when board has sufficient friendly pieces
        // and contact is moderate, perform a null move (pass turn) at depth - 1 - 2.
        // If score >= beta, return beta (fail-high cutoff).
        if allow_nmp
            && ply > 0
            && depth >= 3
            && board.passes == 0
            && Self::has_sufficient_pieces_and_moderate_contact(board, player)
        {
            let mut null_board = board.clone();
            null_board.passes += 1;
            null_board.turn += 1;
            let r_depth = depth.saturating_sub(3); // depth - 1 - 2
            let null_score = -self.negamax(
                &null_board,
                r_depth,
                -beta,
                -beta + 1.0,
                player.opponent(),
                ply + 1,
                None,
                false, // Prevent recursive null moves
            );
            if null_score >= beta {
                return beta;
            }
        }

        // 5. Representative roll for lookahead plies (average sum 7)
        const REP_D1: usize = 3;
        const REP_D2: usize = 4;

        let mut legal_moves = generate_legal_moves_bitboard(board, player, REP_D1, REP_D2);

        // If no legal moves, player passes
        if legal_moves.is_empty() {
            let mut pass_board = board.clone();
            pass_board.passes += 1;
            pass_board.turn += 1;
            return -self.negamax(
                &pass_board,
                depth - 1,
                -beta,
                -alpha,
                player.opponent(),
                ply + 1,
                None,
                true,
            );
        }

        // 6. Fast 5-tier Move Ordering:
        // TT move -> Killer moves -> Enclosure captures -> Countermoves -> History heuristic
        self.order_moves_fast(&mut legal_moves, board, player, tt_move, ply, prev_move);

        // 7. Singular Extensions:
        // If the TT move is tested at depth >= 4 and has a significant positive score:
        // Verify if alternative moves score much lower. If singularly best, extend depth by +1 ply.
        let mut singular_extension = 0;
        if depth >= 4
            && ply > 0
            && tt_move.is_some()
            && tt_move == Some(legal_moves[0])
            && tt_depth >= depth - 3
            && tt_flag != TTFlag::UpperBound
        {
            if let Some(s_score) = tt_score {
                if s_score > 50.0 {
                    let singular_beta = s_score - SINGULAR_MARGIN;
                    let alt_depth = depth.saturating_sub(3);
                    let mut is_singular = true;

                    // Verify top alternative moves (up to 2) score below singular_beta
                    for alt_mv in legal_moves.iter().skip(1).take(2) {
                        let mut alt_board = board.clone();
                        alt_board.apply_move(player, alt_mv);
                        if alt_board.p1_score > 0 && alt_board.p2_score > 0 {
                            alt_board.apply_closed_loops();
                        }
                        alt_board.turn += 1;
                        alt_board.passes = 0;

                        let alt_score = -self.negamax(
                            &alt_board,
                            alt_depth,
                            -singular_beta - 1.0,
                            -singular_beta,
                            player.opponent(),
                            ply + 1,
                            Some(*alt_mv),
                            false,
                        );

                        if alt_score >= singular_beta {
                            is_singular = false;
                            break;
                        }
                    }

                    if is_singular {
                        singular_extension = 1;
                    }
                }
            }
        }

        // 8. Branch Pruning at non-root plies to maintain <2ms budget
        let branch_limit = legal_moves.len().min(MAX_PLY_BRANCHES);

        let mut best_score = -f64::INFINITY;
        let mut best_move = None;

        for (idx, &mv) in legal_moves.iter().take(branch_limit).enumerate() {
            let mut next_board = board.clone();
            next_board.apply_move(player, &mv);
            if next_board.p1_score > 0 && next_board.p2_score > 0 {
                next_board.apply_closed_loops();
            }
            next_board.turn += 1;
            next_board.passes = 0;

            let score = if idx == 0 {
                // First move (PV move): search with full window [alpha, beta], applying singular extension
                let search_depth = (depth - 1) + singular_extension;
                -self.negamax(
                    &next_board,
                    search_depth,
                    -beta,
                    -alpha,
                    player.opponent(),
                    ply + 1,
                    Some(mv),
                    true,
                )
            } else {
                // Subsequent moves: check for Late Move Reductions (LMR)
                let is_capture = (board.p1_score > 0 && board.p2_score > 0)
                    && can_close_loop(board, mv.r, mv.c, mv.h, mv.w, player);
                let is_denial = (board.p1_score > 0 && board.p2_score > 0)
                    && can_close_loop(board, mv.r, mv.c, mv.h, mv.w, player.opponent());
                let is_killer = ply < MAX_SEARCH_DEPTH
                    && (Some(mv) == self.killer_moves[ply][0]
                        || Some(mv) == self.killer_moves[ply][1]);
                let is_quiet = !is_capture && !is_denial && !is_killer;

                let mut s;

                if idx >= 3 && depth >= 2 && is_quiet {
                    // LMR: Reduce depth by 1 (depth - 1 - 1) with null window
                    let reduced_depth = depth.saturating_sub(2);
                    s = -self.negamax(
                        &next_board,
                        reduced_depth,
                        -alpha - 1.0,
                        -alpha,
                        player.opponent(),
                        ply + 1,
                        Some(mv),
                        true,
                    );

                    // If reduced search beats alpha, trigger full re-search at unreduced depth!
                    if s > alpha {
                        s = -self.negamax(
                            &next_board,
                            depth - 1,
                            -alpha - 1.0,
                            -alpha,
                            player.opponent(),
                            ply + 1,
                            Some(mv),
                            true,
                        );
                        if s > alpha && s < beta {
                            s = -self.negamax(
                                &next_board,
                                depth - 1,
                                -beta,
                                -alpha,
                                player.opponent(),
                                ply + 1,
                                Some(mv),
                                true,
                            );
                        }
                    }
                } else {
                    // Standard PVS: search with null window [-alpha - 1.0, -alpha]
                    s = -self.negamax(
                        &next_board,
                        depth - 1,
                        -alpha - 1.0,
                        -alpha,
                        player.opponent(),
                        ply + 1,
                        Some(mv),
                        true,
                    );

                    // If null-window search yields score > alpha and < beta, re-search with full window
                    if s > alpha && s < beta {
                        s = -self.negamax(
                            &next_board,
                            depth - 1,
                            -beta,
                            -alpha,
                            player.opponent(),
                            ply + 1,
                            Some(mv),
                            true,
                        );
                    }
                }
                s
            };

            if score > best_score {
                best_score = score;
                best_move = Some(mv);
            }
            if score > alpha {
                alpha = score;
            }
            if alpha >= beta {
                // Beta cutoff!
                let p_idx = match player {
                    Player::Player1 => 0,
                    Player::Player2 => 1,
                };

                // Update killer moves
                if ply < MAX_SEARCH_DEPTH {
                    if self.killer_moves[ply][0] != Some(mv) {
                        self.killer_moves[ply][1] = self.killer_moves[ply][0];
                        self.killer_moves[ply][0] = Some(mv);
                    }
                }

                // Update countermoves heuristic
                if let Some(prev) = prev_move {
                    let prev_cell = prev.r * BOARD_WIDTH + prev.c;
                    if prev_cell < TOTAL_CELLS {
                        self.countermoves[p_idx][prev_cell] = Some(mv);
                    }
                }

                // Update history heuristic
                let cell_idx = mv.r * BOARD_WIDTH + mv.c;
                self.history[p_idx][cell_idx] = self.history[p_idx][cell_idx]
                    .saturating_add((depth as u32) * (depth as u32));

                break;
            }
        }

        let flag = if best_score <= original_alpha {
            TTFlag::UpperBound
        } else if best_score >= beta {
            TTFlag::LowerBound
        } else {
            TTFlag::Exact
        };

        self.tt.store(hash, depth, best_score, flag, best_move);
        best_score
    }

    /// Evaluates if board state has sufficient friendly pieces and moderate contact for NMP.
    #[inline]
    pub fn has_sufficient_pieces_and_moderate_contact(board: &Board, player: Player) -> bool {
        let p_score = board.score(player);
        let opp_score = board.score(player.opponent());
        if p_score < 20 || opp_score < 20 {
            return false;
        }

        let mut p1_max_col = 0;
        let mut p2_min_col = BOARD_WIDTH;
        for r in 0..BOARD_HEIGHT {
            let row_offset = r * BOARD_WIDTH;
            for c in 0..BOARD_WIDTH {
                let cell = board.cells[row_offset + c];
                if cell == PLAYER_1 && c > p1_max_col {
                    p1_max_col = c;
                } else if cell == PLAYER_2 && c < p2_min_col {
                    p2_min_col = c;
                }
            }
        }

        // Contact is moderate when frontlines are within 5 columns and board is not overcrowded
        p2_min_col <= p1_max_col + 5 && (p_score + opp_score) < 520
    }

    /// Quiescence Search (QS): extends search only on tactical moves (loop closures)
    /// to eliminate the horizon effect while preserving ultra-fast runtime.
    fn quiescence_search(
        &mut self,
        board: &Board,
        mut alpha: f64,
        beta: f64,
        player: Player,
        q_depth: u8,
    ) -> f64 {
        self.stats.q_nodes += 1;

        let stand_pat = evaluate_board_state(board, player, &self.weights, &self.matrix);
        if stand_pat >= beta {
            return beta;
        }
        if stand_pat > alpha {
            alpha = stand_pat;
        }

        if q_depth == 0 {
            return alpha;
        }

        // Only search tactical loop enclosures if players have scored (enclosures possible)
        if board.p1_score == 0 || board.p2_score == 0 {
            return alpha;
        }

        // Check tactical roll (3, 3)
        let moves = generate_legal_moves_bitboard(board, player, 3, 3);
        let mut tactical_moves = Vec::new();

        for mv in moves {
            if can_close_loop(board, mv.r, mv.c, mv.h, mv.w, player) {
                tactical_moves.push(mv);
                if tactical_moves.len() >= 2 {
                    break;
                }
            }
        }

        if tactical_moves.is_empty() {
            return alpha;
        }

        for mv in tactical_moves {
            let mut next_board = board.clone();
            next_board.apply_move(player, &mv);
            next_board.apply_closed_loops();
            next_board.turn += 1;
            next_board.passes = 0;

            let score = -self.quiescence_search(
                &next_board,
                -beta,
                -alpha,
                player.opponent(),
                q_depth - 1,
            );

            if score >= beta {
                return beta;
            }
            if score > alpha {
                alpha = score;
            }
        }

        alpha
    }

    /// Upgraded 5-tier move ordering:
    /// TT move -> Killer moves -> Enclosure captures -> Countermoves -> History heuristic -> Positional geometry.
    fn order_moves_fast(
        &self,
        moves: &mut [Move],
        board: &Board,
        player: Player,
        tt_move: Option<Move>,
        ply: usize,
        prev_move: Option<Move>,
    ) {
        let p_idx = match player {
            Player::Player1 => 0,
            Player::Player2 => 1,
        };

        let km0 = if ply < MAX_SEARCH_DEPTH {
            self.killer_moves[ply][0]
        } else {
            None
        };
        let km1 = if ply < MAX_SEARCH_DEPTH {
            self.killer_moves[ply][1]
        } else {
            None
        };

        let countermove = prev_move.and_then(|prev| {
            let prev_cell = prev.r * BOARD_WIDTH + prev.c;
            if prev_cell < TOTAL_CELLS {
                self.countermoves[p_idx][prev_cell]
            } else {
                None
            }
        });

        let can_capture_check = board.p1_score > 0 && board.p2_score > 0;

        let mut scored: Vec<(Move, f64)> = moves
            .iter()
            .map(|&mv| {
                let mut score = 0.0;

                // 1. TT best move priority
                if Some(mv) == tt_move {
                    score += 10_000_000.0;
                }

                // 2. Killer moves priority
                if Some(mv) == km0 {
                    score += 900_000.0;
                } else if Some(mv) == km1 {
                    score += 800_000.0;
                }

                // 3. Enclosure captures priority
                if can_capture_check {
                    if can_close_loop(board, mv.r, mv.c, mv.h, mv.w, player) {
                        score += 500_000.0;
                    } else if can_close_loop(board, mv.r, mv.c, mv.h, mv.w, player.opponent()) {
                        score += 350_000.0; // Denial of opponent enclosure
                    }
                }

                // 4. Countermoves priority
                if Some(mv) == countermove {
                    score += 200_000.0;
                }

                // 5. History heuristic
                let cell_idx = mv.r * BOARD_WIDTH + mv.c;
                let hist = self.history[p_idx][cell_idx] as f64;
                score += hist.min(100_000.0);

                // 6. Fast O(1) geometric score: area + expansion towards enemy base
                let area = (mv.h * mv.w) as f64;
                let min_dim = if mv.h < mv.w { mv.h } else { mv.w };
                let compact_bonus = if min_dim >= 2 { 20.0 } else { 0.0 };

                let advance = match player {
                    Player::Player1 => mv.c as f64,
                    Player::Player2 => (39 - (mv.c + mv.w - 1)) as f64,
                };

                score += area * 100.0 + compact_bonus + advance * 15.0;

                (mv, score)
            })
            .collect();

        // Sort descending
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

        for (i, (mv, _)) in scored.into_iter().enumerate() {
            moves[i] = mv;
        }
    }
}

/// Static evaluation of a full board state from `player` perspective.
pub fn evaluate_board_state(
    board: &Board,
    player: Player,
    weights: &HeuristicWeights,
    matrix: &[f64; TOTAL_CELLS],
) -> f64 {
    let p_score = board.score(player) as f64;
    let opp_score = board.score(player.opponent()) as f64;
    let score_diff = p_score - opp_score;

    if p_score > 300.0 {
        return 50_000.0;
    }
    if opp_score > 300.0 {
        return -50_000.0;
    }

    // Voronoi influence field over the whole board
    let field = compute_voronoi_influence_v2(board, 0, 0, 0, 0, Player::Player2, matrix);

    let (voronoi_delta, safe_delta, spatial) = match player {
        Player::Player2 => (
            ((field.p2_territory - field.p1_territory) as f64) * weights.weight_voronoi_delta,
            ((field.p2_safe_territory - field.p1_safe_territory) as f64) * weights.weight_safe_territory,
            field.spatial_score * weights.weight_spatial_matrix,
        ),
        Player::Player1 => (
            ((field.p1_territory - field.p2_territory) as f64) * weights.weight_voronoi_delta,
            ((field.p1_safe_territory - field.p2_safe_territory) as f64) * weights.weight_safe_territory,
            -field.spatial_score * weights.weight_spatial_matrix,
        ),
    };

    let hce = (score_diff * weights.weight_area * 10.0) + voronoi_delta + safe_delta + spatial;

    // Hybrid evaluation with Whale 3.0 Stockfish NNUE:
    let model = crate::nnue::get_default_model();
    let mut acc = crate::nnue::NnueAccumulator::new(model);
    let mut friendly_cells = Vec::with_capacity(300);
    let mut enemy_cells = Vec::with_capacity(300);
    let opp = player.opponent();
    for i in 0..TOTAL_CELLS {
        let c = board.cells[i];
        if c == player.cell_value() {
            friendly_cells.push(i);
        } else if c == opp.cell_value() {
            enemy_cells.push(i);
        }
    }
    acc.update_add(model, &friendly_cells, true);
    acc.update_add(model, &enemy_cells, false);
    let nnue_score = model.forward(&acc) * 100.0;

    0.85 * nnue_score + 0.15 * hce
}

/// Generates all legal moves for `(d1, d2)` using bitboard tables for O(1) checks.
pub fn generate_legal_moves_bitboard(
    board: &Board,
    player: Player,
    d1: usize,
    d2: usize,
) -> Vec<Move> {
    let occupied = Bitboard::from_board_occupied(board);
    let friendly = Bitboard::from_board_player(board, player);
    let score = board.score(player);

    let mut moves = Vec::new();
    generate_moves_single_bb(&occupied, &friendly, player, score, d1, d2, &mut moves);
    if d1 != d2 {
        generate_moves_single_bb(&occupied, &friendly, player, score, d2, d1, &mut moves);
    }
    moves
}

#[inline(always)]
fn generate_moves_single_bb(
    occupied: &Bitboard,
    friendly: &Bitboard,
    player: Player,
    score: u16,
    h: usize,
    w: usize,
    moves: &mut Vec<Move>,
) {
    if h > BOARD_HEIGHT || w > BOARD_WIDTH {
        return;
    }

    if score == 0 {
        let (r, c) = match player {
            Player::Player1 => (0, 0),
            Player::Player2 => (BOARD_HEIGHT - h, BOARD_WIDTH - w),
        };
        if is_placement_empty(occupied, r, c, h, w) {
            moves.push(Move::new(r, c, h, w));
        }
        return;
    }

    let max_r = BOARD_HEIGHT - h;
    let max_c = BOARD_WIDTH - w;
    for r in 0..=max_r {
        for c in 0..=max_c {
            if is_placement_empty(occupied, r, c, h, w) {
                let n_mask = rect_neighbor_mask(r, c, h, w);
                if friendly.intersects(&n_mask) {
                    moves.push(Move::new(r, c, h, w));
                }
            }
        }
    }
}

/// Helper to select a move using WhaleBot.
pub fn select_move_whale(
    board: &Board,
    player: Player,
    d1: usize,
    d2: usize,
    weights: &HeuristicWeights,
    matrix: &[f64; TOTAL_CELLS],
) -> Option<Move> {
    let mut bot = WhaleBot::new(weights.clone(), *matrix);
    bot.select_move(board, player, d1, d2)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_legal_moves_bitboard_exact_match_with_board() {
        let mut board = Board::new();
        // Opening moves
        let moves_bb = generate_legal_moves_bitboard(&board, Player::Player1, 2, 3);
        let moves_orig = board.generate_legal_moves(Player::Player1, 2, 3);
        assert_eq!(moves_bb, moves_orig);

        // Midgame moves
        board.cells[0] = 1;
        board.p1_score = 1;
        let moves_bb_mid = generate_legal_moves_bitboard(&board, Player::Player1, 1, 2);
        let moves_orig_mid = board.generate_legal_moves(Player::Player1, 1, 2);
        assert_eq!(moves_bb_mid, moves_orig_mid);
    }

    #[test]
    fn test_whale_bot_move_selection_and_stats() {
        let board = Board::new();
        let mut bot = WhaleBot::default().with_depth(2);

        let result = bot.select_move_with_score(&board, Player::Player1, 2, 3);
        assert!(result.is_some());
        let (mv, score) = result.unwrap();

        // P1 first move must be at (0, 0)
        assert_eq!(mv.r, 0);
        assert_eq!(mv.c, 0);
        assert!(bot.stats.nodes_searched > 0);
        assert!(bot.stats.depth_reached >= 1);
        println!(
            "Whale selected: {:?}, score: {}, nodes: {}, tt_hits: {}",
            mv, score, bot.stats.nodes_searched, bot.stats.tt_hits
        );
    }

    #[test]
    fn test_whale_full_simulation_vs_greedy() {
        use crate::game::{simulate_match, BotType};

        let res = simulate_match(
            BotType::Whale,
            BotType::Greedy,
            Some(42),
            30,
            None,
            None,
            None,
            None,
        );
        assert!(res.turns > 0);
        assert!(res.p1_score > 0);
        assert!(res.p2_score > 0);
    }

    #[test]
    fn test_whale_bot_killer_moves_and_history() {
        let mut board = Board::new();
        board.cells[0] = 1;
        board.cells[1] = 1;
        board.p1_score = 2;
        board.cells[598] = 2;
        board.cells[599] = 2;
        board.p2_score = 2;

        let mut bot = WhaleBot::default().with_depth(2);
        let res = bot.select_move_with_score(&board, Player::Player1, 2, 2);
        assert!(res.is_some());
        assert!(bot.stats.nodes_searched > 1);
    }

    #[test]
    fn test_whale_bot_aspiration_windows() {
        let mut board = Board::new();
        // Setup small territories
        for i in 0..10 {
            board.cells[i] = 1;
            board.cells[599 - i] = 2;
        }
        board.p1_score = 10;
        board.p2_score = 10;

        let mut bot = WhaleBot::default().with_depth(3);
        let res = bot.select_move_internal(&board, Player::Player1, 2, 3);
        assert!(res.is_some());
        let (mv, score) = res.unwrap();
        assert!(score.is_finite());
        assert!(bot.stats.depth_reached == 3);
        assert!(bot.stats.nodes_searched > 0);
        println!("Aspiration window search finished with mv: {:?}, score: {}", mv, score);
    }

    #[test]
    fn test_whale_bot_countermoves_and_move_ordering() {
        let mut board = Board::new();
        board.cells[0] = 1;
        board.p1_score = 1;
        board.cells[599] = 2;
        board.p2_score = 1;

        let mut bot = WhaleBot::default().with_depth(2);
        let prev_mv = Move::new(14, 38, 1, 2);
        let cell = prev_mv.r * BOARD_WIDTH + prev_mv.c;
        let counter_mv = Move::new(0, 1, 1, 2);
        bot.countermoves[0][cell] = Some(counter_mv);

        let mut moves = vec![Move::new(1, 0, 2, 1), counter_mv];
        bot.order_moves_fast(&mut moves, &board, Player::Player1, None, 1, Some(prev_mv));

        // Countermove must be ordered first
        assert_eq!(moves[0], counter_mv);
    }

    #[test]
    fn test_whale_bot_nmp_condition() {
        let mut board = Board::new();
        assert!(!WhaleBot::has_sufficient_pieces_and_moderate_contact(&board, Player::Player1));

        // Place sufficient pieces with moderate contact
        for r in 0..5 {
            for c in 0..5 {
                board.cells[r * BOARD_WIDTH + c] = 1;
            }
            for c in 8..13 {
                board.cells[r * BOARD_WIDTH + c] = 2;
            }
        }
        board.p1_score = 25;
        board.p2_score = 25;

        // p1_max_col = 4, p2_min_col = 8: contact delta = 4 <= 5
        assert!(WhaleBot::has_sufficient_pieces_and_moderate_contact(&board, Player::Player1));
    }

    #[test]
    fn test_whale_bot_pvs_lmr_and_singular_extension() {
        let mut board = Board::new();
        for r in 0..3 {
            for c in 0..4 {
                board.cells[r * BOARD_WIDTH + c] = 1;
            }
            for c in 10..14 {
                board.cells[r * BOARD_WIDTH + c] = 2;
            }
        }
        board.p1_score = 12;
        board.p2_score = 12;

        let mut bot = WhaleBot::default().with_depth(4);
        let res = bot.select_move_internal(&board, Player::Player1, 2, 2);
        assert!(res.is_some());
        assert!(bot.stats.depth_reached >= 3);
        assert!(bot.stats.nodes_searched > 5);
    }
}
