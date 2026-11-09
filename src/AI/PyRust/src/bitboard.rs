//! 600-bit Bitboard representation and precomputed rectangle mask tables.
//!
//! Provides:
//! - `Bitboard`: 15x40 bit grid wrapped in `[u64; 10]` (640 bits total, 600 active).
//! - Fast bitwise operations (`&`, `|`, `^`, `!`) with last-word safety masking.
//! - Precomputed rectangle masks and orthogonal neighbor masks for O(1) placement checks.
//! - Seamless conversion to and from `Board`.

use std::ops::{BitAnd, BitAndAssign, BitOr, BitOrAssign, BitXor, BitXorAssign, Not};
use std::sync::OnceLock;
use serde::{Deserialize, Serialize};

use crate::game::{Board, Player, BOARD_HEIGHT, BOARD_WIDTH, EMPTY, TOTAL_CELLS};

/// Valid bits in the 10th u64 word (600 - 9 * 64 = 24 bits: bits 0..23).
pub const VALID_MASK_LAST_WORD: u64 = (1u64 << 24) - 1;

/// A 600-cell bitboard packed into 10 64-bit unsigned integers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Bitboard(pub [u64; 10]);

impl Default for Bitboard {
    #[inline(always)]
    fn default() -> Self {
        Self::new()
    }
}

impl Bitboard {
    /// Creates an empty bitboard (all 600 cells 0).
    #[inline(always)]
    pub const fn new() -> Self {
        Self([0u64; 10])
    }

    /// Sets the bit corresponding to grid coordinate `(r, c)`.
    #[inline(always)]
    pub fn set(&mut self, r: usize, c: usize) {
        debug_assert!(r < BOARD_HEIGHT && c < BOARD_WIDTH);
        self.set_idx(r * BOARD_WIDTH + c);
    }

    /// Clears the bit corresponding to grid coordinate `(r, c)`.
    #[inline(always)]
    pub fn clear(&mut self, r: usize, c: usize) {
        debug_assert!(r < BOARD_HEIGHT && c < BOARD_WIDTH);
        self.clear_idx(r * BOARD_WIDTH + c);
    }

    /// Tests the bit corresponding to grid coordinate `(r, c)`.
    #[inline(always)]
    pub fn get(&self, r: usize, c: usize) -> bool {
        if r >= BOARD_HEIGHT || c >= BOARD_WIDTH {
            return false;
        }
        self.get_idx(r * BOARD_WIDTH + c)
    }

    /// Sets the bit at linear index `idx` (0 <= idx < 600).
    #[inline(always)]
    pub fn set_idx(&mut self, idx: usize) {
        debug_assert!(idx < TOTAL_CELLS);
        self.0[idx >> 6] |= 1u64 << (idx & 63);
    }

    /// Clears the bit at linear index `idx` (0 <= idx < 600).
    #[inline(always)]
    pub fn clear_idx(&mut self, idx: usize) {
        debug_assert!(idx < TOTAL_CELLS);
        self.0[idx >> 6] &= !(1u64 << (idx & 63));
    }

    /// Tests the bit at linear index `idx` (0 <= idx < 600).
    #[inline(always)]
    pub fn get_idx(&self, idx: usize) -> bool {
        if idx >= TOTAL_CELLS {
            return false;
        }
        (self.0[idx >> 6] & (1u64 << (idx & 63))) != 0
    }

    /// Returns the total number of set bits (population count) within the valid 600 cells.
    #[inline(always)]
    pub fn count_ones(&self) -> u32 {
        let mut count = 0u32;
        for i in 0..9 {
            count += self.0[i].count_ones();
        }
        count += (self.0[9] & VALID_MASK_LAST_WORD).count_ones();
        count
    }

    /// Returns true if all 600 cells are zero.
    #[inline(always)]
    pub fn is_empty(&self) -> bool {
        for i in 0..9 {
            if self.0[i] != 0 {
                return false;
            }
        }
        (self.0[9] & VALID_MASK_LAST_WORD) == 0
    }

    /// Returns true if `self` and `other` share at least one set bit.
    #[inline(always)]
    pub fn intersects(&self, other: &Bitboard) -> bool {
        for i in 0..9 {
            if (self.0[i] & other.0[i]) != 0 {
                return true;
            }
        }
        ((self.0[9] & other.0[9]) & VALID_MASK_LAST_WORD) != 0
    }

    /// Returns true if every set bit of `self` is also set in `other`.
    #[inline(always)]
    pub fn is_subset(&self, other: &Bitboard) -> bool {
        for i in 0..9 {
            if (self.0[i] & !other.0[i]) != 0 {
                return false;
            }
        }
        ((self.0[9] & !other.0[9]) & VALID_MASK_LAST_WORD) == 0
    }

