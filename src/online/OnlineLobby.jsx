import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LobbyClient } from 'boardgame.io/client';

const isSinglePort = import.meta.env.VITE_SINGLE_PORT === '1';
const DEFAULT_SERVER =
  import.meta.env.VITE_API_URL ||
  (isSinglePort
    ? window.location.origin
    : `${window.location.protocol}//${window.location.hostname}:8000`);
const GAME_NAME = 'territories';

function getInitialServerUrl() {
  const saved = localStorage.getItem('territories.online_server');
  if (!saved) return DEFAULT_SERVER;
  if (isSinglePort && /:8000\/?$/.test(saved) && window.location.port !== '8000') {
    return DEFAULT_SERVER;
  }
  if (!isSinglePort && saved === window.location.origin && window.location.port !== '8000') {
    return DEFAULT_SERVER;
  }
  if (saved.includes('localhost') && window.location.hostname !== 'localhost') {
    return DEFAULT_SERVER;
  }
  return saved;
}

export default function OnlineLobby({ t, onEnterMatch, onBack }) {
  const [serverUrl, setServerUrl] = useState(getInitialServerUrl);
  const [playerName, setPlayerName] = useState(
    () => localStorage.getItem('territories.online_name') || 'Player',
  );
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [joinedInfo, setJoinedInfo] = useState(null);

  const client = useMemo(
    () => new LobbyClient({ server: serverUrl.trim().replace(/\/+$/, '') }),
    [serverUrl],
  );

  const refreshRooms = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const res = await client.listMatches(GAME_NAME);
        setMatches(res.matches || []);
        if (silent) setError('');
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [client],
  );

  useEffect(() => {
    refreshRooms(false);
    const timer = setInterval(() => {
      refreshRooms(true);
    }, 2000);
    return () => clearInterval(timer);
  }, [refreshRooms]);

  const handleSaveName = (val) => {
    setPlayerName(val);
    localStorage.setItem('territories.online_name', val);
  };

  const handleSaveServer = (val) => {
    setServerUrl(val);
    localStorage.setItem('territories.online_server', val);
  };

  const handleCreateRoom = async () => {
    const cleanName = playerName.trim() || 'Player';
    setLoading(true);
    setError('');
    try {
      const { matchID } = await client.createMatch(GAME_NAME, { numPlayers: 2 });
      const { playerCredentials } = await client.joinMatch(GAME_NAME, matchID, {
        playerID: '0',
        playerName: cleanName,
      });
      setJoinedInfo({ matchID, playerID: '0', credentials: playerCredentials });
      await refreshRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = async (matchID, playerID) => {
    const cleanName = playerName.trim() || 'Player';
    setLoading(true);
    setError('');
    try {
      const { playerCredentials } = await client.joinMatch(GAME_NAME, matchID, {
        playerID: String(playerID),
        playerName: cleanName,
      });
      setJoinedInfo({ matchID, playerID: String(playerID), credentials: playerCredentials });
      await refreshRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLeaveRoom = async (matchID) => {
    if (!joinedInfo || joinedInfo.matchID !== matchID) return;
    setLoading(true);
    setError('');
    try {
      await client.leaveMatch(GAME_NAME, matchID, {
        playerID: joinedInfo.playerID,
        credentials: joinedInfo.credentials,
      });
      setJoinedInfo(null);
      await refreshRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="online-lobby" aria-label={t.onlineLobbyTitle}>
      <div className="online-lobby-card">
        <div className="online-lobby-header">
          <div>
            <h2>{t.onlineLobbyTitle}</h2>
            <p className="online-lobby-sub">{t.onlineLobbySub}</p>
          </div>
          <button type="button" className="hud-btn" onClick={onBack}>
            {t.backToOffline}
          </button>
        </div>

        <div className="online-form-row">
          <label className="online-field">
            <span>{t.onlineNickname}</span>
            <input
              type="text"
              value={playerName}
              maxLength={24}
              onChange={(e) => handleSaveName(e.target.value)}
            />
          </label>
          <label className="online-field">
            <span>{t.onlineServer}</span>
            <input
              type="text"
              value={serverUrl}
              onChange={(e) => handleSaveServer(e.target.value)}
            />
          </label>
        </div>

        <div className="online-actions">
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            disabled={loading}
            onClick={handleCreateRoom}
          >
            {t.onlineCreateRoom}
          </button>
          <button
            type="button"
            className="hud-btn"
            disabled={loading}
            onClick={() => refreshRooms(false)}
          >
            {t.onlineRefresh}
          </button>
        </div>

        {error && <div className="online-error">{error}</div>}

        <div className="online-rooms-list">
          {matches.length === 0 ? (
            <div className="online-empty">{t.onlineNoRooms}</div>
          ) : (
            matches.map((m) => {
              const p0 = m.players?.[0];
              const p1 = m.players?.[1];
              const freeSeat = !p0?.name ? '0' : !p1?.name ? '1' : null;
              const isJoinedHere = joinedInfo?.matchID === m.matchID;
              const isFull = Boolean(p0?.name && p1?.name);

              return (
                <div key={m.matchID} className="online-room-row">
                  <div className="online-room-id">{m.matchID}</div>
                  <div className="online-room-players">
                    <span className="p1-name">{p0?.name || '...'}</span>
                    <span className="vs-sep">vs</span>
                    <span className="p2-name">{p1?.name || '...'}</span>
                  </div>
                  <div className="online-room-btns">
                    {isJoinedHere && (
                      <button
                        type="button"
                        className="hud-btn"
                        disabled={loading}
                        onClick={() => handleLeaveRoom(m.matchID)}
                      >
                        {t.onlineLeave}
                      </button>
                    )}
                    {!isJoinedHere && freeSeat !== null && !joinedInfo && (
                      <button
                        type="button"
                        className="hud-btn"
                        disabled={loading}
                        onClick={() => handleJoinRoom(m.matchID, freeSeat)}
                      >
                        {t.onlineJoin}
                      </button>
                    )}
                    {isJoinedHere && isFull && (
                      <button
                        type="button"
                        className="hud-btn hud-btn-primary"
                        onClick={() =>
                          onEnterMatch({
                            serverUrl: serverUrl.trim().replace(/\/+$/, ''),
                            matchID: m.matchID,
                            playerID: joinedInfo.playerID,
                            credentials: joinedInfo.credentials,
                            playerName,
                          })
                        }
                      >
                        {t.onlinePlay}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
