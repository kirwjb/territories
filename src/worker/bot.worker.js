import * as ort from 'onnxruntime-web/wasm';
import initWasm, {
  init_model,
  init_nnue,
  is_nnue_loaded,
  new_game,
  get_legal_placements,
  has_any_legal_move,
  preview_move_capture,
  inspect_position,
  restore_state,
  pass_turn,
  apply_human_move,
  compute_bot_move,
} from '../pkg/territories_wasm.js';

let ortSession = null;
const MAX_ORT_CHUNK = 48;
let nnueReady = false;
let nnueWarmPromise = null;
let msgQueue = Promise.resolve();
let searchGeneration = 0;
let activeSearchGeneration = 0;

const VALID_EFFORTS = new Set(['low', 'med', 'high', 'xhigh']);
const EFFORT_TIME_LIMITS_MS = {
  low: 1000,
  med: 3000,
  high: 5000,
  xhigh: 6000,
};

ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;

globalThis.__territoriesNowMs = () => performance.now();

globalThis.__territoriesIsSearchCancelled = () => activeSearchGeneration !== searchGeneration;

globalThis.__territoriesYieldWorker = () =>
  new Promise((resolve) => {
    if (typeof MessageChannel !== 'undefined') {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve();
      ch.port2.postMessage(null);
    } else {
      setTimeout(resolve, 0);
    }
  });

globalThis.__territoriesOrtInit = async (bytes) => {
  const modelBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sessionOptions = {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  };
  ortSession = await ort.InferenceSession.create(modelBytes, sessionOptions);
  return { channels: 8 };
};

globalThis.__territoriesOrtInfer = async (flatTensor, batchSize) => {
  if (!ortSession) {
    throw new Error('ONNX InferenceSession not initialized');
  }
  const channels = 8;
  const planeSize = channels * 15 * 40;
  const inputName = ortSession.inputNames?.[0] || 'input';
  const inputData = flatTensor instanceof Float32Array ? flatTensor : new Float32Array(flatTensor);
  const result = new Float32Array(batchSize);

  for (let start = 0; start < batchSize; start += MAX_ORT_CHUNK) {
    const count = Math.min(MAX_ORT_CHUNK, batchSize - start);
    const slice = inputData.subarray(start * planeSize, (start + count) * planeSize);
    const inputTensor = new ort.Tensor('float32', slice, [count, channels, 15, 40]);
    const outputs = await ortSession.run({ [inputName]: inputTensor });
    const isLogit = Boolean(outputs.win_logit) && !outputs.value;
    const valueOutput = outputs.value || outputs.win_logit || Object.values(outputs)[0];
    if (isLogit) {
      const data = valueOutput.data;
      for (let i = 0; i < data.length; i++) {
        result[start + i] = 1.0 / (1.0 + Math.exp(-data[i]));
      }
    } else {
      result.set(valueOutput.data, start);
    }
  }
  return result;
};

async function ensureNnueReady() {
  if (nnueReady || is_nnue_loaded()) {
    nnueReady = true;
    return { nnueReady: true, alreadyLoaded: true, warmMs: 0 };
  }
  if (!nnueWarmPromise) {
    nnueWarmPromise = (async () => {
      const t0 = performance.now();
      const resp = await fetch(`${import.meta.env.BASE_URL}whale_3_0.nnue`);
      if (!resp.ok) {
        throw new Error(`Failed to fetch whale_3_0.nnue: HTTP ${resp.status}`);
      }
      const buf = await resp.arrayBuffer();
      await Promise.resolve(init_nnue(new Uint8Array(buf)));
      nnueReady = true;
      return {
        nnueReady: true,
        alreadyLoaded: false,
        warmMs: Math.round(performance.now() - t0),
      };
    })();
  }
  try {
    return await nnueWarmPromise;
  } catch (err) {
    nnueWarmPromise = null;
    throw err;
  }
}

function getChannelLabels() {
  return [
    'Ch0: Active Player',
    'Ch1: Opponent',
    'Ch2: Perimeter',
    'Ch3: Pocket Size',
    'Ch4: Seal (Active)',
    'Ch5: Seal (Opp)',
    'Ch6: Score Norm',
    'Ch7: Elasticity',
  ];
}
function formatMoveResponse(res, elapsedMs, includeDevTrace) {
  const data = {
    move: res.last_move ?? null,
    boardState: res.state,
    capturedCells: res.captured_cells ?? [],
    scores: {
      p1: res.state.p1_score,
      p2: res.state.p2_score,
    },
    winner: res.state.winner,
    result: res,
  };
  if (elapsedMs !== undefined) {
    data.elapsedMs = elapsedMs;
    data.latencyMs = elapsedMs;
  }
  if (import.meta.env.DEV && includeDevTrace && res.telemetry) {
    const tel = res.telemetry;
    data.debugTrace = {
      modelVersion: tel.model_version ?? 'v2-8ch',
      inputTensor: Array.from(tel.channels_flat || []),
      channelLabels: getChannelLabels(),
      riskMap: Array.from(tel.risk_map || []),
      evalWinProb: tel.eval_win_prob,
      perspectivePlayer: tel.perspective_player,
      candidates: (tel.candidates || []).map((c) => ({
        x: c.x,
        y: c.y,
        w: c.w,
        h: c.h,
        heuristicScore: c.heuristic_score,
        loopCaptureCells: c.capture_cells,
        loopCaptureBonus: c.capture_bonus,
        cnnP1: c.p1_prob ?? null,
        cnnP2: c.p2_prob ?? null,
        whaleScore: c.aux_score ?? null,
        whaleSigmoid: c.aux_sigmoid ?? null,
        vetoed: Boolean(c.vetoed),
        penalty: c.penalty ?? 0,
        finalScore: c.final_score ?? null,
        selected: Boolean(c.selected),
      })),
      arbitration: tel.arbitration
        ? {
            status: tel.arbitration.status,
            cnnTopMove: tel.arbitration.primary_move ?? null,
            whaleTopMove: tel.arbitration.aux_move ?? null,
            vetoReason: tel.arbitration.veto_reason ?? null,
          }
        : null,
    };
  }
  return data;
}

