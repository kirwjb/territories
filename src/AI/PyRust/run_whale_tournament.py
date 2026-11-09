#!/usr/bin/env python3
"""
Official Tournament Benchmark: Whale 2.0 vs Hero
Simulates paired matches between Whale 2.0 (Stockfish engine) and Hero.
Tracks win rate, net margin, turn duration, and capture statistics.
"""

import json
import os
import sys
import time
from typing import Dict, List, Tuple, Any

import pyrust

PARAM_NAMES: List[str] = [
    "WEIGHT_AREA",
    "WEIGHT_CAPTURE",
    "WEIGHT_DENY_CAPTURE",
    "WEIGHT_VORONOI_DELTA",
    "WEIGHT_SAFE_TERRITORY",
    "WEIGHT_COMPACTNESS",
    "WEIGHT_SPATIAL_MATRIX",
    "WEIGHT_FRONTIER",
    "WEIGHT_OPP_CHOKE",
    "WEIGHT_BOTTLENECK",
]

def load_whale_weights(path: str) -> List[float]:
    with open(path, "r") as f:
        data = json.load(f)
    p = data.get("params") or data.get("weights", {})
    return [float(p[k]) for k in PARAM_NAMES]

def run_tournament(num_pairs: int = 25, seed_start: int = 5000):
    weights_path = os.path.join(os.path.dirname(__file__), "whale_weights.json")
    if not os.path.exists(weights_path):
        weights_path = os.path.join(os.path.dirname(__file__), "..", "whale_weights.json")
    whale_weights = load_whale_weights(weights_path)
    print(f"=== Whale 2.0 vs Hero Official Tournament Benchmark ===")
    print(f"Loaded Whale 2.0 parameters: {whale_weights}")
    print(f"Running {num_pairs} paired seeds ({num_pairs * 2} total matches)...")
    print("-" * 65)

    p1_whale_wins = 0
    p1_whale_losses = 0
    p1_whale_draws = 0
    p1_whale_margins = []
    p1_whale_scores = []
    hero_p2_scores = []

    p2_whale_wins = 0
    p2_whale_losses = 0
    p2_whale_draws = 0
    p2_whale_margins = []
    p2_whale_scores = []
    hero_p1_scores = []

    all_matches = []
    t_start = time.time()

    for i in range(num_pairs):
        seed = seed_start + i * 31

        # Leg 1: Whale is Player 1 (Blue), Hero is Player 2 (Orange)
        w1, s1_1, s2_1, turns_1 = pyrust.simulate_whale_match_ffi(
            1, "hero", seed, weights=whale_weights, max_turns=80
        )
        m1 = int(s1_1) - int(s2_1)
        p1_whale_margins.append(m1)
        p1_whale_scores.append(s1_1)
        hero_p2_scores.append(s2_1)

        if w1 == 1:
            p1_whale_wins += 1
            res_str_1 = "WHALE WIN"
        elif w1 == 2:
            p1_whale_losses += 1
            res_str_1 = "HERO WIN"
        else:
            p1_whale_draws += 1
            res_str_1 = "DRAW"

        all_matches.append({
            "seed": seed,
            "match_num": i * 2 + 1,
            "whale_role": "P1",
            "whale_score": s1_1,
            "hero_score": s2_1,
            "margin": m1,
            "winner": "WHALE" if w1 == 1 else ("HERO" if w1 == 2 else "DRAW"),
            "turns": turns_1
        })

        # Leg 2: Hero is Player 1 (Blue), Whale is Player 2 (Orange)
        w2, s1_2, s2_2, turns_2 = pyrust.simulate_whale_match_ffi(
            2, "hero", seed, weights=whale_weights, max_turns=80
        )
        # s1_2 is Hero (P1), s2_2 is Whale (P2)
        m2 = int(s2_2) - int(s1_2)
        p2_whale_margins.append(m2)
        p2_whale_scores.append(s2_2)
        hero_p1_scores.append(s1_2)

        if w2 == 2:
            p2_whale_wins += 1
            res_str_2 = "WHALE WIN"
        elif w2 == 1:
            p2_whale_losses += 1
            res_str_2 = "HERO WIN"
        else:
            p2_whale_draws += 1
            res_str_2 = "DRAW"

        all_matches.append({
            "seed": seed,
            "match_num": i * 2 + 2,
            "whale_role": "P2",
            "whale_score": s2_2,
            "hero_score": s1_2,
            "margin": m2,
            "winner": "WHALE" if w2 == 2 else ("HERO" if w2 == 1 else "DRAW"),
            "turns": turns_2
        })

        if (i + 1) % 5 == 0 or (i + 1) == num_pairs:
            cur_whale_wins = p1_whale_wins + p2_whale_wins
            cur_matches = (i + 1) * 2
            cur_pct = (cur_whale_wins / cur_matches) * 100.0
            print(f"Pairs {i+1:2d}/{num_pairs}: Overall Whale Wins = {cur_whale_wins:2d}/{cur_matches:2d} ({cur_pct:.1f}%) | "
                  f"P1: {p1_whale_wins}/{i+1} | P2: {p2_whale_wins}/{i+1}")

    elapsed = time.time() - t_start

    total_matches = num_pairs * 2
    total_whale_wins = p1_whale_wins + p2_whale_wins
    total_whale_losses = p1_whale_losses + p2_whale_losses
    total_draws = p1_whale_draws + p2_whale_draws

    overall_win_rate = (total_whale_wins / total_matches) * 100.0
    p1_win_rate = (p1_whale_wins / num_pairs) * 100.0
    p2_win_rate = (p2_whale_wins / num_pairs) * 100.0

    avg_p1_margin = sum(p1_whale_margins) / len(p1_whale_margins)
    avg_p2_margin = sum(p2_whale_margins) / len(p2_whale_margins)
    avg_overall_margin = (sum(p1_whale_margins) + sum(p2_whale_margins)) / total_matches

    avg_whale_cells = (sum(p1_whale_scores) + sum(p2_whale_scores)) / total_matches
    avg_hero_cells = (sum(hero_p2_scores) + sum(hero_p1_scores)) / total_matches

    print("\n" + "=" * 65)
    print("                FINAL TOURNAMENT RESULTS")
    print("=" * 65)
    print(f"Total Matches Simulated : {total_matches} ({num_pairs} paired seeds)")
    print(f"Execution Time          : {elapsed:.2f}s ({elapsed / total_matches * 1000:.1f} ms/match)")
    print(f"Whale 2.0 Total Wins    : {total_whale_wins} / {total_matches} ({overall_win_rate:.1f}%)")
    print(f"Hero Total Wins         : {total_whale_losses} / {total_matches} ({(total_whale_losses/total_matches)*100.0:.1f}%)")
    print(f"Draws                   : {total_draws} / {total_matches} ({(total_draws/total_matches)*100.0:.1f}%)")
    print("-" * 65)
    print(f"Whale as Player 1 (Blue): {p1_whale_wins} wins, {p1_whale_losses} losses, {p1_whale_draws} draws ({p1_win_rate:.1f}%) | Avg Margin: +{avg_p1_margin:.1f}")
    print(f"Whale as Player 2 (Orng): {p2_whale_wins} wins, {p2_whale_losses} losses, {p2_whale_draws} draws ({p2_win_rate:.1f}%) | Avg Margin: +{avg_p2_margin:.1f}")
    print("-" * 65)
    print(f"Average Whale 2.0 Territory : {avg_whale_cells:.1f} cells (out of 600)")
    print(f"Average Hero Territory      : {avg_hero_cells:.1f} cells (out of 600)")
    print(f"Average Net Advantage       : +{avg_overall_margin:.1f} cells/match")
    print("=" * 65)

    results_data = {
        "benchmark": "Whale 2.0 vs Hero Official Tournament",
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "total_matches": total_matches,
        "num_pairs": num_pairs,
        "elapsed_seconds": round(elapsed, 2),
        "whale_2_wins": total_whale_wins,
        "hero_wins": total_whale_losses,
        "draws": total_draws,
        "overall_winrate_pct": round(overall_win_rate, 2),
        "whale_p1_winrate_pct": round(p1_win_rate, 2),
        "whale_p2_winrate_pct": round(p2_win_rate, 2),
        "avg_margin_cells": round(avg_overall_margin, 2),
        "avg_whale_cells": round(avg_whale_cells, 2),
        "avg_hero_cells": round(avg_hero_cells, 2),
        "matches": all_matches
    }

    out_file = os.path.join(os.path.dirname(__file__), "whale_hero_tournament_results.json")
    with open(out_file, "w") as f:
        json.dump(results_data, f, indent=2)
    print(f"Saved complete match statistics to: {out_file}")

    return results_data

if __name__ == "__main__":
    pairs = 25
    if len(sys.argv) > 1:
        pairs = int(sys.argv[1])
    run_tournament(num_pairs=pairs)
