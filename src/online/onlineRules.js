const WIDTH = 40;
const HEIGHT = 15;
const NUM_CELLS = WIDTH * HEIGHT;

export function isLegalOnlinePlacement(grid, player, x, y, w, h) {
  if (!grid || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > WIDTH || y + h > HEIGHT) {
    return false;
  }
  let hasOwn = false;
  for (let i = 0; i < NUM_CELLS; i++) {
    if (grid[i] === player) {
      hasOwn = true;
      break;
    }
  }
  let touchesAnchor = false;
  if (!hasOwn) {
    if (player === 1 && x === 0 && y === 0) touchesAnchor = true;
    if (player === 2 && x + w === WIDTH && y + h === HEIGHT) touchesAnchor = true;
  }
  for (let dy = 0; dy < h; dy++) {
    const cy = y + dy;
    for (let dx = 0; dx < w; dx++) {
      const cx = x + dx;
      if (grid[cy * WIDTH + cx] !== 0) {
        return false;
      }
      if (hasOwn && !touchesAnchor) {
        if (
          (cx > 0 && grid[cy * WIDTH + (cx - 1)] === player) ||
          (cx + 1 < WIDTH && grid[cy * WIDTH + (cx + 1)] === player) ||
          (cy > 0 && grid[(cy - 1) * WIDTH + cx] === player) ||
          (cy + 1 < HEIGHT && grid[(cy + 1) * WIDTH + cx] === player)
        ) {
          touchesAnchor = true;
        }
      }
    }
  }
  return touchesAnchor;
}

export function getOnlineLegalPlacements(grid, player, w, h) {
  const placements = [];
  if (!grid || w <= 0 || h <= 0) return placements;
  for (let y = 0; y <= HEIGHT - h; y++) {
    for (let x = 0; x <= WIDTH - w; x++) {
      if (isLegalOnlinePlacement(grid, player, x, y, w, h)) {
        placements.push({ x, y, w, h });
      }
    }
  }
  return placements;
}

export function hasAnyOnlineLegalMove(grid, player, d1, d2) {
  if (getOnlineLegalPlacements(grid, player, d1, d2).length > 0) return true;
  if (d1 !== d2 && getOnlineLegalPlacements(grid, player, d2, d1).length > 0) return true;
  return false;
}

export function previewOnlineCapture(grid, player, x, y, w, h) {
  const next = grid.slice();
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      next[(y + dy) * WIDTH + (x + dx)] = player;
    }
  }

  let hasP1 = false;
  let hasP2 = false;
  for (let i = 0; i < NUM_CELLS; i++) {
    if (next[i] === 1) hasP1 = true;
    else if (next[i] === 2) hasP2 = true;
    if (hasP1 && hasP2) break;
  }
  if (!hasP1 || !hasP2) return [];

  const opp = player === 1 ? 2 : 1;
  const visited = new Uint8Array(NUM_CELLS);
  const queue = new Int32Array(NUM_CELLS);
  const captured = [];

  for (let start = 0; start < NUM_CELLS; start++) {
    if (next[start] !== 0 || visited[start]) continue;

    let head = 0;
    let tail = 0;
    visited[start] = 1;
    queue[tail++] = start;
    let touchesPlayer = false;
    let touchesOpp = false;

    while (head < tail) {
      const idx = queue[head++];
      const cx = idx % WIDTH;
      const cy = (idx - cx) / WIDTH;

      if (cx > 0) {
        const n = idx - 1;
        if (next[n] === 0) {
          if (!visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        } else if (next[n] === player) touchesPlayer = true;
        else if (next[n] === opp) touchesOpp = true;
      }
      if (cx + 1 < WIDTH) {
        const n = idx + 1;
        if (next[n] === 0) {
          if (!visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        } else if (next[n] === player) touchesPlayer = true;
        else if (next[n] === opp) touchesOpp = true;
      }
      if (cy > 0) {
        const n = idx - WIDTH;
        if (next[n] === 0) {
          if (!visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        } else if (next[n] === player) touchesPlayer = true;
        else if (next[n] === opp) touchesOpp = true;
      }
      if (cy + 1 < HEIGHT) {
        const n = idx + WIDTH;
        if (next[n] === 0) {
          if (!visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        } else if (next[n] === player) touchesPlayer = true;
        else if (next[n] === opp) touchesOpp = true;
      }
    }

    if (touchesPlayer && !touchesOpp) {
      for (let j = 0; j < tail; j++) {
        captured.push(queue[j]);
      }
    }
  }

  return captured;
}
