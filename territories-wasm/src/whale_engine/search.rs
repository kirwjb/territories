use super::eval::{
    can_close_loop, default_spatial_matrix, evaluate_board_state, generate_legal_moves_for_board,
    has_sufficient_pieces_and_moderate_contact,
};
use super::tt::{TTFlag, TranspositionTable};
use super::zobrist::hash_board;
use super::{
    HeuristicWeights, WhaleBoard, WhaleMove, WhalePlayer, DEFAULT_PLY_BRANCHES,
    DEFAULT_WHALE_DEPTH, DEFAULT_WHALE_TIME_LIMIT_MS, MAX_SEARCH_DEPTH,
};
use crate::nnue::NnueModel;
use crate::types::{GameState, Move, NUM_CELLS, WIDTH, WIN_SCORE};

const ASPIRATION_DELTA: f64 = 40.0;
const SINGULAR_MARGIN: f64 = 40.0;

#[derive(Debug, Clone, Copy, Default)]
pub struct WhaleStats {
    pub nodes_searched: usize,
    pub tt_hits: usize,
    pub q_nodes: usize,
    pub depth_reached: u8,
}

pub struct IterativeSearchState {
    pub board: WhaleBoard,
    pub player: WhalePlayer,
    pub legal_moves: Vec<WhaleMove>,
    pub root_hash: u64,
    pub best_move: Option<WhaleMove>,
    pub best_score: f64,
    pub completed: bool,
}

pub struct WhaleBot {
    pub max_depth: u8,
    pub max_ply_branches: usize,
    pub time_limit_ms: u64,
    pub search_deadline_ms: f64,
    pub search_aborted: bool,
    pub allow_abort: bool,
    pub tt: TranspositionTable,
    pub killer_moves: [[Option<WhaleMove>; 2]; MAX_SEARCH_DEPTH],
    pub countermoves: [[Option<WhaleMove>; NUM_CELLS]; 2],
    pub history: [[u32; NUM_CELLS]; 2],
    pub stats: WhaleStats,
    pub weights: HeuristicWeights,
    pub matrix: [f64; NUM_CELLS],
}

impl Default for WhaleBot {
    fn default() -> Self {
        Self::new(HeuristicWeights::default(), default_spatial_matrix())
    }
}

impl WhaleBot {
    pub fn new(weights: HeuristicWeights, matrix: [f64; NUM_CELLS]) -> Self {
        Self {
            max_depth: DEFAULT_WHALE_DEPTH,
            max_ply_branches: DEFAULT_PLY_BRANCHES,
            time_limit_ms: DEFAULT_WHALE_TIME_LIMIT_MS,
            search_deadline_ms: f64::INFINITY,
            search_aborted: false,
            allow_abort: false,
            tt: TranspositionTable::default(),
            killer_moves: [[None; 2]; MAX_SEARCH_DEPTH],
            countermoves: [[None; NUM_CELLS]; 2],
            history: [[0u32; NUM_CELLS]; 2],
            stats: WhaleStats::default(),
            weights,
            matrix,
        }
    }

    pub fn reset_stats(&mut self) {
        self.stats = WhaleStats::default();
    }

    #[inline(always)]
    fn check_abort(&mut self) -> bool {
        if self.search_aborted {
            return true;
        }
        if self.allow_abort
            && ((self.stats.nodes_searched + self.stats.q_nodes) & 127) == 0
            && (crate::current_time_ms() >= self.search_deadline_ms || crate::is_search_cancelled())
        {
            self.search_aborted = true;
            return true;
        }
        false
    }

    pub fn select_move_with_score(
        &mut self,
        state: &GameState,
        nnue: &NnueModel,
        d1: u8,
        d2: u8,
    ) -> Option<(Move, f64)> {
        self.select_move_with_budget(state, nnue, d1, d2, self.time_limit_ms)
    }

