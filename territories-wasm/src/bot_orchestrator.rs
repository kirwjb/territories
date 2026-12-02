use std::collections::HashSet;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;

use crate::bitboard::{apply_move, legal_moves};
use crate::search::{
    prepare_2ply_expectimax_leaves_with_channels,
    prepare_3ply_expectimax_leaves_with_channels, score_2ply_expectimax_plan,
    score_3ply_expectimax_plan, xhigh_arbitrate_detailed, ArbitrationBreakdown,
    HeuristicCandidatePolicy,
};
use crate::topology::{
    bitboard_to_rows, encode_tensor, extract_features,
};
use crate::types::{
    DiceRoll, EffortLevel, EffortSearchConfig, GameState, Move, DICE_OUTCOMES, HEIGHT,
    NUM_CELLS, REP_DICE_BUCKETS, TENSOR_SIZE, WIN_SCORE,
};
use crate::whale_engine::WhaleBot;
use crate::{
    apply_move_core, ort_bridge_infer, pass_turn_core, state_to_afterstate,
    ArbitrationTelemetryDTO, CandidateTelemetryDTO, EngineRuntime, ModelCapabilities, Placement,
    PositionTelemetryDTO, ENGINE,
};

struct SearchOutcome {
    chosen: Option<Move>,
    cnn_1ply: Vec<(Move, f32)>,
    cnn_2ply: Option<Vec<(Move, f32)>>,
    arb: Option<ArbitrationBreakdown>,
}

fn to_placement(mv: Move) -> Placement {
    Placement {
        x: mv.x,
        y: mv.y,
        w: mv.w,
        h: mv.h,
    }
}

async fn infer_ort_scores(flat_tensor: &[f32], batch_size: usize) -> Result<Vec<f32>, JsValue> {
    if batch_size == 0 {
        return Ok(Vec::new());
    }
    let promise = ort_bridge_infer(flat_tensor, batch_size);
    let js_scores = JsFuture::from(promise).await?;
    let scores_array = js_sys::Float32Array::new(&js_scores);
    let scores = scores_array.to_vec();
    if scores.len() != batch_size {
        return Err(JsValue::from_str(&format!(
            "Inference score length mismatch: expected {}, got {}",
            batch_size,
            scores.len()
        )));
    }
    Ok(scores)
}

async fn infer_ort_scores_chunked(
    flat_tensor: &[f32],
    batch_size: usize,
    tensor_size: usize,
    chunk_leaves: usize,
    deadline_ms: f64,
    first_mandatory: bool,
    ms_per_leaf: &mut f64,
) -> Result<Option<Vec<f32>>, JsValue> {
    if batch_size == 0 {
        return Ok(Some(Vec::new()));
    }
    let chunk = chunk_leaves.max(1);
    let mut all_scores = Vec::with_capacity(batch_size);
    let mut start = 0usize;

    while start < batch_size {
        let count = (batch_size - start).min(chunk);
        if !first_mandatory || start > 0 {
            if crate::is_search_cancelled() {
                return Ok(None);
            }
            let remaining = deadline_ms - crate::current_time_ms();
            let est_ms = (count as f64) * (*ms_per_leaf);
            if remaining <= 15.0 || est_ms > remaining + 20.0 {
                return Ok(None);
            }
        }

        let t0 = crate::current_time_ms();
        let slice = &flat_tensor[start * tensor_size..(start + count) * tensor_size];
        let scores = infer_ort_scores(slice, count).await?;
        let dt = (crate::current_time_ms() - t0).max(0.5);
        let obs = dt / (count as f64);
        *ms_per_leaf = if *ms_per_leaf <= 0.0 {
            obs
        } else {
            (*ms_per_leaf) * 0.6 + obs * 0.4
        };
        all_scores.extend_from_slice(&scores);
        start += count;
    }

    Ok(Some(all_scores))
}

