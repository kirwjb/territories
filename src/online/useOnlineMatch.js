import { useCallback, useEffect, useRef, useState } from 'react';
import { Client } from 'boardgame.io/client';
import { SocketIO } from 'boardgame.io/multiplayer';

const SESSION_KEY = 'territories.online_session.v1';

export function loadOnlineSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.matchID || !parsed?.serverUrl) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveOnlineSession(session) {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
      return;
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
  }
}

export function useOnlineMatch(session) {
  const clientRef = useRef(null);
  const [matchState, setMatchState] = useState(null);

  useEffect(() => {
    if (!session?.matchID || !session?.serverUrl) {
      setMatchState(null);
      return undefined;
    }

    const client = Client({
      game: {
        name: 'territories',
        moves: {
          placeRect: () => {},
          passTurn: () => {},
        },
      },
      matchID: session.matchID,
      playerID: session.playerID ?? undefined,
      credentials: session.credentials ?? undefined,
      multiplayer: SocketIO({ server: session.serverUrl }),
      debug: false,
    });

    clientRef.current = client;
    client.start();

    const unsubscribe = client.subscribe((state) => {
      if (!state) return;
      const { G, ctx } = state;
      const activePlayer = ctx.currentPlayer === '0' ? 1 : 2;
      const gameover = ctx.gameover;
      let winner = 0;
      if (gameover?.winner === '0') winner = 1;
      else if (gameover?.winner === '1') winner = 2;

      setMatchState({
        grid: G.grid,
        p1_score: G.p1Score,
        p2_score: G.p2Score,
        komi: G.komi,
        turn: G.turn,
        active_player: activePlayer,
        game_over: Boolean(gameover),
        winner,
        consecutive_passes: G.consecutivePasses,
        dice: G.dice || [1, 1],
        last_move: G.lastMove || null,
        captured_cells: G.capturedCells || [],
      });
    });

    return () => {
      unsubscribe();
      client.stop();
      clientRef.current = null;
    };
  }, [session?.matchID, session?.playerID, session?.credentials, session?.serverUrl]);

  const sendMove = useCallback((x, y, w, h) => {
    clientRef.current?.moves?.placeRect?.(x, y, w, h);
  }, []);

  const sendPass = useCallback(() => {
    clientRef.current?.moves?.passTurn?.();
  }, []);

  return { matchState, sendMove, sendPass };
}