    pub fn select_move_with_budget(
        &mut self,
        state: &GameState,
        nnue: &NnueModel,
        d1: u8,
        d2: u8,
        time_limit_ms: u64,
    ) -> Option<(Move, f64)> {
        let mut search = self.begin_iterative_search(state, nnue, d1, d2, time_limit_ms);
        if !search.completed {
            let max_d = self.max_depth.min(MAX_SEARCH_DEPTH as u8);
            for depth in 1..=max_d {
                if !self.run_search_depth(&mut search, depth, nnue) {
                    break;
                }
                if search.best_score >= 49_999.0 {
                    break;
                }
            }
        }
        search
            .best_move
            .map(|mv| (mv.to_move(), search.best_score))
    }

    pub fn begin_iterative_search(
        &mut self,
        state: &GameState,
        nnue: &NnueModel,
        d1: u8,
        d2: u8,
        time_limit_ms: u64,
    ) -> IterativeSearchState {
        self.reset_stats();
        self.tt.new_search();
        self.search_aborted = false;
        self.allow_abort = false;
        self.search_deadline_ms = crate::current_time_ms() + (time_limit_ms as f64);

        let (board, player) = WhaleBoard::from_game_state(state);
        let legal_moves = generate_legal_moves_for_board(&board, player, d1, d2);
        if legal_moves.is_empty() {
            return IterativeSearchState {
                board,
                player,
                legal_moves,
                root_hash: 0,
                best_move: None,
                best_score: 0.0,
                completed: true,
            };
        }
        if legal_moves.len() == 1 {
            let only_move = legal_moves[0];
            let mut next_board = board.clone();
            next_board.apply_move_and_loops(player, only_move);
            let score = evaluate_board_state(&next_board, player, &self.weights, &self.matrix, nnue);
            return IterativeSearchState {
                board,
                player,
                legal_moves,
                root_hash: 0,
                best_move: Some(only_move),
                best_score: score,
                completed: true,
            };
        }

        let root_hash = hash_board(&board, player);
        let best_move = Some(legal_moves[0]);
        IterativeSearchState {
            board,
            player,
            legal_moves,
            root_hash,
            best_move,
            best_score: -f64::INFINITY,
            completed: false,
        }
    }

    pub fn run_search_depth(
        &mut self,
        search: &mut IterativeSearchState,
        depth: u8,
        nnue: &NnueModel,
    ) -> bool {
        if search.completed || depth == 0 || (depth as usize) > MAX_SEARCH_DEPTH {
            return false;
        }
        if depth >= 2
            && (crate::current_time_ms() >= self.search_deadline_ms || crate::is_search_cancelled())
        {
            self.search_aborted = true;
            return false;
        }

        self.allow_abort = depth >= 2;
        self.search_aborted = false;

        let (mut alpha, mut beta) =
            if depth >= 2 && search.best_score.is_finite() && search.best_score.abs() < 40_000.0 {
                (
                    search.best_score - ASPIRATION_DELTA,
                    search.best_score + ASPIRATION_DELTA,
                )
            } else {
                (-f64::INFINITY, f64::INFINITY)
            };

        let mut iter_best_move;
        let mut iter_best_score;

        loop {
            let search_alpha = alpha;
            let search_beta = beta;

            let tt_hint = self.tt.probe(search.root_hash).and_then(|e| e.best_move);
            let mut ordered_moves = search.legal_moves.clone();
            self.order_moves_fast(&mut ordered_moves, &search.board, search.player, tt_hint, 0, None);

            let mut current_best_mv = ordered_moves[0];
            let mut current_best_score = -f64::INFINITY;
            let mut current_alpha = search_alpha;

            for (idx, &mv) in ordered_moves.iter().enumerate() {
                if self.allow_abort
                    && (self.search_aborted
                        || crate::current_time_ms() >= self.search_deadline_ms
                        || crate::is_search_cancelled())
                {
                    self.search_aborted = true;
                    break;
                }

                self.stats.nodes_searched += 1;
                let mut next_board = search.board.clone();
                next_board.apply_move_and_loops(search.player, mv);

                let score = if idx == 0 {
                    -self.negamax(
                        &next_board,
                        depth - 1,
                        -search_beta,
                        -current_alpha,
                        search.player.opponent(),
                        1,
                        Some(mv),
                        true,
                        nnue,
                    )
                } else {
                    let mut s = -self.negamax(
                        &next_board,
                        depth - 1,
                        -current_alpha - 1.0,
                        -current_alpha,
                        search.player.opponent(),
                        1,
                        Some(mv),
                        true,
                        nnue,
                    );
                    if !self.search_aborted && s > current_alpha && s < search_beta {
                        s = -self.negamax(
                            &next_board,
                            depth - 1,
                            -search_beta,
                            -current_alpha,
                            search.player.opponent(),
                            1,
                            Some(mv),
                            true,
                            nnue,
                        );
                    }
                    s
                };

                if self.search_aborted {
                    break;
                }

                if score > current_best_score {
                    current_best_score = score;
                    current_best_mv = mv;
                }
                if score > current_alpha {
                    current_alpha = score;
                }
                if current_alpha >= search_beta {
                    break;
                }
            }

            if self.search_aborted {
                return false;
            }

            iter_best_move = current_best_mv;
            iter_best_score = current_best_score;

            if depth >= 2 && search_alpha.is_finite() && iter_best_score <= search_alpha {
                alpha = -f64::INFINITY;
                beta = search_beta;
                continue;
            }
            if depth >= 2 && search_beta.is_finite() && iter_best_score >= search_beta {
                alpha = search_alpha;
                beta = f64::INFINITY;
                continue;
            }
            break;
        }

        search.best_move = Some(iter_best_move);
        search.best_score = iter_best_score;
        self.stats.depth_reached = depth;

        self.tt.store(
            search.root_hash,
            depth,
            iter_best_score,
            TTFlag::Exact,
            Some(iter_best_move),
        );
        true
    }