async fn run_cnn_1ply_budgeted(
    state: &GameState,
    _dice: DiceRoll,
    moves: &[Move],
    beam_k: usize,
    deadline_ms: f64,
    ms_per_leaf: &mut f64,
    _caps: ModelCapabilities,
) -> Result<(Option<Move>, Vec<(Move, f32)>), JsValue> {
    if moves.is_empty() {
        return Ok((None, Vec::new()));
    }
    for &m in moves {
        let after = apply_move(state, m);
        if after.my_score >= WIN_SCORE {
            return Ok((Some(m), vec![(m, 1.0)]));
        }
    }

    let candidates = HeuristicCandidatePolicy::policy_top_k(state, moves, beam_k);
    let tensor_size = TENSOR_SIZE;
    let mut flat = Vec::with_capacity(candidates.len() * tensor_size);
    for &m in &candidates {
        let after = apply_move(state, m);
        let feat = extract_features(&after);
        flat.extend_from_slice(&encode_tensor(&after, &feat));
    }

    let mut pairs = Vec::with_capacity(candidates.len());
    let chunk = 48usize;
    let mut start = 0usize;
    while start < candidates.len() {
        let count = (candidates.len() - start).min(chunk);
        if start > 0 {
            if crate::is_search_cancelled() {
                break;
            }
            let remaining = deadline_ms - crate::current_time_ms();
            let est_ms = (count as f64) * (*ms_per_leaf);
            if remaining <= 20.0 || est_ms > remaining + 20.0 {
                break;
            }
        }
        let t0 = crate::current_time_ms();
        let slice = &flat[start * tensor_size..(start + count) * tensor_size];
        let scores = infer_ort_scores(slice, count).await?;
        let dt = (crate::current_time_ms() - t0).max(0.5);
        *ms_per_leaf = (*ms_per_leaf) * 0.6 + (dt / (count as f64)) * 0.4;
        for (i, &score) in scores.iter().enumerate() {
            pairs.push((candidates[start + i], score));
        }
        start += count;
    }

    pairs.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let best = pairs.first().map(|&(m, _)| m);
    Ok((best, pairs))
}