    /// Constructs a bitboard from `Board` representing occupied cells (cells != EMPTY).
    pub fn from_board_occupied(board: &Board) -> Self {
        let mut bb = Self::new();
        for (idx, &cell) in board.cells.iter().enumerate() {
            if cell != EMPTY {
                bb.set_idx(idx);
            }
        }
        bb
    }

    /// Constructs a bitboard from `Board` representing cells owned by `player`.
    pub fn from_board_player(board: &Board, player: Player) -> Self {
        let target = player.cell_value();
        let mut bb = Self::new();
        for (idx, &cell) in board.cells.iter().enumerate() {
            if cell == target {
                bb.set_idx(idx);
            }
        }
        bb
    }

    /// Constructs `(p1_bitboard, p2_bitboard)` from `Board`.
    pub fn from_board(board: &Board) -> (Self, Self) {
        let mut p1 = Self::new();
        let mut p2 = Self::new();
        for (idx, &cell) in board.cells.iter().enumerate() {
            if cell == 1 {
                p1.set_idx(idx);
            } else if cell == 2 {
                p2.set_idx(idx);
            }
        }
        (p1, p2)
    }

    /// Converts this bitboard into a `Board` where set bits belong to `player`.
    pub fn to_board(&self, player: Player) -> Board {
        let mut board = Board::new();
        let p_val = player.cell_value();
        for idx in 0..TOTAL_CELLS {
            if self.get_idx(idx) {
                board.cells[idx] = p_val;
            }
        }
        match player {
            Player::Player1 => board.p1_score = self.count_ones() as u16,
            Player::Player2 => board.p2_score = self.count_ones() as u16,
        }
        board
    }
}

impl From<&Board> for Bitboard {
    #[inline(always)]
    fn from(board: &Board) -> Self {
        Self::from_board_occupied(board)
    }
}

impl From<[u64; 10]> for Bitboard {
    #[inline(always)]
    fn from(raw: [u64; 10]) -> Self {
        let mut clean = raw;
        clean[9] &= VALID_MASK_LAST_WORD;
        Self(clean)
    }
}

impl From<Bitboard> for [u64; 10] {
    #[inline(always)]
    fn from(bb: Bitboard) -> Self {
        bb.0
    }
}

// --- Operator Overloads ---

impl BitAnd for Bitboard {
    type Output = Self;
    #[inline(always)]
    fn bitand(self, rhs: Self) -> Self {
        let mut res = [0u64; 10];
        for i in 0..10 {
            res[i] = self.0[i] & rhs.0[i];
        }
        Bitboard(res)
    }
}

impl BitAnd for &Bitboard {
    type Output = Bitboard;
    #[inline(always)]
    fn bitand(self, rhs: &Bitboard) -> Bitboard {
        *self & *rhs
    }
}

impl BitAndAssign for Bitboard {
    #[inline(always)]
    fn bitand_assign(&mut self, rhs: Self) {
        for i in 0..10 {
            self.0[i] &= rhs.0[i];
        }
    }
}

impl BitOr for Bitboard {
    type Output = Self;
    #[inline(always)]
    fn bitor(self, rhs: Self) -> Self {
        let mut res = [0u64; 10];
        for i in 0..10 {
            res[i] = self.0[i] | rhs.0[i];
        }
        Bitboard(res)
    }
}

impl BitOr for &Bitboard {
    type Output = Bitboard;
    #[inline(always)]
    fn bitor(self, rhs: &Bitboard) -> Bitboard {
        *self | *rhs
    }
}

impl BitOrAssign for Bitboard {
    #[inline(always)]
    fn bitor_assign(&mut self, rhs: Self) {
        for i in 0..10 {
            self.0[i] |= rhs.0[i];
        }
    }
}

impl BitXor for Bitboard {
    type Output = Self;
    #[inline(always)]
    fn bitxor(self, rhs: Self) -> Self {
        let mut res = [0u64; 10];
        for i in 0..10 {
            res[i] = self.0[i] ^ rhs.0[i];
        }
        Bitboard(res)
    }
}

impl BitXor for &Bitboard {
    type Output = Bitboard;
    #[inline(always)]
    fn bitxor(self, rhs: &Bitboard) -> Bitboard {
        *self ^ *rhs
    }
}

impl BitXorAssign for Bitboard {
    #[inline(always)]
    fn bitxor_assign(&mut self, rhs: Self) {
        for i in 0..10 {
            self.0[i] ^= rhs.0[i];
        }
    }
}

impl Not for Bitboard {
    type Output = Self;
    #[inline(always)]
    fn not(self) -> Self {
        let mut res = [0u64; 10];
        for i in 0..9 {
            res[i] = !self.0[i];
        }
        res[9] = (!self.0[9]) & VALID_MASK_LAST_WORD;
        Bitboard(res)
    }
}

