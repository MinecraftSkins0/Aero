import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { type DataConnection } from 'peerjs';
import type {
  DeviceRole,
  PeerConnectionState,
  PeerSignalMessage,
} from '../types/airgrab';

const PEER_PREFIX = 'airgrab-v1-';
const SESSION_KEY = 'aerosnap_peer_session';
const MAX_CREATE_RETRIES = 3;
const MAX_JOIN_RETRIES = 4;

type PairingMode = 'none' | 'host' | 'guest';

function randomRoomCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function savePeerSession(code: string, mode: PairingMode): void {
  try {
    if (code && mode !== 'none') {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code, mode }));
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function loadPeerSession(): { code: string; mode: PairingMode } | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code?: string; mode?: PairingMode };
    if (
      parsed.code &&
      /^\d{4}$/.test(parsed.code) &&
      (parsed.mode === 'host' || parsed.mode === 'guest')
    ) {
      return { code: parsed.code, mode: parsed.mode };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

interface UsePeerTransferOptions {
  role: DeviceRole;
  onMessage: (msg: PeerSignalMessage, fromId: string) => void;
}

export interface PeerTransferState {
  roomCode: string;
  connectionState: PeerConnectionState;
  remoteRole: DeviceRole | null;
  errorMessage: string | null;
  createRoom: (preferredCode?: string) => void;
  joinRoom: (code: string) => void;
  disconnect: () => void;
  sendSignal: (msg: PeerSignalMessage) => boolean;
}

export function usePeerTransfer({
  role,
  onMessage,
}: UsePeerTransferOptions): PeerTransferState {
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const roleRef = useRef<DeviceRole>(role);
  const onMessageRef = useRef(onMessage);

  const [roomCode, setRoomCode] = useState('');
  const [connectionState, setConnectionState] =
    useState<PeerConnectionState>('disconnected');
  const [remoteRole, setRemoteRole] = useState<DeviceRole | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const modeRef = useRef<PairingMode>('none');
  const roomCodeRef = useRef('');
  const connectionStateRef = useRef<PeerConnectionState>('disconnected');

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    roomCodeRef.current = roomCode;
  }, [roomCode]);

  useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);

  const clientInstanceIdRef = useRef(Math.random().toString(36).slice(2, 8));

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const cleanup = useCallback(() => {
    clearRetryTimer();
    if (connRef.current) {
      try {
        connRef.current.close();
      } catch {
        // ignore
      }
      connRef.current = null;
    }
    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    }
    if (bcRef.current) {
      try {
        bcRef.current.close();
      } catch {
        // ignore
      }
      bcRef.current = null;
    }
    if (mountedRef.current) {
      setRemoteRole(null);
    }
  }, [clearRetryTimer]);

  const setupBroadcastFallback = useCallback((code: string) => {
    if (typeof BroadcastChannel === 'undefined') return;
    if (bcRef.current) {
      bcRef.current.close();
    }
    const bc = new BroadcastChannel(`airgrab-room-${code}`);
    bc.onmessage = (event: MessageEvent) => {
      if (!mountedRef.current) return;
      const payload = event.data as {
        senderInstanceId?: string;
        kind?: 'HELLO' | 'HELLO_ACK' | 'SIGNAL';
        msg?: PeerSignalMessage;
        role?: DeviceRole;
      };
      if (!payload || payload.senderInstanceId === clientInstanceIdRef.current) {
        return;
      }

      if (payload.kind === 'HELLO') {
        setConnectionState('connected');
        if (payload.role) setRemoteRole(payload.role);
        bc.postMessage({
          senderInstanceId: clientInstanceIdRef.current,
          kind: 'HELLO_ACK',
          role: roleRef.current,
        });
      } else if (payload.kind === 'HELLO_ACK') {
        setConnectionState('connected');
        if (payload.role) setRemoteRole(payload.role);
      } else if (payload.kind === 'SIGNAL' && payload.msg) {
        if (payload.msg.type === 'ROLE_SYNC') {
          setRemoteRole(payload.msg.role);
        } else {
          onMessageRef.current(
            payload.msg,
            `local-${payload.senderInstanceId}`
          );
        }
      }
    };
    bcRef.current = bc;
    bc.postMessage({
      senderInstanceId: clientInstanceIdRef.current,
      kind: 'HELLO',
      role: roleRef.current,
    });
  }, []);

  const attachConnection = useCallback((conn: DataConnection) => {
    if (connRef.current && connRef.current !== conn) {
      try {
        connRef.current.close();
      } catch {
        // ignore
      }
    }
    connRef.current = conn;

    const onOpen = () => {
      if (!mountedRef.current) return;
      clearRetryTimer();
      setConnectionState('connected');
      setErrorMessage(null);
      try {
        conn.send({ type: 'ROLE_SYNC', role: roleRef.current } satisfies PeerSignalMessage);
      } catch {
        // ignore
      }
    };

    if (conn.open) {
      onOpen();
    } else {
      conn.on('open', onOpen);
    }

    conn.on('data', (raw: unknown) => {
      if (!mountedRef.current) return;
      const msg = raw as PeerSignalMessage;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;
      if (msg.type === 'ROLE_SYNC') {
        setRemoteRole(msg.role);
        return;
      }
      onMessageRef.current(msg, conn.peer);
    });

    conn.on('close', () => {
      if (!mountedRef.current) return;
      if (connRef.current === conn) {
        connRef.current = null;
        setRemoteRole(null);
        setConnectionState((prev) =>
          prev === 'disconnected' ? 'disconnected' : 'waiting'
        );
      }
    });

    conn.on('error', (err) => {
      if (!mountedRef.current) return;
      setErrorMessage(err?.message || 'Connection error.');
    });
  }, [clearRetryTimer]);

  const createRoomInternal = useCallback(
    (preferredCode?: string, attempt = 0) => {
      if (!mountedRef.current) return;
      cleanup();

      const code =
        preferredCode && /^\d{4}$/.test(preferredCode)
          ? preferredCode
          : randomRoomCode();
      modeRef.current = 'host';
      roomCodeRef.current = code;
      savePeerSession(code, 'host');
      setRoomCode(code);
      setErrorMessage(null);
      setConnectionState('creating');

      setupBroadcastFallback(code);

      const hostId = `${PEER_PREFIX}${code}-host`;
      const peer = new Peer(hostId, { debug: 0 });
      peerRef.current = peer;

      peer.on('open', () => {
        if (!mountedRef.current) return;
        setConnectionState((prev) =>
          prev === 'connected' ? 'connected' : 'waiting'
        );
      });

      peer.on('connection', (conn) => {
        attachConnection(conn);
      });

      peer.on('disconnected', () => {
        if (!mountedRef.current || peer.destroyed) return;
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      });

      peer.on('error', (err) => {
        if (!mountedRef.current) return;
        if (err.type === 'unavailable-id' && !preferredCode && attempt < MAX_CREATE_RETRIES) {
          createRoomInternal(undefined, attempt + 1);
          return;
        }
        setErrorMessage(err.message || 'Connection unavailable.');
        setConnectionState((prev) =>
          prev === 'connected' ? 'connected' : 'error'
        );
      });
    },
    [attachConnection, cleanup, setupBroadcastFallback]
  );

  const createRoom = useCallback(
    (preferredCode?: string) => {
      createRoomInternal(preferredCode, 0);
    },
    [createRoomInternal]
  );

  const joinRoomInternal = useCallback(
    (rawCode: string, attempt = 0) => {
      if (!mountedRef.current) return;
      const code = rawCode.replace(/\D/g, '').slice(0, 4);
      if (code.length !== 4) {
        setErrorMessage('Enter 4 digits.');
        return;
      }

      cleanup();
      modeRef.current = 'guest';
      roomCodeRef.current = code;
      savePeerSession(code, 'guest');
      setRoomCode(code);
      setErrorMessage(null);
      setConnectionState('connecting');

      setupBroadcastFallback(code);

      const guestId = `${PEER_PREFIX}${code}-guest-${clientInstanceIdRef.current}`;
      const hostId = `${PEER_PREFIX}${code}-host`;
      const peer = new Peer(guestId, { debug: 0 });
      peerRef.current = peer;

      const connectToHost = () => {
        if (!mountedRef.current || peer.destroyed) return;
        const conn = peer.connect(hostId, { reliable: true });
        attachConnection(conn);
      };

      peer.on('open', connectToHost);

      peer.on('disconnected', () => {
        if (!mountedRef.current || peer.destroyed) return;
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      });

      peer.on('error', (err) => {
        if (!mountedRef.current) return;
        if (err.type === 'peer-unavailable' && attempt < MAX_JOIN_RETRIES) {
          clearRetryTimer();
          retryTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current && !connRef.current?.open) {
              joinRoomInternal(code, attempt + 1);
            }
          }, 1400);
          return;
        }
        setErrorMessage(
          err.type === 'peer-unavailable' ? `Code ${code} not found.` : err.message || 'Connect failed.'
        );
        setConnectionState((prev) =>
          prev === 'connected' ? 'connected' : 'error'
        );
      });
    },
    [attachConnection, cleanup, clearRetryTimer, setupBroadcastFallback]
  );

  const joinRoom = useCallback(
    (code: string) => {
      joinRoomInternal(code, 0);
    },
    [joinRoomInternal]
  );

  const disconnect = useCallback(() => {
    modeRef.current = 'none';
    roomCodeRef.current = '';
    savePeerSession('', 'none');
    cleanup();
    setRoomCode('');
    setErrorMessage(null);
    setConnectionState('disconnected');
  }, [cleanup]);

  const sendSignal = useCallback((msg: PeerSignalMessage): boolean => {
    let sent = false;
    if (connRef.current && connRef.current.open) {
      try {
        connRef.current.send(msg);
        sent = true;
      } catch {
        // fallback below
      }
    }
    if (!sent && bcRef.current) {
      bcRef.current.postMessage({
        senderInstanceId: clientInstanceIdRef.current,
        kind: 'SIGNAL',
        msg,
      });
      sent = true;
    }
    return sent;
  }, []);

  useEffect(() => {
    if (connectionState === 'connected') {
      sendSignal({ type: 'ROLE_SYNC', role });
    }
  }, [role, connectionState, sendSignal]);

  // Restore pairing session automatically on mount if WebView reloaded during app switch
  useEffect(() => {
    const saved = loadPeerSession();
    if (saved) {
      if (saved.mode === 'host') {
        createRoomInternal(saved.code, 0);
      } else {
        joinRoomInternal(saved.code, 0);
      }
    }
  }, [createRoomInternal, joinRoomInternal]);

  // Recover signaling & data channel seamlessly when returning from another app or screen lock
  useEffect(() => {
    const recoverPairing = () => {
      if (document.visibilityState === 'hidden') return;
      const code = roomCodeRef.current;
      const mode = modeRef.current;
      if (!code || mode === 'none') return;

      if (bcRef.current) {
        try {
          bcRef.current.postMessage({
            senderInstanceId: clientInstanceIdRef.current,
            kind: 'HELLO',
            role: roleRef.current,
          });
        } catch {
          // ignore
        }
      }

      const peer = peerRef.current;
      if (!peer || peer.destroyed || connectionStateRef.current === 'error') {
        if (mode === 'host') {
          createRoomInternal(code, 0);
        } else {
          joinRoomInternal(code, 0);
        }
        return;
      }

      if (peer.disconnected) {
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      }

      if (mode === 'guest' && (!connRef.current || !connRef.current.open)) {
        try {
          const hostId = `${PEER_PREFIX}${code}-host`;
          const conn = peer.connect(hostId, { reliable: true });
          attachConnection(conn);
        } catch {
          // ignore
        }
      }
    };

    document.addEventListener('visibilitychange', recoverPairing);
    window.addEventListener('focus', recoverPairing);
    window.addEventListener('online', recoverPairing);
    return () => {
      document.removeEventListener('visibilitychange', recoverPairing);
      window.removeEventListener('focus', recoverPairing);
      window.removeEventListener('online', recoverPairing);
    };
  }, [attachConnection, createRoomInternal, joinRoomInternal]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanup();
    };
  }, [cleanup]);

  return {
    roomCode,
    connectionState,
    remoteRole,
    errorMessage,
    createRoom,
    joinRoom,
    disconnect,
    sendSignal,
  };
}