async function handleMessage({ id, type, payload = {} }) {
  try {
    switch (type) {
      case 'INIT': {
        const t0 = performance.now();
        await initWasm();
        const modelResp = await fetch(`${import.meta.env.BASE_URL}bot.onnx`);
        if (!modelResp.ok) {
          throw new Error(`Failed to fetch bot.onnx: HTTP ${modelResp.status}`);
        }
        const buf = await modelResp.arrayBuffer();
        await init_model(new Uint8Array(buf));
        const initMs = Math.round(performance.now() - t0);
        self.postMessage({ id, ok: true, data: { initMs } });
        break;
      }
      case 'WARM_XHIGH': {
        const warm = await ensureNnueReady();
        self.postMessage({ id, ok: true, data: warm });
        break;
      }
      case 'NEW_GAME': {
        const komi = payload?.komi ?? 18;
        const state = new_game(komi);
        self.postMessage({ id, ok: true, data: state });
        break;
      }
      case 'GET_LEGAL': {
        const placements = get_legal_placements(payload.w, payload.h);
        const hasAny = has_any_legal_move(payload.d1, payload.d2);
        const captureMap = {};
        for (const p of placements) {
          const cells = preview_move_capture(p.x, p.y, p.w, p.h);
          if (cells && cells.length > 0) {
            captureMap[p.y * 40 + p.x] = Array.from(cells);
          }
        }
        self.postMessage({ id, ok: true, data: { placements, hasAny, captureMap } });
        break;
      }
      case 'HUMAN_MOVE': {
        const res = apply_human_move(payload.x, payload.y, payload.w, payload.h);
        self.postMessage({ id, ok: true, data: formatMoveResponse(res, undefined, false) });
        break;
      }
      case 'PASS_TURN': {
        const res = pass_turn();
        self.postMessage({ id, ok: true, data: formatMoveResponse(res, undefined, false) });
        break;
      }
      case 'BOT_MOVE': {
        const effort = typeof payload?.effort === 'string' ? payload.effort.toLowerCase() : 'med';
        if (!VALID_EFFORTS.has(effort)) {
          throw new Error(`Invalid effort level: ${effort}`);
        }
        const wantTrace = import.meta.env.DEV ? Boolean(payload?.includeTrace) : false;
        const timeLimitMs = EFFORT_TIME_LIMITS_MS[effort];
        activeSearchGeneration = searchGeneration;
        const t0 = performance.now();
        if (effort === 'xhigh') {
          await ensureNnueReady();
        }
        const res = await compute_bot_move(payload.d1, payload.d2, effort, wantTrace, timeLimitMs);
        const elapsedMs = Math.round(performance.now() - t0);
        self.postMessage({ id, ok: true, data: formatMoveResponse(res, elapsedMs, wantTrace) });
        break;
      }
      case 'INSPECT_POSITION': {
        if (!import.meta.env.DEV) {
          throw new Error('Disabled in production');
        }
        const insp = inspect_position();
        const inputTensor = Array.from(insp.channels_flat || []);
        let evalWinProb = 0.5;
        if (ortSession && inputTensor.length === 4800) {
          const out = await globalThis.__territoriesOrtInfer(inputTensor, 1);
          const pActive = Number(out[0] ?? 0.5);
          evalWinProb = insp.perspective_player === 1 ? pActive : 1.0 - pActive;
        }
        self.postMessage({
          id,
          ok: true,
          data: {
            modelVersion: 'v2-8ch',
            inputTensor,
            channelLabels: getChannelLabels(),
            riskMap: Array.from(insp.risk_map || []),
            evalWinProb,
            perspectivePlayer: 1,
          },
        });
        break;
      }
      case 'PREVIEW_CAPTURE': {
        if (!import.meta.env.DEV) {
          throw new Error('Disabled in production');
        }
        const cells = preview_move_capture(payload.x, payload.y, payload.w, payload.h);
        self.postMessage({ id, ok: true, data: { cells: Array.from(cells || []) } });
        break;
      }
      case 'RESTORE_STATE': {
        const restored = restore_state(
          new Uint8Array(payload.grid),
          payload.p1Score ?? 0,
          payload.p2Score ?? 0,
          payload.turn ?? 0,
          payload.consecutivePasses ?? 0,
          payload.komi ?? 18,
        );
        self.postMessage({ id, ok: true, data: restored });
        break;
      }
      default:
        throw new Error(`Unknown worker message type: ${type}`);
    }
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

self.onmessage = (event) => {
  const msgType = event.data?.type;
  if (msgType === 'NEW_GAME' || msgType === 'RESTORE_STATE') {
    searchGeneration += 1;
  }
  msgQueue = msgQueue.then(() => handleMessage(event.data));
};
