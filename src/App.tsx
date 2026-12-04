import { useCallback, useEffect, useRef, useState } from 'react';
import { Bluetooth, Hand, Settings, Sparkles, X } from 'lucide-react';
import { PermissionsSettingsView } from './components/PermissionsSettingsView';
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
  captureDashboardInterface,
  captureFromDisplayVideo,
} from './utils/screenCapture';

type ActiveScreen = 'home' | 'sender' | 'receiver' | 'settings';

export default function App() {
  const [screen, setScreen] = useState<ActiveScreen>('home');
  const returnScreenRef = useRef<'home' | 'sender' | 'receiver'>('home');
  const [codeInput, setCodeInput] = useState('');

  const role: DeviceRole = screen === 'receiver' ? 'receiver' : 'sender';

  // Screen share & Wake Lock state
  const [screenActive, setScreenActive] = useState(false);
  const [screenMessage, setScreenMessage] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const internalDisplayVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewDisplayVideoRef = useRef<HTMLVideoElement | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // Sender state
  const [lastSent, setLastSent] = useState<CapturedScreenshot | null>(null);
  const [sendStatus, setSendStatus] = useState<string | null>(null);

  // Receiver locked queue + large floating popup + revealed history
  const [pendingLocked, setPendingLocked] = useState<CapturedScreenshot[]>([]);
  const pendingLockedRef = useRef<CapturedScreenshot[]>([]);
  const [popupScreenshot, setPopupScreenshot] =
    useState<CapturedScreenshot | null>(null);
  const [recentRevealed, setRecentRevealed] = useState<CapturedScreenshot[]>([]);

  useEffect(() => {
    pendingLockedRef.current = pendingLocked;
  }, [pendingLocked]);

  const sendSignalRef = useRef<(msg: PeerSignalMessage) => boolean>(() => false);
  const peerStateRef = useRef<string>('disconnected');
  const roomCodeRef = useRef<string>('');
  const screenActiveRef = useRef<boolean>(false);

  useEffect(() => {
    screenActiveRef.current = screenActive;
  }, [screenActive]);

  const handlePeerMessage = useCallback((msg: PeerSignalMessage) => {
    if (msg.type === 'SCREENSHOT_DATA') {
      const incoming: CapturedScreenshot = {
        id: msg.id,
        dataUrl: msg.dataUrl,
        width: msg.width,
        height: msg.height,
        timestamp: msg.timestamp,
      };
      // Hold incoming screenshot in locked state — do NOT display until Fist -> Open Palm reveal
      setPendingLocked((prev) => [...prev, incoming]);
    }
  }, []);

  const peer = usePeerTransfer({
    role,
    onMessage: handlePeerMessage,
  });

  useEffect(() => {
    sendSignalRef.current = peer.sendSignal;
    peerStateRef.current = peer.connectionState;
    roomCodeRef.current = peer.roomCode;
  }, [peer.sendSignal, peer.connectionState, peer.roomCode]);

  // Persist room code lightly in sessionStorage to survive WebView reloads
  useEffect(() => {
    if (peer.roomCode) {
      try {
        sessionStorage.setItem('aerosnap_room_code', peer.roomCode);
      } catch {
        // ignore storage errors
      }
    }
  }, [peer.roomCode]);

  const setDisplayPreviewElement = useCallback((el: HTMLVideoElement | null) => {
    previewDisplayVideoRef.current = el;
    if (el && displayStreamRef.current && el.srcObject !== displayStreamRef.current) {
      el.srcObject = displayStreamRef.current;
      void el.play().catch(() => {});
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (wakeLockRef.current) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
          setWakeLockActive(false);
        }
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
  }, []);

  const toggleWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      await releaseWakeLock();
    } else {
      await acquireWakeLock();
    }
  }, [acquireWakeLock, releaseWakeLock]);

  const stopScreenShare = useCallback(
    (silent = false) => {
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
      void releaseWakeLock();
      setScreenActive(false);
      if (!silent) {
        setScreenMessage('Screen sharing stopped.');
      }
    },
    [releaseWakeLock]
  );

  // Must be called directly inside the Share Screen button click handler
  const startScreenShare = useCallback(async () => {
    if (displayStreamRef.current) {
      stopScreenShare(false);
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      setScreenActive(false);
      setScreenMessage(
        'Screen sharing is unavailable in this mobile browser or WebView. Grab will capture the live dashboard interface instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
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
        track.addEventListener('ended', () => stopScreenShare(false));
      }

      await acquireWakeLock();
      setScreenActive(true);
      setScreenMessage('Screen sharing active.');
    } catch (err) {
      setScreenActive(false);
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotSupportedError' || err instanceof TypeError) {
        setScreenMessage(
          'Screen sharing is not supported in this browser/WebView. Grab will capture the live dashboard interface instead.'
        );
      } else if (name === 'NotAllowedError' || name === 'AbortError') {
        setScreenMessage(
          'Screen share prompt was canceled or blocked. Tap Share Screen to retry, or tap Grab to capture the dashboard view.'
        );
      } else {
        setScreenMessage(
          'Unable to start screen share here. Grab will capture the live dashboard interface instead.'
        );
      }
    }
  }, [acquireWakeLock, stopScreenShare]);

  useEffect(() => {
    return () => {
      stopScreenShare(true);
    };
  }, [stopScreenShare]);

  const handsRef = useRef<{
    getCameraVideoElement: () => HTMLVideoElement | null;
    isMirrored: boolean;
  }>({
    getCameraVideoElement: () => null,
    isMirrored: true,
  });

  // Sender: capture active screen share OR live dashboard interface and send immediately
  const handleGrab = useCallback(() => {
    let cap: CapturedScreenshot | null = null;
    if (displayStreamRef.current && internalDisplayVideoRef.current) {
      cap = captureFromDisplayVideo(internalDisplayVideoRef.current);
    }
    if (!cap) {
      cap = captureDashboardInterface({
        cameraVideo: handsRef.current.getCameraVideoElement(),
        isMirrored: handsRef.current.isMirrored,
        roomCode: roomCodeRef.current,
        peerConnected: peerStateRef.current === 'connected',
        screenActive: screenActiveRef.current,
      });
    }

    setLastSent(cap);

    if (peerStateRef.current === 'connected') {
      const sent = sendSignalRef.current({
        type: 'SCREENSHOT_DATA',
        id: cap.id,
        dataUrl: cap.dataUrl,
        width: cap.width,
        height: cap.height,
        timestamp: cap.timestamp,
      });
      setSendStatus(
        sent ? 'Captured & sent to Receiver' : 'Captured — send failed, retry'
      );
    } else {
      setSendStatus('Captured locally — pair a Receiver to send');
    }
  }, []);

  // Receiver: reveal oldest locked screenshot in large floating popup on Fist -> Open Palm
  const handleRevealPending = useCallback(() => {
    const queue = pendingLockedRef.current;
    if (queue.length === 0) return;
    const [nextToReveal, ...rest] = queue;
    setPendingLocked(rest);
    setPopupScreenshot(nextToReveal);
    setRecentRevealed((prev) => [
      nextToReveal,
      ...prev.filter((i) => i.id !== nextToReveal.id).slice(0, 8),
    ]);
  }, []);

  const hands = useMediaPipeHands({
    role,
    active: screen === 'sender' || screen === 'receiver',
    onGrab: handleGrab,
    onRelease: handleRevealPending,
  });

  useEffect(() => {
    handsRef.current = {
      getCameraVideoElement: hands.getCameraVideoElement,
      isMirrored: hands.isMirrored,
    };
  }, [hands.getCameraVideoElement, hands.isMirrored]);

  const handleBackToHome = () => {
    hands.disableCamera();
    setScreen('home');
  };

  const openSettings = (from: 'home' | 'sender' | 'receiver') => {
    returnScreenRef.current = from;
    setScreen('settings');
  };

  if (screen === 'settings') {
    return (
      <PermissionsSettingsView
        cameraState={hands.permissionState}
        wakeLockActive={wakeLockActive}
        onEnableCamera={() => hands.enableCamera()}
        onToggleWakeLock={toggleWakeLock}
        onBack={() => setScreen(returnScreenRef.current)}
      />
    );
  }

  if (screen === 'sender') {
    return (
      <SenderView
        setVideoElement={hands.setVideoElement}
        canvasRef={hands.canvasRef}
        setDisplayPreviewElement={setDisplayPreviewElement}
        cameraState={hands.permissionState}
        modelLoading={hands.modelLoading}
        statusMessage={hands.statusMessage}
        backgroundNotice={hands.backgroundNotice}
        gestureHint={hands.gestureHint}
        facingMode={hands.facingMode}
        isMirrored={hands.isMirrored}
        screenActive={screenActive}
        screenMessage={screenMessage}
        peerState={peer.connectionState}
        roomCode={peer.roomCode}
        chargeProgress={hands.chargeProgress}
        lastSent={lastSent}
        sendStatus={sendStatus}
        onBack={handleBackToHome}
        onOpenSettings={() => openSettings('sender')}
        onEnableCamera={() => void hands.enableCamera()}
        onFlipCamera={() => void hands.flipCamera()}
        onStartScreenShare={() => void startScreenShare()}
        onStopScreenShare={() => stopScreenShare(false)}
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
        statusMessage={hands.statusMessage}
        backgroundNotice={hands.backgroundNotice}
        gestureHint={hands.gestureHint}
        facingMode={hands.facingMode}
        isMirrored={hands.isMirrored}
        peerState={peer.connectionState}
        roomCode={peer.roomCode}
        chargeProgress={hands.chargeProgress}
        pendingCount={pendingLocked.length}
        popupScreenshot={popupScreenshot}
        recentRevealed={recentRevealed}
        onBack={handleBackToHome}
        onOpenSettings={() => openSettings('receiver')}
        onEnableCamera={() => void hands.enableCamera()}
        onFlipCamera={() => void hands.flipCamera()}
        onRevealPending={handleRevealPending}
        onSelectPopup={(item) => setPopupScreenshot(item)}
        onClosePopup={() => setPopupScreenshot(null)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex items-center justify-center p-6">
      <div className="w-full max-w-sm flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setScreen('sender')}
            className="h-44 rounded-3xl border border-neutral-200 bg-white hover:bg-neutral-50 active:scale-[0.99] transition-all flex flex-col items-center justify-center gap-3 cursor-pointer"
          >
            <Hand className="w-8 h-8 text-neutral-900" />
            <span className="text-lg font-semibold text-neutral-950">
              Sender
            </span>
          </button>

          <button
            type="button"
            onClick={() => setScreen('receiver')}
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

        <button
          type="button"
          onClick={() => openSettings('home')}
          className="min-h-[44px] w-full rounded-2xl border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 flex items-center justify-center gap-2 cursor-pointer"
        >
          <Settings className="w-4 h-4" />
          <span>Permissions & Settings</span>
        </button>
      </div>
    </div>
  );
}