impl Not for &Bitboard {
    type Output = Bitboard;
    #[inline(always)]
    fn not(self) -> Bitboard {
        !(*self)
    }
}

// --- Precomputed Rectangle Tables ---

/// Precomputed tables for all (r, c, h, w) where 1 <= h <= 6, 1 <= w <= 6.
pub struct RectTables {
    pub masks: [[[[Bitboard; 6]; 6]; BOARD_WIDTH]; BOARD_HEIGHT],
    pub neighbors: [[[[Bitboard; 6]; 6]; BOARD_WIDTH]; BOARD_HEIGHT],
}

static RECT_TABLES: OnceLock<Box<RectTables>> = OnceLock::new();

/// Retrieves the lazily initialized global precomputed rectangle tables.
pub fn get_rect_tables() -> &'static RectTables {
    RECT_TABLES.get_or_init(|| {
        let mut tables = Box::new(RectTables {
            masks: [[[[Bitboard::new(); 6]; 6]; BOARD_WIDTH]; BOARD_HEIGHT],
            neighbors: [[[[Bitboard::new(); 6]; 6]; BOARD_WIDTH]; BOARD_HEIGHT],
        });

        for r in 0..BOARD_HEIGHT {
            for c in 0..BOARD_WIDTH {
                for h in 1..=6 {
                    for w in 1..=6 {
                        if r + h <= BOARD_HEIGHT && c + w <= BOARD_WIDTH {
                            // 1. Placement mask
                            let mut bb = Bitboard::new();
                            for rr in r..r + h {
                                for cc in c..c + w {
                                    bb.set(rr, cc);
                                }
                            }
                            tables.masks[r][c][h - 1][w - 1] = bb;

                            // 2. Orthogonal neighbor boundary mask
                            let mut n_bb = Bitboard::new();
                            let r1 = r + h - 1;
                            let c1 = c + w - 1;

                            // Top edge
                            if r > 0 {
                                for cc in c..=c1 {
                                    n_bb.set(r - 1, cc);
                                }
                            }
                            // Bottom edge
                            if r1 + 1 < BOARD_HEIGHT {
                                for cc in c..=c1 {
                                    n_bb.set(r1 + 1, cc);
                                }
                            }
                            // Left edge
                            if c > 0 {
                                for rr in r..=r1 {
                                    n_bb.set(rr, c - 1);
                                }
                            }
                            // Right edge
                            if c1 + 1 < BOARD_WIDTH {
                                for rr in r..=r1 {
                                    n_bb.set(rr, c1 + 1);
                                }
                            }
                            tables.neighbors[r][c][h - 1][w - 1] = n_bb;
                        }
                    }
                }
            }
        }
        tables
    })
}

/// Returns the rectangle placement mask for `(r, c, h, w)`.
/// Uses the precomputed table for standard dice dimensions (1..=6); falls back dynamically if larger.
#[inline(always)]
pub fn rect_mask(r: usize, c: usize, h: usize, w: usize) -> Bitboard {
    if r < BOARD_HEIGHT && c < BOARD_WIDTH && h >= 1 && h <= 6 && w >= 1 && w <= 6 {
        get_rect_tables().masks[r][c][h - 1][w - 1]
    } else {
        let mut bb = Bitboard::new();
        let max_r = (r + h).min(BOARD_HEIGHT);
        let max_c = (c + w).min(BOARD_WIDTH);
        for rr in r..max_r {
            for cc in c..max_c {
                bb.set(rr, cc);
            }
        }
        bb
    }
}

/// Returns the orthogonal neighbor mask for `(r, c, h, w)`.
#[inline(always)]
pub fn rect_neighbor_mask(r: usize, c: usize, h: usize, w: usize) -> Bitboard {
    if r < BOARD_HEIGHT && c < BOARD_WIDTH && h >= 1 && h <= 6 && w >= 1 && w <= 6 {
        get_rect_tables().neighbors[r][c][h - 1][w - 1]
    } else {
        let mut bb = Bitboard::new();
        if r + h <= BOARD_HEIGHT && c + w <= BOARD_WIDTH {
            let r1 = r + h - 1;
            let c1 = c + w - 1;
            if r > 0 {
                for cc in c..=c1 {
                    bb.set(r - 1, cc);
                }
            }
            if r1 + 1 < BOARD_HEIGHT {
                for cc in c..=c1 {
                    bb.set(r1 + 1, cc);
                }
            }
            if c > 0 {
                for rr in r..=r1 {
                    bb.set(rr, c - 1);
                }
            }
            if c1 + 1 < BOARD_WIDTH {
                for rr in r..=r1 {
                    bb.set(rr, c1 + 1);
                }
            }
        }
        bb
    }
}

