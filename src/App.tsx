import { useCallback, useEffect, useRef, useState } from 'react';
import { Bluetooth, Hand, Sparkles, X } from 'lucide-react';
import { ReceiverView } from './components/ReceiverView';
import { SenderView } from './components/SenderView';
import { useMediaPipeHands } from './hooks/useMediaPipeHands';
import { usePeerTransfer } from './hooks/usePeerTransfer';
import type {
  CapturedScreenshot,
  DeviceRole,
  PeerSignalMessage,
} from './types/airgrab';
import {
  captureFallbackScreen,
  captureFromDisplayVideo,
} from './utils/screenCapture';

type ActiveScreen = 'home' | 'sender' | 'receiver';

export default function App() {
  const [screen, setScreen] = useState<ActiveScreen>('home');
  const [codeInput, setCodeInput] = useState('');

  const role: DeviceRole = screen === 'receiver' ? 'receiver' : 'sender';

  // Persistent offscreen display video + stream so switching views or windows never drops frames
  const [screenActive, setScreenActive] = useState(false);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const internalDisplayVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewDisplayVideoRef = useRef<HTMLVideoElement | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // Transfer state + cache of recent grabs so TRANSFER_ALLOW always resolves exact ID
  const [lastSent, setLastSent] = useState<CapturedScreenshot | null>(null);
  const sentCacheRef = useRef<Map<string, CapturedScreenshot>>(new Map());
  const [incomingOfferId, setIncomingOfferId] = useState<string | null>(null);
  const incomingOfferIdRef = useRef<string | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [received, setReceived] = useState<CapturedScreenshot | null>(null);

  useEffect(() => {
    incomingOfferIdRef.current = incomingOfferId;
  }, [incomingOfferId]);

  const sendSignalRef = useRef<(msg: PeerSignalMessage) => boolean>(() => false);
  const peerStateRef = useRef<string>('disconnected');

  const handlePeerMessage = useCallback((msg: PeerSignalMessage) => {
    if (msg.type === 'SCREENSHOT_READY') {
      setIncomingOfferId(msg.id);
      setTransferring(false);
    } else if (msg.type === 'TRANSFER_ALLOW') {
      const cached =
        sentCacheRef.current.get(msg.id) ??
        Array.from(sentCacheRef.current.values()).pop() ??
        null;
      if (cached) {
        sendSignalRef.current({
          type: 'SCREENSHOT_DATA',
          id: cached.id,
          dataUrl: cached.dataUrl,
          width: cached.width,
          height: cached.height,
          timestamp: cached.timestamp,
        });
      }
    } else if (msg.type === 'TRANSFER_DENY') {
      // Nothing extra needed; Sender remains ready
    } else if (msg.type === 'SCREENSHOT_DATA') {
      setIncomingOfferId(null);
      setTransferring(false);
      setReceived({
        id: msg.id,
        dataUrl: msg.dataUrl,
        width: msg.width,
        height: msg.height,
        timestamp: msg.timestamp,
      });
    }
  }, []);

  const peer = usePeerTransfer({
    role,
    onMessage: handlePeerMessage,
  });

  useEffect(() => {
    sendSignalRef.current = peer.sendSignal;
    peerStateRef.current = peer.connectionState;
  }, [peer.sendSignal, peer.connectionState]);

  const setDisplayPreviewElement = useCallback((el: HTMLVideoElement | null) => {
    previewDisplayVideoRef.current = el;
    if (el && displayStreamRef.current && el.srcObject !== displayStreamRef.current) {
      el.srcObject = displayStreamRef.current;
      void el.play().catch(() => {});
    }
  }, []);

  const stopScreenShare = useCallback(() => {
    if (displayStreamRef.current) {
      displayStreamRef.current.getTracks().forEach((t) => t.stop());
      displayStreamRef.current = null;
    }
    if (internalDisplayVideoRef.current) {
      internalDisplayVideoRef.current.srcObject = null;
    }
    if (previewDisplayVideoRef.current) {
      previewDisplayVideoRef.current.srcObject = null;
    }
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    setScreenActive(false);
  }, []);

  const startScreenShare = useCallback(async () => {
    if (displayStreamRef.current) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      displayStreamRef.current = stream;

      if (!internalDisplayVideoRef.current) {
        const v = document.createElement('video');
        v.playsInline = true;
        v.muted = true;
        v.autoplay = true;
        internalDisplayVideoRef.current = v;
      }
      internalDisplayVideoRef.current.srcObject = stream;
      await internalDisplayVideoRef.current.play().catch(() => {});

      if (previewDisplayVideoRef.current) {
        previewDisplayVideoRef.current.srcObject = stream;
        await previewDisplayVideoRef.current.play().catch(() => {});
      }

      const [track] = stream.getVideoTracks();
      if (track) {
        track.addEventListener('ended', () => stopScreenShare());
      }
      if ('wakeLock' in navigator) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        } catch {
          // ignore
        }
      }
      setScreenActive(true);
    } catch {
      setScreenActive(false);
    }
  }, [stopScreenShare]);

  useEffect(() => {
    return () => {
      stopScreenShare();
    };
  }, [stopScreenShare]);

  const handleGrab = useCallback(() => {
    let cap: CapturedScreenshot | null = null;
    if (displayStreamRef.current && internalDisplayVideoRef.current) {
      cap = captureFromDisplayVideo(internalDisplayVideoRef.current);
    }
    if (!cap) {
      cap = captureFallbackScreen();
    }

    // Keep last 5 grabs in cache
    sentCacheRef.current.set(cap.id, cap);
    if (sentCacheRef.current.size > 5) {
      const oldestKey = sentCacheRef.current.keys().next().value;
      if (oldestKey) sentCacheRef.current.delete(oldestKey);
    }
    setLastSent(cap);

    if (peerStateRef.current === 'connected') {
      sendSignalRef.current({
        type: 'SCREENSHOT_READY',
        id: cap.id,
        width: cap.width,
        height: cap.height,
        timestamp: cap.timestamp,
      });
    }
  }, []);

  const handleAllow = useCallback(() => {
    const offerId = incomingOfferIdRef.current;
    if (!offerId) return;
    setTransferring(true);
    sendSignalRef.current({
      type: 'TRANSFER_ALLOW',
      id: offerId,
    });
  }, []);

  const handleDeny = useCallback(() => {
    const offerId = incomingOfferIdRef.current;
    if (!offerId) return;
    setIncomingOfferId(null);
    setTransferring(false);
    sendSignalRef.current({
      type: 'TRANSFER_DENY',
      id: offerId,
    });
  }, []);

  const hands = useMediaPipeHands({
    role,
    active: screen !== 'home',
    onGrab: handleGrab,
    onRelease: handleAllow,
  });

  // Upfront permissions on launch (Camera + Notifications + Bluetooth availability check)
  const upfrontRequestedRef = useRef(false);
  useEffect(() => {
    if (upfrontRequestedRef.current) return;
    upfrontRequestedRef.current = true;

    void hands.enableCamera();

    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      void Notification.requestPermission().catch(() => {});
    }
  }, [hands]);

  const openSender = () => {
    setScreen('sender');
    if (hands.permissionState !== 'granted') {
      void hands.enableCamera();
    }
    // getDisplayMedia requires a user gesture: request immediately on Sender tap
    if (!screenActive) {
      void startScreenShare();
    }
  };

  const openReceiver = () => {
    setScreen('receiver');
    if (hands.permissionState !== 'granted') {
      void hands.enableCamera();
    }
  };

  if (screen === 'sender') {
    return (
      <SenderView
        setVideoElement={hands.setVideoElement}
        canvasRef={hands.canvasRef}
        setDisplayPreviewElement={setDisplayPreviewElement}
        cameraState={hands.permissionState}
        modelLoading={hands.modelLoading}
        cameraError={hands.errorMessage}
        screenActive={screenActive}
        peerState={peer.connectionState}
        roomCode={peer.roomCode}
        chargeProgress={hands.chargeProgress}
        lastSent={lastSent}
        onBack={() => setScreen('home')}
        onEnableCamera={() => void hands.enableCamera()}
        onStartScreenShare={() => void startScreenShare()}
        onStopScreenShare={stopScreenShare}
        onGrab={handleGrab}
      />
    );
  }

  if (screen === 'receiver') {
    return (
      <ReceiverView
        setVideoElement={hands.setVideoElement}
        canvasRef={hands.canvasRef}
        cameraState={hands.permissionState}
        modelLoading={hands.modelLoading}
        cameraError={hands.errorMessage}
        peerState={peer.connectionState}
        roomCode={peer.roomCode}
        chargeProgress={hands.chargeProgress}
        hasIncomingOffer={incomingOfferId !== null}
        transferring={transferring}
        received={received}
        onBack={() => setScreen('home')}
        onEnableCamera={() => void hands.enableCamera()}
        onAllow={handleAllow}
        onDeny={handleDeny}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex items-center justify-center p-6">
      <div className="w-full max-w-sm flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <button
            type="button"
            onClick={openSender}
            className="h-44 rounded-3xl border border-neutral-200 bg-white hover:bg-neutral-50 active:scale-[0.99] transition-all flex flex-col items-center justify-center gap-3 cursor-pointer"
          >
            <Hand className="w-8 h-8 text-neutral-900" />
            <span className="text-lg font-semibold text-neutral-950">
              Sender
            </span>
          </button>

          <button
            type="button"
            onClick={openReceiver}
            className="h-44 rounded-3xl border border-neutral-200 bg-white hover:bg-neutral-50 active:scale-[0.99] transition-all flex flex-col items-center justify-center gap-3 cursor-pointer"
          >
            <Sparkles className="w-8 h-8 text-neutral-900" />
            <span className="text-lg font-semibold text-neutral-950">
              Receiver
            </span>
          </button>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-neutral-800">
              <Bluetooth className="w-4 h-4 text-neutral-700" />
              <span>Code</span>
            </div>

            {peer.roomCode ? (
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold text-neutral-950">
                  {peer.roomCode}
                </span>
                <span className="text-xs text-neutral-500">
                  {peer.connectionState === 'connected'
                    ? 'Connected'
                    : peer.connectionState === 'error'
                      ? 'Retry'
                      : 'Waiting'}
                </span>
                <button
                  type="button"
                  onClick={peer.disconnect}
                  aria-label="Disconnect"
                  className="p-1 text-neutral-400 hover:text-neutral-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => peer.createRoom()}
                className="text-xs font-medium text-neutral-700 hover:text-neutral-950 underline underline-offset-4 cursor-pointer"
              >
                New Code
              </button>
            )}
          </div>

          {!peer.roomCode && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (codeInput.length === 4) peer.joinRoom(codeInput);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={codeInput}
                onChange={(e) =>
                  setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                }
                placeholder="0000"
                aria-label="Pairing code"
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-neutral-200 bg-white font-mono text-base tracking-widest text-neutral-950 placeholder:text-neutral-300 focus:outline-none focus:border-neutral-900"
              />
              <button
                type="submit"
                disabled={codeInput.length !== 4}
                className="min-h-[44px] px-4 rounded-xl bg-neutral-950 hover:bg-neutral-800 disabled:opacity-35 text-white text-sm font-medium cursor-pointer"
              >
                Connect
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