    pub fn evaluate_candidates(
        &mut self,
        state: &GameState,
        nnue: &NnueModel,
        candidates: &[Move],
        best_known: Option<(Move, f64)>,
    ) -> Vec<(Move, f64)> {
        self.evaluate_candidates_with_budget(
            state,
            nnue,
            candidates,
            best_known,
            self.time_limit_ms.min(600),
        )
    }

    pub fn evaluate_candidates_with_budget(
        &mut self,
        state: &GameState,
        nnue: &NnueModel,
        candidates: &[Move],
        best_known: Option<(Move, f64)>,
        time_limit_ms: u64,
    ) -> Vec<(Move, f64)> {
        let (board, player) = WhaleBoard::from_game_state(state);
        let target_depth = self.stats.depth_reached.saturating_sub(1).clamp(1, 5);
        let deadline = crate::current_time_ms() + (time_limit_ms as f64);

        let mut results: Vec<(Move, f64)> = candidates.iter().map(|&mv| (mv, 0.0)).collect();
        let mut pending: Vec<(usize, Move, WhaleBoard)> = Vec::new();

        for (idx, &mv) in candidates.iter().enumerate() {
            if let Some((best_mv, best_score)) = best_known {
                if best_mv == mv {
                    results[idx].1 = best_score;
                    continue;
                }
            }
            let w_mv = WhaleMove::from_move(mv);
            let mut next_board = board.clone();
            next_board.apply_move_and_loops(player, w_mv);

            if next_board.score(player) >= WIN_SCORE {
                results[idx].1 = 50_000.0;
            } else if next_board.score(player.opponent()) >= WIN_SCORE {
                results[idx].1 = -50_000.0;
            } else {
                pending.push((idx, mv, next_board));
            }
        }

        if pending.is_empty() {
            return results;
        }

        self.allow_abort = false;
        self.search_aborted = false;
        self.search_deadline_ms = f64::INFINITY;
        for &(idx, mv, ref next_board) in &pending {
            let w_mv = WhaleMove::from_move(mv);
            results[idx].1 = -self.negamax(
                next_board,
                1,
                -f64::INFINITY,
                f64::INFINITY,
                player.opponent(),
                1,
                Some(w_mv),
                true,
                nnue,
            );
        }

        self.search_deadline_ms = deadline;
        self.allow_abort = true;
        for d in 2..=target_depth {
            if crate::current_time_ms() >= deadline || crate::is_search_cancelled() {
                break;
            }
            let mut depth_scores: Vec<(usize, f64)> = Vec::with_capacity(pending.len());
            let mut aborted_pass = false;
            for &(idx, mv, ref next_board) in &pending {
                if crate::current_time_ms() >= deadline || crate::is_search_cancelled() {
                    aborted_pass = true;
                    break;
                }
                self.search_aborted = false;
                let w_mv = WhaleMove::from_move(mv);
                let s = -self.negamax(
                    next_board,
                    d,
                    -f64::INFINITY,
                    f64::INFINITY,
                    player.opponent(),
                    1,
                    Some(w_mv),
                    true,
                    nnue,
                );
                if self.search_aborted {
                    aborted_pass = true;
                    break;
                }
                depth_scores.push((idx, s));
            }
            if aborted_pass {
                break;
            }
            for (idx, s) in depth_scores {
                results[idx].1 = s;
            }
        }
        self.search_aborted = false;
        self.allow_abort = false;

        results
    }

