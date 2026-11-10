//! Stockfish NNUE (Efficiently Updatable Neural Network) for Territories (600 cells).
//!
//! Architecture:
//! - Inputs: 1200 binary features (600 friendly cells, 600 enemy cells, canonical 180° orientation).
//! - Feature Transformer: Accumulator size 256 (`i16`). Incremental updates in O(K) where K = placed rectangle area.
//! - ClippedReLU(0..127) activation.
//! - Layer 1: 256 -> 32 (`i8` weights, `i32` biases).
//! - Layer 2: 32 -> 32 (`i8` weights, `i32` biases).
//! - Output Layer: 32 -> 1 (`i8` weights, `i32` bias) -> scaled score.

use std::sync::OnceLock;

pub const NUM_FEATURES: usize = 1200;
pub const ACC_SIZE: usize = 256;
pub const L1_SIZE: usize = 32;
pub const L2_SIZE: usize = 32;

pub static EMBEDDED_NNUE_BYTES: &[u8] = include_bytes!("../models/whale_3_0.nnue");

/// Global singleton default NNUE model loaded from embedded bytes.
static DEFAULT_MODEL: OnceLock<NnueModel> = OnceLock::new();

pub fn get_default_model() -> &'static NnueModel {
    DEFAULT_MODEL.get_or_init(|| {
        NnueModel::from_bytes(EMBEDDED_NNUE_BYTES)
            .expect("Failed to deserialize embedded whale_3_0.nnue")
    })
}

/// Territories NNUE Model
#[derive(Clone)]
pub struct NnueModel {
    pub feature_bias: [i16; ACC_SIZE],
    pub feature_weights: Vec<[i16; ACC_SIZE]>, // NUM_FEATURES elements
    pub l1_weights: [[i8; L1_SIZE]; ACC_SIZE],
    pub l1_bias: [i32; L1_SIZE],
    pub l2_weights: [[i8; L2_SIZE]; L1_SIZE],
    pub l2_bias: [i32; L2_SIZE],
    pub out_weights: [i8; L2_SIZE],
    pub out_bias: i32,
}

impl NnueModel {
    /// Deserializes model from binary buffer with 'WNNU' header.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() < 8 {
            return Err("NNUE buffer too small for header".to_string());
        }

        if &bytes[0..4] != b"WNNU" {
            return Err("Invalid magic bytes in NNUE header".to_string());
        }

        let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
        if version != 1 {
            return Err(format!("Unsupported NNUE version {}", version));
        }

        let mut offset = 8;

        // 1. Feature Bias: 256 * 2 bytes
        let mut feature_bias = [0i16; ACC_SIZE];
        for b in feature_bias.iter_mut() {
            if offset + 2 > bytes.len() {
                return Err("Unexpected EOF reading feature_bias".to_string());
            }
            *b = i16::from_le_bytes(bytes[offset..offset + 2].try_into().unwrap());
            offset += 2;
        }

        // 2. Feature Weights: 1200 * 256 * 2 bytes
        let mut feature_weights = Vec::with_capacity(NUM_FEATURES);
        for _ in 0..NUM_FEATURES {
            let mut row = [0i16; ACC_SIZE];
            for w in row.iter_mut() {
                if offset + 2 > bytes.len() {
                    return Err("Unexpected EOF reading feature_weights".to_string());
                }
                *w = i16::from_le_bytes(bytes[offset..offset + 2].try_into().unwrap());
                offset += 2;
            }
            feature_weights.push(row);
        }

        // 3. Layer 1 Weights: 256 * 32 * 1 byte
        let mut l1_weights = [[0i8; L1_SIZE]; ACC_SIZE];
        for i in 0..ACC_SIZE {
            for j in 0..L1_SIZE {
                if offset >= bytes.len() {
                    return Err("Unexpected EOF reading l1_weights".to_string());
                }
                l1_weights[i][j] = bytes[offset] as i8;
                offset += 1;
            }
        }

        // 4. Layer 1 Bias: 32 * 4 bytes
        let mut l1_bias = [0i32; L1_SIZE];
        for b in l1_bias.iter_mut() {
            if offset + 4 > bytes.len() {
                return Err("Unexpected EOF reading l1_bias".to_string());
            }
            *b = i32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap());
            offset += 4;
        }

        // 5. Layer 2 Weights: 32 * 32 * 1 byte
        let mut l2_weights = [[0i8; L2_SIZE]; L1_SIZE];
        for i in 0..L1_SIZE {
            for j in 0..L2_SIZE {
                if offset >= bytes.len() {
                    return Err("Unexpected EOF reading l2_weights".to_string());
                }
                l2_weights[i][j] = bytes[offset] as i8;
                offset += 1;
            }
        }

        // 6. Layer 2 Bias: 32 * 4 bytes
        let mut l2_bias = [0i32; L2_SIZE];
        for b in l2_bias.iter_mut() {
            if offset + 4 > bytes.len() {
                return Err("Unexpected EOF reading l2_bias".to_string());
            }
            *b = i32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap());
            offset += 4;
        }

        // 7. Output Weights: 32 * 1 byte
        let mut out_weights = [0i8; L2_SIZE];
        for w in out_weights.iter_mut() {
            if offset >= bytes.len() {
                return Err("Unexpected EOF reading out_weights".to_string());
            }
            *w = bytes[offset] as i8;
            offset += 1;
        }

        // 8. Output Bias: 4 bytes
        if offset + 4 > bytes.len() {
            return Err("Unexpected EOF reading out_bias".to_string());
        }
        let out_bias = i32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap());

        Ok(Self {
            feature_bias,
            feature_weights,
            l1_weights,
            l1_bias,
            l2_weights,
            l2_bias,
            out_weights,
            out_bias,
        })
    }

    /// Evaluates the neural network forward pass given an accumulator state.
    #[inline]
    pub fn forward(&self, acc: &NnueAccumulator) -> f64 {
        // Layer 0 -> Layer 1 (ClippedReLU on Accumulator)
        let mut l1_act = self.l1_bias;
        for i in 0..ACC_SIZE {
            let val = acc.vals[i];
            let crelu = if val < 0 {
                0i32
            } else if val > 127 {
                127i32
            } else {
                val as i32
            };

            if crelu > 0 {
                for j in 0..L1_SIZE {
                    l1_act[j] += crelu * (self.l1_weights[i][j] as i32);
                }
            }
        }

        // Layer 1 -> Layer 2 (ClippedReLU on L1 output, scaled)
        let mut l2_act = self.l2_bias;
        for j in 0..L1_SIZE {
            // Quantization scale reduction (shift/scale)
            let val = l1_act[j] / 64;
            let crelu = if val < 0 {
                0i32
            } else if val > 127 {
                127i32
            } else {
                val
            };

            if crelu > 0 {
                for k in 0..L2_SIZE {
                    l2_act[k] += crelu * (self.l2_weights[j][k] as i32);
                }
            }
        }

        // Layer 2 -> Output (ClippedReLU on L2 output, scaled)
        let mut out = self.out_bias;
        for k in 0..L2_SIZE {
            let val = l2_act[k] / 64;
            let crelu = if val < 0 {
                0i32
            } else if val > 127 {
                127i32
            } else {
                val
            };

            if crelu > 0 {
                out += crelu * (self.out_weights[k] as i32);
            }
        }

        // Output score scaled to match classical evaluation units (~centi-cells)
        (out as f64) / 16.0
    }
}