async fn run_cnn_progressive_expectimax(
    snapshot: &GameState,
    dice: DiceRoll,
    config: EffortSearchConfig,
    deadline_ms: f64,
    collect_tel: bool,
    caps: ModelCapabilities,
) -> Result<SearchOutcome, JsValue> {
    let moves = legal_moves(snapshot, dice);
    if moves.is_empty() {
        return Ok(SearchOutcome {
            chosen: None,
            cnn_1ply: Vec::new(),
            cnn_2ply: None,
            arb: None,
        });
    }

    for &m in &moves {
        if apply_move(snapshot, m).my_score >= WIN_SCORE {
            return Ok(SearchOutcome {
                chosen: Some(m),
                cnn_1ply: if collect_tel { vec![(m, 1.0)] } else { Vec::new() },
                cnn_2ply: if collect_tel { Some(vec![(m, 1.0)]) } else { None },
                arb: None,
            });
        }
    }

    if moves.len() == 1 {
        let mv = moves[0];
        let mut ms_per_leaf = 1.1;
        let (_, pairs1) = if collect_tel {
            run_cnn_1ply_budgeted(snapshot, dice, &moves, 1, deadline_ms, &mut ms_per_leaf, caps).await?
        } else {
            (Some(mv), Vec::new())
        };
        return Ok(SearchOutcome {
            chosen: Some(mv),
            cnn_1ply: pairs1,
            cnn_2ply: None,
            arb: None,
        });
    }

    let mut ms_per_leaf = 1.1;
    let (best1, pairs1) =
        run_cnn_1ply_budgeted(snapshot, dice, &moves, config.beam_k, deadline_ms, &mut ms_per_leaf, caps)
            .await?;
    if pairs1.is_empty() {
        return Ok(SearchOutcome {
            chosen: best1,
            cnn_1ply: Vec::new(),
            cnn_2ply: None,
            arb: None,
        });
    }

    let mut best_2ply: Option<Vec<(Move, f32)>> = None;
    let tensor_size = caps.channels * NUM_CELLS;

    let anchor_k = pairs1.len().min(4);
    let mut anchor_moves: Vec<Move> = pairs1.iter().take(anchor_k).map(|&(m, _)| m).collect();
    if !snapshot.my_bb.is_empty() && !snapshot.opp_bb.is_empty() {
        let my_rows = bitboard_to_rows(&snapshot.my_bb);
        let mut best_cap: Option<(Move, u16)> = None;
        for &(m, _) in &pairs1 {
            let (_, cap_cells, _) =
                HeuristicCandidatePolicy::score_move_details(snapshot, m, true, &my_rows);
            if cap_cells > 0 && best_cap.map_or(true, |(_, bc)| cap_cells > bc) {
                best_cap = Some((m, cap_cells));
            }
        }
        if let Some((cap_mv, _)) = best_cap {
            if !anchor_moves.contains(&cap_mv) {
                if anchor_moves.len() >= anchor_k && !anchor_moves.is_empty() {
                    anchor_moves.pop();
                }
                anchor_moves.push(cap_mv);
            }
        }
    }
    let plan_a = prepare_2ply_expectimax_leaves_with_channels(
        snapshot,
        &anchor_moves,
        3,
        &REP_DICE_BUCKETS,
        caps.channels,
    );
    if plan_a.batch_size == 0 {
        best_2ply = Some(score_2ply_expectimax_plan(&plan_a, &[]));
    } else if let Some(scores_a) = infer_ort_scores_chunked(
        &plan_a.flat_tensor,
        plan_a.batch_size,
        tensor_size,
        96,
        deadline_ms,
        true,
        &mut ms_per_leaf,
    )
    .await?
    {
        best_2ply = Some(score_2ply_expectimax_plan(&plan_a, &scores_a));
    }

    let mut ordered_pool: Vec<Move> = Vec::with_capacity(config.pre_prune_k.min(pairs1.len()));
    if let Some(ref r2) = best_2ply {
        for &(m, _) in r2 {
            if ordered_pool.len() < config.pre_prune_k && !ordered_pool.contains(&m) {
                ordered_pool.push(m);
            }
        }
    }
    for &(m, _) in &pairs1 {
        if ordered_pool.len() >= config.pre_prune_k {
            break;
        }
        if !ordered_pool.contains(&m) {
            ordered_pool.push(m);
        }
    }

    let mut wave_b_scores: Vec<(Move, f32)> = Vec::with_capacity(ordered_pool.len());
    let promote_min_b = anchor_k.min(ordered_pool.len());
    let mut wave_b_completed = true;
    for &mv in &ordered_pool {
        if crate::is_search_cancelled() {
            wave_b_completed = false;
            break;
        }
        let plan = prepare_2ply_expectimax_leaves_with_channels(
            snapshot,
            &[mv],
            3,
            &DICE_OUTCOMES,
            caps.channels,
        );
        let scores = if plan.batch_size == 0 {
            Some(Vec::new())
        } else {
            infer_ort_scores_chunked(
                &plan.flat_tensor,
                plan.batch_size,
                tensor_size,
                64,
                deadline_ms,
                false,
                &mut ms_per_leaf,
            )
            .await?
        };
        match scores {
            Some(sc) => {
                let ranked = score_2ply_expectimax_plan(&plan, &sc);
                if let Some(&item) = ranked.first() {
                    wave_b_scores.push(item);
                }
                if wave_b_scores.len() >= promote_min_b {
                    let mut sorted = wave_b_scores.clone();
                    sorted.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
                    best_2ply = Some(sorted);
                }
            }
            None => {
                wave_b_completed = false;
                break;
            }
        }
    }

    if wave_b_completed && config.opp_top_k > 3 {
        let wide_pool: Vec<Move> = best_2ply
            .as_ref()
            .unwrap_or(&pairs1)
            .iter()
            .take(12)
            .map(|&(m, _)| m)
            .collect();
        let promote_min_c = wide_pool.len().min(6);
        let mut wave_c_scores: Vec<(Move, f32)> = Vec::with_capacity(wide_pool.len());
        let mut wave_c_completed = true;
        for &mv in &wide_pool {
            if crate::is_search_cancelled() {
                wave_c_completed = false;
                break;
            }
            let plan = prepare_2ply_expectimax_leaves_with_channels(
                snapshot,
                &[mv],
                config.opp_top_k,
                &DICE_OUTCOMES,
                caps.channels,
            );
            let scores = if plan.batch_size == 0 {
                Some(Vec::new())
            } else {
                infer_ort_scores_chunked(
                    &plan.flat_tensor,
                    plan.batch_size,
                    tensor_size,
                    64,
                    deadline_ms,
                    false,
                    &mut ms_per_leaf,
                )
                .await?
            };
            match scores {
                Some(sc) => {
                    let ranked = score_2ply_expectimax_plan(&plan, &sc);
                    if let Some(&item) = ranked.first() {
                        wave_c_scores.push(item);
                    }
                    if wave_c_scores.len() >= promote_min_c {
                        let mut sorted = wave_c_scores.clone();
                        if let Some(ref prev) = best_2ply {
                            for &(pm, ps) in prev {
                                if !sorted.iter().any(|&(cm, _)| cm == pm) {
                                    sorted.push((pm, ps));
                                }
                            }
                        }
                        let prefix_len = wave_c_scores.len();
                        sorted[..prefix_len]
                            .sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
                        best_2ply = Some(sorted);
                    }
                }
                None => {
                    wave_c_completed = false;
                    break;
                }
            }
        }
        let _ = wave_c_completed;
    }

    let tiers_3ply: [(&[(u8, u8, f32)], usize, &[(u8, u8, f32)], usize, usize); 7] = [
        (&REP_DICE_BUCKETS, 3, &REP_DICE_BUCKETS, 2, 4),
        (&REP_DICE_BUCKETS, 4, &REP_DICE_BUCKETS, 3, 6),
        (&DICE_OUTCOMES, 3, &REP_DICE_BUCKETS, 2, 6),
        (&DICE_OUTCOMES, 4, &REP_DICE_BUCKETS, 3, 8),
        (&DICE_OUTCOMES, 5, &DICE_OUTCOMES, 3, 8),
        (&DICE_OUTCOMES, 6, &DICE_OUTCOMES, 4, 10),
        (&DICE_OUTCOMES, 8, &DICE_OUTCOMES, 6, 12),
    ];

    for &(d1_b, opp_k, d2_b, my2_k, top_n) in &tiers_3ply {
        if crate::is_search_cancelled() || crate::current_time_ms() >= deadline_ms - 25.0 {
            break;
        }
        let pool: Vec<Move> = best_2ply
            .as_ref()
            .unwrap_or(&pairs1)
            .iter()
            .take(top_n)
            .map(|&(m, _)| m)
            .collect();
        if pool.is_empty() {
            break;
        }
        let mut tier_scores: Vec<(Move, f32)> = Vec::with_capacity(pool.len());
        let mut tier_ok = true;
        for &mv in &pool {
            let plan3 = prepare_3ply_expectimax_leaves_with_channels(
                snapshot,
                &[mv],
                d1_b,
                opp_k,
                d2_b,
                my2_k,
                caps.channels,
            );
            let scores3 = if plan3.batch_size == 0 {
                Some(Vec::new())
            } else {
                infer_ort_scores_chunked(
                    &plan3.flat_tensor,
                    plan3.batch_size,
                    tensor_size,
                    64,
                    deadline_ms,
                    false,
                    &mut ms_per_leaf,
                )
                .await?
            };
            match scores3 {
                Some(sc) => {
                    let ranked = score_3ply_expectimax_plan(&plan3, &sc);
                    if let Some(&item) = ranked.first() {
                        tier_scores.push(item);
                    }
                }
                None => {
                    tier_ok = false;
                    break;
                }
            }
        }
        if !tier_ok {
            break;
        }
        tier_scores.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        if let Some(ref prev) = best_2ply {
            for &(pm, ps) in prev {
                if !tier_scores.iter().any(|&(tm, _)| tm == pm) {
                    tier_scores.push((pm, ps));
                }
            }
        }
        best_2ply = Some(tier_scores);
    }

    let chosen = best_2ply
        .as_ref()
        .and_then(|r| r.first().map(|&(m, _)| m))
        .or_else(|| pairs1.first().map(|&(m, _)| m));

    Ok(SearchOutcome {
        chosen,
        cnn_1ply: if collect_tel { pairs1 } else { Vec::new() },
        cnn_2ply: if collect_tel { best_2ply } else { None },
        arb: None,
    })
}