    #[inline(always)]
    #[allow(clippy::too_many_arguments)]
    fn try_null_move(
        &mut self,
        board: &WhaleBoard,
        depth: u8,
        beta: f64,
        player: WhalePlayer,
        ply: usize,
        allow_nmp: bool,
        nnue: &NnueModel,
    ) -> Option<f64> {
        if !allow_nmp
            || ply == 0
            || depth < 3
            || board.passes != 0
            || !has_sufficient_pieces_and_moderate_contact(board)
        {
            return None;
        }
        let r_depth = depth.saturating_sub(3);
        let null_score = -self.negamax(
            board,
            r_depth,
            -beta,
            -beta + 1.0,
            player.opponent(),
            ply + 1,
            None,
            false,
            nnue,
        );
        if self.search_aborted {
            return None;
        }
        if null_score >= beta {
            Some(beta)
        } else {
            None
        }
    }

    #[inline(always)]
    #[allow(clippy::too_many_arguments)]
    fn compute_lmr_reduction(
        &self,
        board: &WhaleBoard,
        mv: WhaleMove,
        player: WhalePlayer,
        ply: usize,
        depth: u8,
        idx: usize,
        can_capture: bool,
    ) -> Option<u8> {
        if idx < 3 || depth < 2 {
            return None;
        }
        let is_capture = can_capture && can_close_loop(board, mv, player);
        let is_denial = can_capture && can_close_loop(board, mv, player.opponent());
        let is_killer = ply < MAX_SEARCH_DEPTH
            && (Some(mv) == self.killer_moves[ply][0]
                || Some(mv) == self.killer_moves[ply][1]);
        if !is_capture && !is_denial && !is_killer {
            Some(depth.saturating_sub(2))
        } else {
            None
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn negamax(
        &mut self,
        board: &WhaleBoard,
        depth: u8,
        mut alpha: f64,
        mut beta: f64,
        player: WhalePlayer,
        ply: usize,
        prev_move: Option<WhaleMove>,
        allow_nmp: bool,
        nnue: &NnueModel,
    ) -> f64 {
        self.stats.nodes_searched += 1;
        if self.check_abort() {
            return 0.0;
        }

        if board.p1_score >= WIN_SCORE {
            return if player == WhalePlayer::Player1 {
                50_000.0 - (ply as f64)
            } else {
                -50_000.0 + (ply as f64)
            };
        }
        if board.p2_score >= WIN_SCORE {
            return if player == WhalePlayer::Player2 {
                50_000.0 - (ply as f64)
            } else {
                -50_000.0 + (ply as f64)
            };
        }
        if board.passes >= 2 {
            let p_score = board.score(player) as f64;
            let opp_score = board.score(player.opponent()) as f64;
            return (p_score - opp_score) * 1000.0;
        }

        let original_alpha = alpha;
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

        if depth == 0 {
            return self.quiescence_search(board, alpha, beta, player, 1, nnue);
        }

        if let Some(nmp_score) = self.try_null_move(board, depth, beta, player, ply, allow_nmp, nnue)
        {
            return nmp_score;
        }
        if self.search_aborted {
            return 0.0;
        }

        const REP_D1: u8 = 3;
        const REP_D2: u8 = 4;
        let mut legal_moves = generate_legal_moves_for_board(board, player, REP_D1, REP_D2);

        if legal_moves.is_empty() {
            let mut pass_board = board.clone();
            pass_board.passes += 1;
            return -self.negamax(
                &pass_board,
                depth - 1,
                -beta,
                -alpha,
                player.opponent(),
                ply + 1,
                None,
                true,
                nnue,
            );
        }

        self.order_moves_fast(&mut legal_moves, board, player, tt_move, ply, prev_move);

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

                    for alt_mv in legal_moves.iter().skip(1).take(2) {
                        let mut alt_board = board.clone();
                        alt_board.apply_move_and_loops(player, *alt_mv);
                        let alt_score = -self.negamax(
                            &alt_board,
                            alt_depth,
                            -singular_beta - 1.0,
                            -singular_beta,
                            player.opponent(),
                            ply + 1,
                            Some(*alt_mv),
                            false,
                            nnue,
                        );
                        if self.search_aborted {
                            return 0.0;
                        }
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

        let branch_limit = legal_moves.len().min(self.max_ply_branches.max(1));
        let can_capture = !board.p1_bb.is_empty() && !board.p2_bb.is_empty();
        let mut best_score = -f64::INFINITY;
        let mut best_move = None;

        for (idx, &mv) in legal_moves.iter().take(branch_limit).enumerate() {
            if self.search_aborted {
                return 0.0;
            }
            let mut next_board = board.clone();
            next_board.apply_move_and_loops(player, mv);

            let score = if idx == 0 {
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
                    nnue,
                )
            } else {
                let mut s;
                if let Some(reduced_depth) =
                    self.compute_lmr_reduction(board, mv, player, ply, depth, idx, can_capture)
                {
                    s = -self.negamax(
                        &next_board,
                        reduced_depth,
                        -alpha - 1.0,
                        -alpha,
                        player.opponent(),
                        ply + 1,
                        Some(mv),
                        true,
                        nnue,
                    );
                    if !self.search_aborted && s > alpha {
                        s = -self.negamax(
                            &next_board,
                            depth - 1,
                            -alpha - 1.0,
                            -alpha,
                            player.opponent(),
                            ply + 1,
                            Some(mv),
                            true,
                            nnue,
                        );
                        if !self.search_aborted && s > alpha && s < beta {
                            s = -self.negamax(
                                &next_board,
                                depth - 1,
                                -beta,
                                -alpha,
                                player.opponent(),
                                ply + 1,
                                Some(mv),
                                true,
                                nnue,
                            );
                        }
                    }
                } else {
                    s = -self.negamax(
                        &next_board,
                        depth - 1,
                        -alpha - 1.0,
                        -alpha,
                        player.opponent(),
                        ply + 1,
                        Some(mv),
                        true,
                        nnue,
                    );
                    if !self.search_aborted && s > alpha && s < beta {
                        s = -self.negamax(
                            &next_board,
                            depth - 1,
                            -beta,
                            -alpha,
                            player.opponent(),
                            ply + 1,
                            Some(mv),
                            true,
                            nnue,
                        );
                    }
                }
                s
            };

            if self.search_aborted {
                return 0.0;
            }

            if score > best_score {
                best_score = score;
                best_move = Some(mv);
            }
            if score > alpha {
                alpha = score;
            }
            if alpha >= beta {
                let p_idx = player.index();
                if ply < MAX_SEARCH_DEPTH && self.killer_moves[ply][0] != Some(mv) {
                    self.killer_moves[ply][1] = self.killer_moves[ply][0];
                    self.killer_moves[ply][0] = Some(mv);
                }
                if let Some(prev) = prev_move {
                    let prev_cell = (prev.r as usize) * WIDTH + (prev.c as usize);
                    if prev_cell < NUM_CELLS {
                        self.countermoves[p_idx][prev_cell] = Some(mv);
                    }
                }
                let cell_idx = (mv.r as usize) * WIDTH + (mv.c as usize);
                if cell_idx < NUM_CELLS {
                    self.history[p_idx][cell_idx] = self.history[p_idx][cell_idx]
                        .saturating_add((depth as u32) * (depth as u32));
                }
                break;
            }
        }

        if self.search_aborted {
            return 0.0;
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

    fn quiescence_search(
        &mut self,
        board: &WhaleBoard,
        mut alpha: f64,
        beta: f64,
        player: WhalePlayer,
        q_depth: u8,
        nnue: &NnueModel,
    ) -> f64 {
        self.stats.q_nodes += 1;
        if self.check_abort() {
            return 0.0;
        }

        let stand_pat = evaluate_board_state(board, player, &self.weights, &self.matrix, nnue);
        if stand_pat >= beta {
            return beta;
        }
        if stand_pat > alpha {
            alpha = stand_pat;
        }
        if q_depth == 0 || board.p1_bb.is_empty() || board.p2_bb.is_empty() {
            return alpha;
        }

        let moves = generate_legal_moves_for_board(board, player, 3, 3);
        let mut tactical_moves = Vec::with_capacity(2);
        for mv in moves {
            if can_close_loop(board, mv, player) {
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
            if self.search_aborted {
                return 0.0;
            }
            let mut next_board = board.clone();
            next_board.apply_move_and_loops(player, mv);
            let score = -self.quiescence_search(
                &next_board,
                -beta,
                -alpha,
                player.opponent(),
                q_depth - 1,
                nnue,
            );
            if self.search_aborted {
                return 0.0;
            }
            if score >= beta {
                return beta;
            }
            if score > alpha {
                alpha = score;
            }
        }
        alpha
    }

    fn order_moves_fast(
        &self,
        moves: &mut [WhaleMove],
        board: &WhaleBoard,
        player: WhalePlayer,
        tt_move: Option<WhaleMove>,
        ply: usize,
        prev_move: Option<WhaleMove>,
    ) {
        let p_idx = player.index();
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
            let prev_cell = (prev.r as usize) * WIDTH + (prev.c as usize);
            if prev_cell < NUM_CELLS {
                self.countermoves[p_idx][prev_cell]
            } else {
                None
            }
        });
        let can_capture_check = !board.p1_bb.is_empty() && !board.p2_bb.is_empty();

        let mut scored: Vec<(WhaleMove, f64)> = moves
            .iter()
            .map(|&mv| {
                let mut score = 0.0;
                if Some(mv) == tt_move {
                    score += 10_000_000.0;
                }
                if Some(mv) == km0 {
                    score += 900_000.0;
                } else if Some(mv) == km1 {
                    score += 800_000.0;
                }
                if can_capture_check {
                    if can_close_loop(board, mv, player) {
                        score += 500_000.0;
                    } else if can_close_loop(board, mv, player.opponent()) {
                        score += 350_000.0;
                    }
                }
                if Some(mv) == countermove {
                    score += 200_000.0;
                }
                let cell_idx = (mv.r as usize) * WIDTH + (mv.c as usize);
                if cell_idx < NUM_CELLS {
                    score += (self.history[p_idx][cell_idx] as f64).min(100_000.0);
                }

                let area = (mv.h as f64) * (mv.w as f64);
                let min_dim = mv.h.min(mv.w);
                let compact_bonus = if min_dim >= 2 { 20.0 } else { 0.0 };
                let advance = match player {
                    WhalePlayer::Player1 => mv.c as f64,
                    WhalePlayer::Player2 => {
                        (39usize.saturating_sub((mv.c + mv.w - 1) as usize)) as f64
                    }
                };
                score += area * 100.0 + compact_bonus + advance * 15.0;
                (mv, score)
            })
            .collect();

        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        for (i, (mv, _)) in scored.into_iter().enumerate() {
            moves[i] = mv;
        }
    }
}