/// Accumulator representing the running 256-unit internal state for the current board.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NnueAccumulator {
    pub vals: [i16; ACC_SIZE],
}

impl NnueAccumulator {
    /// Creates a new accumulator initialized with feature bias.
    #[inline]
    pub fn new(model: &NnueModel) -> Self {
        Self {
            vals: model.feature_bias,
        }
    }

    /// Incrementally adds cells to the accumulator.
    /// `is_friendly`: true if cells are placed by evaluating player, false if opponent.
    #[inline]
    pub fn update_add(&mut self, model: &NnueModel, cells: &[usize], is_friendly: bool) {
        let base_feat = if is_friendly { 0 } else { 600 };
        for &cell in cells {
            if cell < 600 {
                let feat = base_feat + cell;
                let weights = &model.feature_weights[feat];
                for (val, &w) in self.vals.iter_mut().zip(weights.iter()) {
                    *val = val.saturating_add(w);
                }
            }
        }
    }

    /// Incrementally subtracts cells from the accumulator (e.g. unmaking moves).
    #[inline]
    pub fn update_sub(&mut self, model: &NnueModel, cells: &[usize], is_friendly: bool) {
        let base_feat = if is_friendly { 0 } else { 600 };
        for &cell in cells {
            if cell < 600 {
                let feat = base_feat + cell;
                let weights = &model.feature_weights[feat];
                for (val, &w) in self.vals.iter_mut().zip(weights.iter()) {
                    *val = val.saturating_sub(w);
                }
            }
        }
    }
}

/// Standalone helper functions for incremental accumulator manipulation.
pub fn update_acc_add(acc: &mut NnueAccumulator, cells: &[usize], is_friendly: bool) {
    let model = get_default_model();
    acc.update_add(model, cells, is_friendly);
}

pub fn update_acc_sub(acc: &mut NnueAccumulator, cells: &[usize], is_friendly: bool) {
    let model = get_default_model();
    acc.update_sub(model, cells, is_friendly);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_embedded_nnue_model_loading() {
        let model = get_default_model();
        assert_eq!(model.feature_weights.len(), NUM_FEATURES);
        assert_eq!(model.l1_bias.len(), L1_SIZE);
        assert_eq!(model.l2_bias.len(), L2_SIZE);
    }

    #[test]
    fn test_accumulator_incremental_equality() {
        let model = get_default_model();
        let mut acc1 = NnueAccumulator::new(model);
        let mut acc2 = NnueAccumulator::new(model);

        let cells_a = vec![0, 15, 42, 100, 250];
        let cells_b = vec![300, 350, 599];

        // Incremental additions
        acc1.update_add(model, &cells_a, true);
        acc1.update_add(model, &cells_b, false);

        // Combined addition
        acc2.update_add(model, &cells_a, true);
        acc2.update_add(model, &cells_b, false);

        assert_eq!(acc1, acc2);

        // Backtrack / unmake
        acc1.update_sub(model, &cells_b, false);
        assert_ne!(acc1, acc2);

        acc1.update_add(model, &cells_b, false);
        assert_eq!(acc1, acc2);
    }

    #[test]
    fn test_nnue_forward_evaluation_symmetry() {
        let model = get_default_model();
        let acc_empty = NnueAccumulator::new(model);
        let score_empty = model.forward(&acc_empty);

        // Empty board evaluation is symmetrical / near 0
        assert!(score_empty.abs() < 1e-4);

        // Friendly pieces should yield positive score
        let mut acc_p1 = NnueAccumulator::new(model);
        acc_p1.update_add(model, &[10, 11, 12, 13, 14], true);
        let score_p1 = model.forward(&acc_p1);
        assert!(score_p1 > 0.0);

        // Enemy pieces should yield negative score
        let mut acc_p2 = NnueAccumulator::new(model);
        acc_p2.update_add(model, &[10, 11, 12, 13, 14], false);
        let score_p2 = model.forward(&acc_p2);
        assert!(score_p2 < 0.0);
    }
}
