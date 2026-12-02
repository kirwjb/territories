
export async function ortBridgeInit(bytes) {
  if (typeof globalThis.__territoriesOrtInit !== 'function') {
    throw new Error('ONNX bridge not initialized in worker');
  }
  return await globalThis.__territoriesOrtInit(bytes);
}
export async function ortBridgeInfer(flatTensor, batchSize) {
  if (typeof globalThis.__territoriesOrtInfer !== 'function') {
    throw new Error('ONNX inference bridge not initialized in worker');
  }
  return await globalThis.__territoriesOrtInfer(flatTensor, batchSize);
}
export function nowMs() {
  if (typeof globalThis.__territoriesNowMs === 'function') {
    return globalThis.__territoriesNowMs();
  }
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}
export function isSearchCancelled() {
  if (typeof globalThis.__territoriesIsSearchCancelled === 'function') {
    return Boolean(globalThis.__territoriesIsSearchCancelled());
  }
  return false;
}
export async function yieldWorker() {
  if (typeof globalThis.__territoriesYieldWorker === 'function') {
    return await globalThis.__territoriesYieldWorker();
  }
}