/// Fast O(1) rectangle placement emptiness validation:
/// Checks that the rectangle is within bounds and does not overlap with any occupied cells.
#[inline(always)]
pub fn is_placement_empty(occupied: &Bitboard, r: usize, c: usize, h: usize, w: usize) -> bool {
    if r + h > BOARD_HEIGHT || c + w > BOARD_WIDTH {
        return false;
    }
    let mask = rect_mask(r, c, h, w);
    !occupied.intersects(&mask)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bitboard_set_clear_get() {
        let mut bb = Bitboard::new();
        assert!(bb.is_empty());
        assert_eq!(bb.count_ones(), 0);

        bb.set(0, 0);
        bb.set(14, 39);
        bb.set(7, 20);

        assert!(bb.get(0, 0));
        assert!(bb.get(14, 39));
        assert!(bb.get(7, 20));
        assert!(!bb.get(0, 1));
        assert_eq!(bb.count_ones(), 3);
        assert!(!bb.is_empty());

        bb.clear(7, 20);
        assert!(!bb.get(7, 20));
        assert_eq!(bb.count_ones(), 2);
    }

    #[test]
    fn test_bitboard_bitwise_operations() {
        let mut bb1 = Bitboard::new();
        let mut bb2 = Bitboard::new();

        bb1.set(1, 1);
        bb1.set(2, 2);

        bb2.set(2, 2);
        bb2.set(3, 3);

        let and_bb = bb1 & bb2;
        assert_eq!(and_bb.count_ones(), 1);
        assert!(and_bb.get(2, 2));

        let or_bb = bb1 | bb2;
        assert_eq!(or_bb.count_ones(), 3);
        assert!(or_bb.get(1, 1));
        assert!(or_bb.get(2, 2));
        assert!(or_bb.get(3, 3));

        let xor_bb = bb1 ^ bb2;
        assert_eq!(xor_bb.count_ones(), 2);
        assert!(xor_bb.get(1, 1));
        assert!(!xor_bb.get(2, 2));
        assert!(xor_bb.get(3, 3));

        let not_bb = !Bitboard::new();
        assert_eq!(not_bb.count_ones(), 600);
        assert!(not_bb.get(0, 0));
        assert!(not_bb.get(14, 39));
    }

    #[test]
    fn test_intersects_and_is_subset() {
        let mut bb1 = Bitboard::new();
        let mut bb2 = Bitboard::new();

        bb1.set(5, 5);
        bb1.set(6, 6);

        bb2.set(6, 6);

        assert!(bb1.intersects(&bb2));
        assert!(bb2.is_subset(&bb1));
        assert!(!bb1.is_subset(&bb2));

        let mut bb3 = Bitboard::new();
        bb3.set(10, 10);
        assert!(!bb1.intersects(&bb3));
    }

    #[test]
    fn test_precomputed_rect_masks_and_neighbor_masks() {
        let mask = rect_mask(2, 3, 2, 4);
        assert_eq!(mask.count_ones(), 8);
        assert!(mask.get(2, 3));
        assert!(mask.get(2, 6));
        assert!(mask.get(3, 3));
        assert!(mask.get(3, 6));
        assert!(!mask.get(1, 3));
        assert!(!mask.get(4, 3));

        let n_mask = rect_neighbor_mask(2, 3, 2, 4);
        assert!(n_mask.get(1, 3)); // top neighbor
        assert!(n_mask.get(4, 3)); // bottom neighbor
        assert!(n_mask.get(2, 2)); // left neighbor
        assert!(n_mask.get(2, 7)); // right neighbor
        assert!(!n_mask.intersects(&mask)); // neighbors never overlap the rect itself
    }

    #[test]
    fn test_is_placement_empty() {
        let mut occupied = Bitboard::new();
        occupied.set(2, 4);

        assert!(!is_placement_empty(&occupied, 2, 3, 2, 4));
        assert!(is_placement_empty(&occupied, 5, 5, 2, 2));
    }

    #[test]
    fn test_board_conversions() {
        let mut board = Board::new();
        board.cells[0] = 1;
        board.cells[599] = 2;
        board.p1_score = 1;
        board.p2_score = 1;

        let occ = Bitboard::from_board_occupied(&board);
        assert_eq!(occ.count_ones(), 2);
        assert!(occ.get(0, 0));
        assert!(occ.get(14, 39));

        let (p1_bb, p2_bb) = Bitboard::from_board(&board);
        assert_eq!(p1_bb.count_ones(), 1);
        assert_eq!(p2_bb.count_ones(), 1);
        assert!(p1_bb.get(0, 0));
        assert!(p2_bb.get(14, 39));

        let recovered = p1_bb.to_board(Player::Player1);
        assert_eq!(recovered.cells[0], 1);
        assert_eq!(recovered.p1_score, 1);
    }
}