fn make_candidate_dto(
    snapshot: &GameState,
    mv: Move,
    check_loops: bool,
    my_rows: &[u64; HEIGHT],
    p1_prob: Option<f32>,
    p2_prob: Option<f32>,
    final_score: Option<f32>,
    selected: bool,
) -> CandidateTelemetryDTO {
    let (h_score, cap_cells, cap_bonus) =
        HeuristicCandidatePolicy::score_move_details(snapshot, mv, check_loops, my_rows);
    CandidateTelemetryDTO {
        x: mv.x,
        y: mv.y,
        w: mv.w,
        h: mv.h,
        heuristic_score: h_score,
        capture_cells: cap_cells,
        capture_bonus: cap_bonus,
        p1_prob,
        p2_prob,
        aux_score: None,
        aux_sigmoid: None,
        vetoed: false,
        penalty: 0.0,
        final_score,
        selected,
    }
}

pub(crate) fn build_telemetry(
    snapshot: &GameState,
    chosen: Option<Move>,
    moved_player: u8,
    cnn_1ply: &[(Move, f32)],
    cnn_2ply: Option<&[(Move, f32)]>,
    arb: Option<&ArbitrationBreakdown>,
    caps: ModelCapabilities,
) -> PositionTelemetryDTO {
    let check_loops = !snapshot.my_bb.is_empty() && !snapshot.opp_bb.is_empty();
    let my_rows = if check_loops {
        bitboard_to_rows(&snapshot.my_bb)
    } else {
        [0u64; HEIGHT]
    };

    let (channels_flat, risk_map) = match chosen {
        Some(mv) => {
            let after = apply_move(snapshot, mv);
            let feat = extract_features(&after);
            (encode_tensor(&after, &feat).to_vec(), feat.p_seal_opp.to_vec())
        }
        None => {
            let after = state_to_afterstate(snapshot);
            let feat = extract_features(&after);
            (encode_tensor(&after, &feat).to_vec(), feat.p_seal_opp.to_vec())
        }
    };

    let mut seen: HashSet<Move> = HashSet::new();
    let mut candidates: Vec<CandidateTelemetryDTO> = Vec::new();

    if let Some(ab) = arb {
        for c in &ab.candidates {
            seen.insert(c.mv);
            candidates.push(CandidateTelemetryDTO {
                x: c.mv.x,
                y: c.mv.y,
                w: c.mv.w,
                h: c.mv.h,
                heuristic_score: c.heuristic_score,
                capture_cells: c.capture_cells,
                capture_bonus: c.capture_bonus,
                p1_prob: c.p_cnn_1,
                p2_prob: c.p_cnn_2,
                aux_score: c.aux_score,
                aux_sigmoid: c.aux_sigmoid,
                vetoed: c.vetoed,
                penalty: c.penalty,
                final_score: Some(c.final_score),
                selected: c.selected,
            });
        }
        if let Some(ranked2) = cnn_2ply {
            for &(mv, p2) in ranked2 {
                if !seen.insert(mv) {
                    continue;
                }
                let p1 = cnn_1ply.iter().find(|&&(m, _)| m == mv).map(|&(_, s)| s);
                candidates.push(make_candidate_dto(
                    snapshot,
                    mv,
                    check_loops,
                    &my_rows,
                    p1,
                    Some(p2),
                    None,
                    chosen == Some(mv),
                ));
            }
        }
        for &(mv, p1) in cnn_1ply {
            if !seen.insert(mv) {
                continue;
            }
            candidates.push(make_candidate_dto(
                snapshot,
                mv,
                check_loops,
                &my_rows,
                Some(p1),
                None,
                None,
                chosen == Some(mv),
            ));
        }
    } else if let Some(ranked2) = cnn_2ply {
        for &(mv, p2) in ranked2 {
            seen.insert(mv);
            let p1 = cnn_1ply.iter().find(|&&(m, _)| m == mv).map(|&(_, s)| s);
            candidates.push(make_candidate_dto(
                snapshot,
                mv,
                check_loops,
                &my_rows,
                p1,
                Some(p2),
                Some(p2),
                chosen == Some(mv),
            ));
        }
        for &(mv, p1) in cnn_1ply {
            if !seen.insert(mv) {
                continue;
            }
            candidates.push(make_candidate_dto(
                snapshot,
                mv,
                check_loops,
                &my_rows,
                Some(p1),
                None,
                None,
                chosen == Some(mv),
            ));
        }
    } else {
        for &(mv, p1) in cnn_1ply {
            candidates.push(make_candidate_dto(
                snapshot,
                mv,
                check_loops,
                &my_rows,
                Some(p1),
                None,
                Some(p1),
                chosen == Some(mv),
            ));
        }
    }

    let arbitration = arb.map(|ab| ArbitrationTelemetryDTO {
        status: ab.status.clone(),
        primary_move: Some(to_placement(ab.primary_move)),
        aux_move: Some(to_placement(ab.aux_move)),
        veto_reason: ab.veto_reason.clone(),
    });

    let mover_prob = chosen
        .and_then(|mv| {
            cnn_2ply
                .and_then(|r2| r2.iter().find(|&&(m, _)| m == mv).map(|&(_, p)| p))
                .or_else(|| cnn_1ply.iter().find(|&&(m, _)| m == mv).map(|&(_, p)| p))
        })
        .unwrap_or(0.5);

    let eval_win_prob = if moved_player == 1 {
        mover_prob
    } else {
        1.0 - mover_prob
    };

    PositionTelemetryDTO {
        model_version: caps.model_version_label().to_string(),
        channels_flat,
        risk_map,
        candidates,
        arbitration,
        eval_win_prob,
        perspective_player: 1,
    }
}

