//! Deterministic Zobrist hashing for the 15x40 Territories grid.
//!
//! Provides:
//! - 64-bit random tables for 600 cells * 3 states (`EMPTY=0`, `PLAYER_1=1`, `PLAYER_2=2`).
//! - Turn player hash keys.
//! - Deterministic SplitMix64 initialization.
//! - O(1) incremental hash updates (`^=`).

use std::sync::OnceLock;
use crate::game::{Board, Move, Player, BOARD_WIDTH, EMPTY, TOTAL_CELLS};

/// Precomputed 64-bit random values for Zobrist hashing.
pub struct ZobristTable {
    pub cells: [[u64; 3]; TOTAL_CELLS],
    pub player: [u64; 2],
}

static ZOBRIST: OnceLock<ZobristTable> = OnceLock::new();

/// Deterministic 64-bit SplitMix PRNG used solely for populating Zobrist constants.
struct SplitMix64(u64);

impl SplitMix64 {
    fn new(seed: u64) -> Self {
        Self(seed)
    }

    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
}

/// Retrieves the global precomputed Zobrist table.
pub fn get_zobrist() -> &'static ZobristTable {
    ZOBRIST.get_or_init(|| {
        let mut rng = SplitMix64::new(0x8A5CD78963522B8B);
        let mut cells = [[0u64; 3]; TOTAL_CELLS];

        for i in 0..TOTAL_CELLS {
            for s in 0..3 {
                cells[i][s] = rng.next_u64();
            }
        }

        let player = [rng.next_u64(), rng.next_u64()];

        ZobristTable { cells, player }
    })
}

/// Computes the full Zobrist hash of a `Board` from scratch.
pub fn hash_board(board: &Board, current_player: Player) -> u64 {
    let table = get_zobrist();
    let mut hash = 0u64;

    for i in 0..TOTAL_CELLS {
        let state = (board.cells[i] as usize).min(2);
        hash ^= table.cells[i][state];
    }

    let p_idx = match current_player {
        Player::Player1 => 0,
        Player::Player2 => 1,
    };
    hash ^= table.player[p_idx];

    hash
}

/// Incrementally updates the hash when a player places a rectangle move on previously empty cells,
/// and toggles the side to move to the opponent.
#[inline(always)]
pub fn hash_after_move(prev_hash: u64, mv: &Move, player: Player) -> u64 {
    let table = get_zobrist();
    let mut hash = prev_hash;
    let p_val = player.cell_value() as usize;

    for r in mv.r..mv.r + mv.h {
        let row_offset = r * BOARD_WIDTH;
        for c in mv.c..mv.c + mv.w {
            let idx = row_offset + c;
            // Transition from EMPTY (0) to player value (1 or 2)
            hash ^= table.cells[idx][EMPTY as usize];
            hash ^= table.cells[idx][p_val];
        }
    }

    // Toggle active player
    hash ^= table.player[0] ^ table.player[1];
    hash
}

/// Incrementally updates the hash when closed-loop flood fill flips cell ownership from `from` to `to`.
#[inline(always)]
pub fn hash_after_capture(
    prev_hash: u64,
    captured_cells: &[usize],
    from_state: u8,
    to_state: u8,
) -> u64 {
    let table = get_zobrist();
    let mut hash = prev_hash;
    let from_idx = (from_state as usize).min(2);
    let to_idx = (to_state as usize).min(2);

    for &idx in captured_cells {
        hash ^= table.cells[idx][from_idx];
        hash ^= table.cells[idx][to_idx];
    }

    hash
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_zobrist_incremental_move_exact_match() {
        let mut board = Board::new();
        let initial_hash = hash_board(&board, Player::Player1);

        let mv = Move::new(0, 0, 2, 3);
        let inc_hash = hash_after_move(initial_hash, &mv, Player::Player1);

        board.apply_move(Player::Player1, &mv);
        let scratch_hash = hash_board(&board, Player::Player2);

        assert_eq!(inc_hash, scratch_hash);
    }

    #[test]
    fn test_zobrist_capture_exact_match() {
        let mut board = Board::new();
        board.cells[10] = 1;
        board.cells[11] = 1;
        let hash_before = hash_board(&board, Player::Player2);

        let inc_hash = hash_after_capture(hash_before, &[10, 11], 1, 2);

        board.cells[10] = 2;
        board.cells[11] = 2;
        let hash_after = hash_board(&board, Player::Player2);

        assert_eq!(inc_hash, hash_after);
    }
}
