pub const WIDTH: usize = 40;
pub const HEIGHT: usize = 15;
pub const NUM_CELLS: usize = WIDTH * HEIGHT;
pub const WIN_SCORE: u16 = 301;
pub const P2_KOMI: u16 = 18;
pub const TENSOR_CHANNELS: usize = 8;
pub const TENSOR_SIZE: usize = TENSOR_CHANNELS * HEIGHT * WIDTH;

pub const EFFORT_TIME_LOW_MS: u64 = 1_000;
pub const EFFORT_TIME_MED_MS: u64 = 3_000;
pub const EFFORT_TIME_HIGH_MS: u64 = 5_000;
pub const EFFORT_TIME_XHIGH_MS: u64 = 6_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EffortSearchConfig {
    pub time_limit_ms: u64,
    pub beam_k: usize,
    pub pre_prune_k: usize,
    pub opp_top_k: usize,
    pub max_depth: u8,
    pub max_ply_branches: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EffortLevel {
    Low,
    Med,
    High,
    XHigh,
}

impl EffortLevel {
    pub fn from_opt_str(s: Option<&str>) -> Result<Self, String> {
        match s.map(|v| v.trim().to_ascii_lowercase()).as_deref() {
            None | Some("") | Some("med") | Some("medium") => Ok(Self::Med),
            Some("low") => Ok(Self::Low),
            Some("high") => Ok(Self::High),
            Some("xhigh") | Some("x-high") => Ok(Self::XHigh),
            Some(other) => Err(format!("Unsupported effort level: '{}'", other)),
        }
    }

    pub const fn time_limit_ms(self) -> u64 {
        match self {
            Self::Low => EFFORT_TIME_LOW_MS,
            Self::Med => EFFORT_TIME_MED_MS,
            Self::High => EFFORT_TIME_HIGH_MS,
            Self::XHigh => EFFORT_TIME_XHIGH_MS,
        }
    }

    pub const fn search_config(self) -> EffortSearchConfig {
        match self {
            Self::Low => EffortSearchConfig {
                time_limit_ms: EFFORT_TIME_LOW_MS,
                beam_k: 24,
                pre_prune_k: 12,
                opp_top_k: 4,
                max_depth: 16,
                max_ply_branches: 10,
            },
            Self::Med => EffortSearchConfig {
                time_limit_ms: EFFORT_TIME_MED_MS,
                beam_k: 48,
                pre_prune_k: 24,
                opp_top_k: 6,
                max_depth: 24,
                max_ply_branches: 12,
            },
            Self::High => EffortSearchConfig {
                time_limit_ms: EFFORT_TIME_HIGH_MS,
                beam_k: 64,
                pre_prune_k: 36,
                opp_top_k: 8,
                max_depth: 32,
                max_ply_branches: 16,
            },
            Self::XHigh => EffortSearchConfig {
                time_limit_ms: EFFORT_TIME_XHIGH_MS,
                beam_k: 64,
                pre_prune_k: 36,
                opp_top_k: 8,
                max_depth: 32,
                max_ply_branches: 16,
            },
        }
    }
}

pub const REP_DICE_BUCKETS: [(u8, u8, f32); 5] = [
    (1, 3, 6.0 / 36.0),
    (2, 4, 10.0 / 36.0),
    (3, 4, 7.0 / 36.0),
    (4, 5, 7.0 / 36.0),
    (5, 6, 6.0 / 36.0),
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct Bitboard(pub [u64; 10]);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Move {
    pub x: u8,
    pub y: u8,
    pub w: u8,
    pub h: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DiceRoll(pub u8, pub u8);

pub const DICE_OUTCOMES: [(u8, u8, f32); 21] = [
    (1,1, 1.0/36.0), (2,2, 1.0/36.0), (3,3, 1.0/36.0),
    (4,4, 1.0/36.0), (5,5, 1.0/36.0), (6,6, 1.0/36.0),
    (1,2, 2.0/36.0), (1,3, 2.0/36.0), (1,4, 2.0/36.0), (1,5, 2.0/36.0), (1,6, 2.0/36.0),
    (2,3, 2.0/36.0), (2,4, 2.0/36.0), (2,5, 2.0/36.0), (2,6, 2.0/36.0),
    (3,4, 2.0/36.0), (3,5, 2.0/36.0), (3,6, 2.0/36.0),
    (4,5, 2.0/36.0), (4,6, 2.0/36.0),
    (5,6, 2.0/36.0),
];

#[derive(Clone, Copy, Debug)]
pub struct GameState {
    pub my_bb: Bitboard,
    pub opp_bb: Bitboard,
    pub my_score: u16,
    pub opp_score: u16,
    pub turn: u16,
}

#[derive(Clone, Copy, Debug)]
pub struct Afterstate {
    pub my_bb: Bitboard,
    pub opp_bb: Bitboard,
    pub my_score: u16,
    pub opp_score: u16,
    pub turn: u16,
}

#[derive(Clone, Debug)]
pub struct TopoFeatures {
    pub cauldron_size_map: [f32; NUM_CELLS],
    pub p_seal_my: [f32; NUM_CELLS],
    pub p_seal_opp: [f32; NUM_CELLS],
    pub my_elasticity: f32,
    pub opp_elasticity: f32,
    pub max_my_cauldron: u16,
    pub max_opp_cauldron: u16,
}

pub trait Evaluator: Send + Sync {
    fn evaluate(&self, state: &Afterstate, features: &TopoFeatures) -> f32;
    fn policy_top_k(&self, state: &GameState, moves: &[Move], k: usize) -> Vec<Move>;
    fn evaluate_batch(&self, items: &[(Afterstate, TopoFeatures)]) -> Vec<f32> {
        items.iter().map(|(s, f)| self.evaluate(s, f)).collect()
    }
}