async fn resolve_consensus(
    snapshot: &GameState,
    mut cnn_ranked: Vec<(Move, f32)>,
    pairs1: Vec<(Move, f32)>,
    has_2ply: bool,
    whale_res: Option<(Move, f64)>,
    total_deadline: f64,
    collect_tel: bool,
    caps: ModelCapabilities,
) -> Result<SearchOutcome, JsValue> {
    match whale_res {
        None => {
            let mv_opt = cnn_ranked.first().map(|&(m, _)| m);
            Ok(SearchOutcome {
                chosen: mv_opt,
                cnn_1ply: if collect_tel { pairs1 } else { Vec::new() },
                cnn_2ply: if collect_tel && has_2ply { Some(cnn_ranked) } else { None },
                arb: None,
            })
        }
        Some((m_whale, s_whale)) => {
            if cnn_ranked[0].0 == m_whale && !collect_tel {
                return Ok(SearchOutcome {
                    chosen: Some(m_whale),
                    cnn_1ply: Vec::new(),
                    cnn_2ply: None,
                    arb: None,
                });
            }

            if !cnn_ranked.iter().any(|&(m, _)| m == m_whale) {
                let extra_plan = prepare_2ply_expectimax_leaves_with_channels(
                    snapshot,
                    &[m_whale],
                    3,
                    &REP_DICE_BUCKETS,
                    caps.channels,
                );
                let extra_scores =
                    infer_ort_scores(&extra_plan.flat_tensor, extra_plan.batch_size).await?;
                let extra_ranked = score_2ply_expectimax_plan(&extra_plan, &extra_scores);
                if let Some(&item) = extra_ranked.first() {
                    cnn_ranked.push(item);
                }
            }

            let mut union_moves: Vec<Move> =
                cnn_ranked.iter().take(4).map(|&(m, _)| m).collect();
            if !union_moves.contains(&m_whale) {
                union_moves.push(m_whale);
            }
            if !snapshot.my_bb.is_empty() && !snapshot.opp_bb.is_empty() {
                let my_rows = bitboard_to_rows(&snapshot.my_bb);
                let mut best_cap: Option<(Move, u16)> = None;
                for &(m, _) in &cnn_ranked {
                    let (_, cap_cells, _) =
                        HeuristicCandidatePolicy::score_move_details(snapshot, m, true, &my_rows);
                    if cap_cells > 0 && best_cap.map_or(true, |(_, bc)| cap_cells > bc) {
                        best_cap = Some((m, cap_cells));
                    }
                }
                if let Some((cap_mv, _)) = best_cap {
                    if !union_moves.contains(&cap_mv) {
                        union_moves.push(cap_mv);
                    }
                }
            }

            let eval_budget_ms = (total_deadline - crate::current_time_ms()).clamp(60.0, 500.0) as u64;
            let whale_evals = ENGINE.with(|cell| {
                let mut rt = cell.borrow_mut();
                let EngineRuntime {
                    ref mut nnue_model,
                    ref mut whale_bot,
                    ..
                } = *rt;
                let nnue = nnue_model.as_ref().expect("model loaded");
                let bot = whale_bot.get_or_insert_with(|| Box::new(WhaleBot::default()));
                bot.evaluate_candidates_with_budget(
                    snapshot,
                    nnue,
                    &union_moves,
                    Some((m_whale, s_whale)),
                    eval_budget_ms,
                )
            });

            let (chosen, breakdown) = xhigh_arbitrate_detailed(
                snapshot,
                &pairs1,
                &cnn_ranked,
                (m_whale, s_whale),
                &whale_evals,
            );
            Ok(SearchOutcome {
                chosen: Some(chosen),
                cnn_1ply: if collect_tel { pairs1 } else { Vec::new() },
                cnn_2ply: if collect_tel && has_2ply { Some(cnn_ranked) } else { None },
                arb: if collect_tel { Some(breakdown) } else { None },
            })
        }
    }
}

