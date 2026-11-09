//! Stockfish-inspired Whale Search Engine for Territories.
//!
//! Provides:
//! - Negamax search with Alpha-Beta window pruning (`alpha`, `beta`).
//! - Quiescence Search (QS) extending tactical loop closures and threat denial.
//! - Transposition Table (TT) probing and storage with aging and bound flags.
//! - Move ordering: TT-best move, Killer moves (`killer_moves[depth][2]`), History heuristic, and fast positional scores.
//! - Move-count beam pruning at non-root plies for strict <2.0 ms SLA guarantee.
//! - `WhaleBot`: High-performance move selection with stats tracking.

use crate::bitboard::{is_placement_empty, rect_neighbor_mask, Bitboard};
use crate::game::{
    can_close_loop, compute_voronoi_influence_v2, generate_default_v2_matrix, Board,
    HeuristicWeights, Move, Player, BOARD_HEIGHT, BOARD_WIDTH, TOTAL_CELLS,
};
use crate::tt::{TTFlag, TranspositionTable};
use crate::zobrist::hash_board;

pub const DEFAULT_WHALE_DEPTH: u8 = 3;
pub const MAX_SEARCH_DEPTH: usize = 32;

/// Maximum branches evaluated at non-root search plies (Late Move / Move-count pruning).
const MAX_PLY_BRANCHES: usize = 8;

/// Statistics gathered during a search execution.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WhaleStats {
    pub nodes_searched: usize,
    pub tt_hits: usize,
    pub q_nodes: usize,
    pub depth_reached: u8,
}

/// Stockfish-inspired AI Bot utilizing bitboards, Zobrist TT, killer moves, and quiescence search.
pub struct WhaleBot {
    pub max_depth: u8,
    pub tt: TranspositionTable,
    pub killer_moves: [[Option<Move>; 2]; MAX_SEARCH_DEPTH],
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
        self.select_move_with_score(board, player, d1, d2).map(|(mv, _)| mv)
    }

    /// Selects the best move and returns its search evaluation score.
    pub fn select_move_with_score(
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

        // 2. Iterative Deepening from depth 1 to max_depth
        for depth in 1..=self.max_depth {
            let root_hash = hash_board(board, player);
            let tt_hint = self.tt.probe(root_hash).and_then(|e| e.best_move);

            let mut ordered_moves = legal_moves.clone();
            self.order_moves_fast(&mut ordered_moves, board, player, tt_hint, 0);

            let mut current_best_mv = ordered_moves[0];
            let mut current_best_score = -f64::INFINITY;
            let mut alpha = -f64::INFINITY;
            let beta = f64::INFINITY;

            for mv in &ordered_moves {
                self.stats.nodes_searched += 1;
                let mut next_board = board.clone();
                next_board.apply_move(player, mv);
                if next_board.p1_score > 0 && next_board.p2_score > 0 {
                    next_board.apply_closed_loops();
                }
                next_board.turn += 1;
                next_board.passes = 0;

                let score = -self.negamax(
                    &next_board,
                    depth - 1,
                    -beta,
                    -alpha,
                    player.opponent(),
                    1,
                );

                if score > current_best_score {
                    current_best_score = score;
                    current_best_mv = *mv;
                }
                if score > alpha {
                    alpha = score;
                }
            }

            best_move = current_best_mv;
            best_score = current_best_score;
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

    /// Negamax search with Alpha-Beta pruning, TT caching, killer moves, and move pruning.
    fn negamax(
        &mut self,
        board: &Board,
        depth: u8,
        mut alpha: f64,
        mut beta: f64,
        player: Player,
        ply: usize,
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

        // 2. Transposition Table Probe
        let hash = hash_board(board, player);
        let mut tt_move = None;

        if let Some(entry) = self.tt.probe(hash) {
            self.stats.tt_hits += 1;
            tt_move = entry.best_move;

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

        // 4. Representative roll for lookahead plies (average sum 7)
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
            );
        }

        // 5. Fast Move Ordering
        self.order_moves_fast(&mut legal_moves, board, player, tt_move, ply);

        // 6. Branch Pruning at non-root plies to maintain <2ms budget
        let branch_limit = legal_moves.len().min(MAX_PLY_BRANCHES);

        let mut best_score = -f64::INFINITY;
        let mut best_move = None;
        let mut flag = TTFlag::UpperBound;

        for &mv in legal_moves.iter().take(branch_limit) {
            let mut next_board = board.clone();
            next_board.apply_move(player, &mv);
            if next_board.p1_score > 0 && next_board.p2_score > 0 {
                next_board.apply_closed_loops();
            }
            next_board.turn += 1;
            next_board.passes = 0;

            let score = -self.negamax(
                &next_board,
                depth - 1,
                -beta,
                -alpha,
                player.opponent(),
                ply + 1,
            );

            if score > best_score {
                best_score = score;
                best_move = Some(mv);
            }
            if score > alpha {
                alpha = score;
                flag = TTFlag::Exact;
            }
            if alpha >= beta {
                // Beta cutoff!
                flag = TTFlag::LowerBound;

                // Update killer moves
                if ply < MAX_SEARCH_DEPTH {
                    if self.killer_moves[ply][0] != Some(mv) {
                        self.killer_moves[ply][1] = self.killer_moves[ply][0];
                        self.killer_moves[ply][0] = Some(mv);
                    }
                }

                // Update history heuristic
                let p_idx = match player {
                    Player::Player1 => 0,
                    Player::Player2 => 1,
                };
                let cell_idx = mv.r * BOARD_WIDTH + mv.c;
                self.history[p_idx][cell_idx] = self.history[p_idx][cell_idx]
                    .saturating_add((depth as u32) * (depth as u32));

                break;
            }
        }

        self.tt.store(hash, depth, best_score, flag, best_move);
        best_score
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

    /// High-performance move ordering without heavy flood fills:
    /// TT best move > Killer moves > History heuristic > Fast geometric scores.
    fn order_moves_fast(
        &self,
        moves: &mut [Move],
        _board: &Board,
        player: Player,
        tt_move: Option<Move>,
        ply: usize,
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

                // 3. History heuristic
                let cell_idx = mv.r * BOARD_WIDTH + mv.c;
                let hist = self.history[p_idx][cell_idx] as f64;
                score += hist.min(100_000.0);

                // 4. Fast O(1) geometric score: area + expansion towards enemy base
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

    (score_diff * weights.weight_area * 10.0) + voronoi_delta + safe_delta + spatial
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
}
