//! Transposition Table (TT) with lockless hash slots, age replacement, and Alpha-Beta bound flags.
//!
//! Provides:
//! - `TTFlag`: `Exact`, `LowerBound`, `UpperBound`.
//! - `TTEntry`: `key: u64`, `depth: u8`, `score: f64`, `flag: TTFlag`, `best_move: Option<Move>`, `age: u8`.
//! - `TranspositionTable`: Power-of-two direct-mapped table with `probe` and `store`.

use serde::{Deserialize, Serialize};
use crate::game::Move;

/// Bound classification for scores stored in the transposition table.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TTFlag {
    /// Exact score (PV-node: alpha < score < beta).
    Exact,
    /// Lower bound (Fail-high beta-cutoff: score >= beta).
    LowerBound,
    /// Upper bound (Fail-low all-node: score <= alpha).
    UpperBound,
}

/// An entry stored in the transposition table.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TTEntry {
    pub key: u64,
    pub depth: u8,
    pub score: f64,
    pub flag: TTFlag,
    pub best_move: Option<Move>,
    pub age: u8,
}

/// Direct-mapped transposition table sized to a power of two.
pub struct TranspositionTable {
    entries: Vec<Option<TTEntry>>,
    mask: usize,
    pub current_age: u8,
}

impl Default for TranspositionTable {
    fn default() -> Self {
        // Default: 262,144 entries (~8 MB)
        Self::new(262_144)
    }
}

impl TranspositionTable {
    /// Creates a transposition table with approximately `capacity` entries, rounded to the next power of two.
    pub fn new(capacity: usize) -> Self {
        let size = capacity.max(1024).next_power_of_two();
        Self {
            entries: vec![None; size],
            mask: size - 1,
            current_age: 0,
        }
    }

    /// Advances the search generation age. Entries from older searches can be replaced more easily.
    pub fn new_search(&mut self) {
        self.current_age = self.current_age.wrapping_add(1);
    }

    /// Clears all entries in the transposition table.
    pub fn clear(&mut self) {
        self.entries.fill(None);
        self.current_age = 0;
    }

    /// Probes the transposition table for an entry matching `key`.
    #[inline(always)]
    pub fn probe(&self, key: u64) -> Option<&TTEntry> {
        let idx = (key as usize) & self.mask;
        match &self.entries[idx] {
            Some(entry) if entry.key == key => Some(entry),
            _ => None,
        }
    }

    /// Stores an entry in the table, replacing existing entries according to depth and aging heuristics.
    #[inline(always)]
    pub fn store(
        &mut self,
        key: u64,
        depth: u8,
        score: f64,
        flag: TTFlag,
        best_move: Option<Move>,
    ) {
        let idx = (key as usize) & self.mask;
        let should_replace = match &self.entries[idx] {
            None => true,
            Some(existing) => {
                if existing.key == key {
                    // Same position: replace if search is deeper, or if we have an exact score
                    depth >= existing.depth || flag == TTFlag::Exact
                } else {
                    // Collision with a different position: replace if old age or current search is deeper
                    existing.age != self.current_age || depth >= existing.depth
                }
            }
        };

        if should_replace {
            let preserved_move = if best_move.is_some() {
                best_move
            } else if let Some(existing) = &self.entries[idx] {
                if existing.key == key {
                    existing.best_move
                } else {
                    None
                }
            } else {
                None
            };

            self.entries[idx] = Some(TTEntry {
                key,
                depth,
                score,
                flag,
                best_move: preserved_move,
                age: self.current_age,
            });
        }
    }

    /// Returns the number of occupied entries currently in the table.
    pub fn count_occupied(&self) -> usize {
        self.entries.iter().filter(|e| e.is_some()).count()
    }

    /// Returns the capacity of the transposition table.
    pub fn capacity(&self) -> usize {
        self.entries.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tt_store_probe_hit() {
        let mut tt = TranspositionTable::new(1024);
        let key = 0x1234_5678_9ABC_DEF0;
        let mv = Move::new(1, 2, 3, 4);

        tt.store(key, 3, 42.5, TTFlag::Exact, Some(mv));

        let entry = tt.probe(key).expect("Entry should be present");
        assert_eq!(entry.key, key);
        assert_eq!(entry.depth, 3);
        assert_eq!(entry.score, 42.5);
        assert_eq!(entry.flag, TTFlag::Exact);
        assert_eq!(entry.best_move, Some(mv));

        // Unknown key should miss
        assert!(tt.probe(0x9999_8888_7777_6666).is_none());
    }

    #[test]
    fn test_tt_replacement_by_depth_and_age() {
        let mut tt = TranspositionTable::new(1024);
        let key = 0xAAAA_BBBB_CCCC_DDDD;

        tt.store(key, 2, 10.0, TTFlag::LowerBound, None);
        assert_eq!(tt.probe(key).unwrap().depth, 2);

        // Deeper entry replaces shallower
        tt.store(key, 4, 15.0, TTFlag::Exact, Some(Move::new(0, 0, 1, 1)));
        assert_eq!(tt.probe(key).unwrap().depth, 4);

        // Shallower entry does not replace deeper same key (unless exact)
        tt.store(key, 3, 8.0, TTFlag::UpperBound, None);
        assert_eq!(tt.probe(key).unwrap().depth, 4);

        // Aging advances
        tt.new_search();
        assert_eq!(tt.current_age, 1);
    }
}