async fn run_xhigh(
    snapshot: &GameState,
    dice: DiceRoll,
    aux_loaded: bool,
    config: EffortSearchConfig,
    total_deadline: f64,
    collect_tel: bool,
    caps: ModelCapabilities,
) -> Result<SearchOutcome, JsValue> {
    if !aux_loaded {
        return run_cnn_progressive_expectimax(snapshot, dice, config, total_deadline, collect_tel, caps)
            .await;
    }

    let now = crate::current_time_ms();
    let remaining_total = (total_deadline - now).max(200.0);
    let cnn_budget = (remaining_total * 0.30).clamp(400.0, 1_800.0);
    let cnn_deadline = (now + cnn_budget).min(total_deadline);
    let cnn_outcome =
        run_cnn_progressive_expectimax(snapshot, dice, config, cnn_deadline, true, caps).await?;

    let has_2ply = cnn_outcome.cnn_2ply.is_some();
    let cnn_ranked = cnn_outcome
        .cnn_2ply
        .clone()
        .unwrap_or_else(|| cnn_outcome.cnn_1ply.clone());
    if cnn_ranked.is_empty() {
        return Ok(SearchOutcome {
            chosen: None,
            cnn_1ply: Vec::new(),
            cnn_2ply: None,
            arb: None,
        });
    }

    if let Some(mv) = cnn_outcome.chosen {
        if apply_move(snapshot, mv).my_score >= WIN_SCORE {
            return Ok(SearchOutcome {
                chosen: Some(mv),
                cnn_1ply: if collect_tel { cnn_outcome.cnn_1ply } else { Vec::new() },
                cnn_2ply: if collect_tel { Some(cnn_ranked) } else { None },
                arb: None,
            });
        }
    }

    let arb_reserve = 300.0;
    let whale_deadline = (total_deadline - arb_reserve).max(crate::current_time_ms() + 150.0);
    let whale_budget_ms = (whale_deadline - crate::current_time_ms()).max(50.0) as u64;

    let mut search_state = ENGINE.with(|cell| {
        let mut rt = cell.borrow_mut();
        let EngineRuntime {
            ref mut nnue_model,
            ref mut whale_bot,
            ..
        } = *rt;
        let nnue = nnue_model.as_ref().expect("model loaded");
        let bot = whale_bot.get_or_insert_with(|| Box::new(WhaleBot::default()));
        bot.max_depth = config.max_depth;
        bot.max_ply_branches = config.max_ply_branches;
        bot.time_limit_ms = whale_budget_ms;
        bot.begin_iterative_search(snapshot, nnue, dice.0, dice.1, whale_budget_ms)
    });

    if !search_state.completed {
        for depth in 1..=config.max_depth {
            let ok = ENGINE.with(|cell| {
                let mut rt = cell.borrow_mut();
                let EngineRuntime {
                    ref mut nnue_model,
                    ref mut whale_bot,
                    ..
                } = *rt;
                let nnue = nnue_model.as_ref().expect("model loaded");
                let bot = whale_bot.as_mut().expect("whale initialized");
                bot.run_search_depth(&mut search_state, depth, nnue)
            });
            if !ok
                || search_state.best_score >= 49_999.0
                || crate::current_time_ms() >= whale_deadline
                || crate::is_search_cancelled()
            {
                break;
            }
            crate::yield_to_worker().await;
        }
    }

    let whale_res = search_state
        .best_move
        .map(|mv| (mv.to_move(), search_state.best_score));

    resolve_consensus(
        snapshot,
        cnn_ranked,
        cnn_outcome.cnn_1ply,
        has_2ply,
        whale_res,
        total_deadline,
        collect_tel,
        caps,
    )
    .await
}

pub(crate) async fn execute_bot_move(
    d1: u8,
    d2: u8,
    effort: Option<String>,
    include_telemetry: Option<bool>,
    time_limit_ms: Option<u32>,
) -> Result<JsValue, JsValue> {
    let effort_level =
        EffortLevel::from_opt_str(effort.as_deref()).map_err(|e| JsValue::from_str(&e))?;
    let collect_tel = include_telemetry.unwrap_or(false);
    let mut config = effort_level.search_config();
    if let Some(ms) = time_limit_ms {
        config.time_limit_ms = ms as u64;
    }

    let start_ms = crate::current_time_ms();
    let total_deadline = start_ms + (config.time_limit_ms as f64);

    let (snapshot, aux_loaded, caps) = ENGINE
        .with(|cell| -> Result<(GameState, bool, ModelCapabilities), String> {
            let rt = cell.borrow();
            if rt.game_over {
                return Err("Game is already over".to_string());
            }
            if !rt.model_ready {
                return Err("Bot model not initialized".to_string());
            }
            Ok((rt.state, rt.nnue_model.is_some(), rt.model_capabilities))
        })
        .map_err(|e| JsValue::from_str(&e))?;

    let moved_player = if (snapshot.turn % 2) == 0 { 1u8 } else { 2u8 };
    let dice = DiceRoll(d1, d2);

    let outcome = match effort_level {
        EffortLevel::Low | EffortLevel::Med | EffortLevel::High => {
            run_cnn_progressive_expectimax(&snapshot, dice, config, total_deadline, collect_tel, caps)
                .await?
        }
        EffortLevel::XHigh => {
            run_xhigh(
                &snapshot,
                dice,
                aux_loaded,
                config,
                total_deadline,
                collect_tel,
                caps,
            )
            .await?
        }
    };

    let mut result = ENGINE
        .with(|cell| {
            let mut rt = cell.borrow_mut();
            match outcome.chosen {
                Some(mv) => apply_move_core(&mut rt, mv),
                None => Ok(pass_turn_core(&mut rt)),
            }
        })
        .map_err(|e| JsValue::from_str(&e))?;

    if collect_tel {
        result.telemetry = Some(build_telemetry(
            &snapshot,
            outcome.chosen,
            moved_player,
            &outcome.cnn_1ply,
            outcome.cnn_2ply.as_deref(),
            outcome.arb.as_ref(),
            caps,
        ));
    }

    serde_wasm_bindgen::to_value(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}
