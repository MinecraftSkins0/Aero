import { onNativeGrabTriggered } from "./utils/nativeBridge";
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bluetooth, Hand, Settings, Sparkles, X } from 'lucide-react';
import { FloatingBubbleOverlay } from './components/FloatingBubbleOverlay';
import { PermissionsSettingsView } from './components/PermissionsSettingsView';
import { ReceiverView } from './components/ReceiverView';
import { SenderView } from './components/SenderView';
import { useMediaPipeHands } from './hooks/useMediaPipeHands';
import { usePeerTransfer } from './hooks/usePeerTransfer';
import type {
  BubbleStatus,
  CapturedScreenshot,
  DeviceRole,
  PeerSignalMessage,
  ScreenCaptureSource,
} from './types/airgrab';
import {
  captureNativeScreenFrame,
  checkOverlaySupport,
  hasNativeScreenCapture,
  isCapacitorNative,
  registerAeroNativeBridge,
  requestNativeOverlayPermission,
  startNativeScreenCapture,
  stopNativeScreenCapture,
  syncNativeOverlay,
  type OverlayPermissionState,
} from './utils/nativeBridge';
import {
  captureDashboardInterface,
  captureFromDisplayVideo,
  normalizeCapturedDataUrl,
} from './utils/screenCapture';

type ActiveScreen = 'home' | 'sender' | 'receiver' | 'settings';

const SCREEN_STORAGE_KEY = 'aerosnap_active_screen';
const OVERLAY_STORAGE_KEY = 'aerosnap_overlay_enabled';
const PENDING_LOCKED_STORAGE_KEY = 'aerosnap_pending_locked';
const OUTGOING_QUEUE_STORAGE_KEY = 'aerosnap_outgoing_queue';

function loadStoredOverlay(): boolean {
  try {
    const val = sessionStorage.getItem(OVERLAY_STORAGE_KEY);
    if (val === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

function loadStoredScreen(): ActiveScreen {
  try {
    const val = sessionStorage.getItem(SCREEN_STORAGE_KEY);
    if (val === 'sender' || val === 'receiver' || val === 'home') {
      return val;
    }
  } catch {
    // ignore
  }
  return 'home';
}

function loadStoredScreenshots(key: string): CapturedScreenshot[] {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is CapturedScreenshot =>
          Boolean(item && typeof item.id === 'string' && typeof item.dataUrl === 'string')
      );
    }
  } catch {
    // ignore
  }
  return [];
}

function saveStoredScreenshots(key: string, items: CapturedScreenshot[]): void {
  try {
    if (items.length === 0) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, JSON.stringify(items.slice(-6)));
    }
  } catch {
    // ignore quota errors
  }
}


// AEROSNAP_ROOT_BUBBLE_WIRED
function AeroSnapGlobalBubbleMount({ onCapture }: { onCapture: () => void | Promise<void> }) {
  return (
    <FloatingBubbleOverlay
      visible={true}
      statusText="Palm Ready"
      gestureActive={true}
      onCaptureAndSend={onCapture}
      onOpenApp={() => {
        try {
          window.focus?.();
        } catch {}
      }}
    />
  );
}

export default function App() {
  React.useEffect(() => {
    const unsub = onNativeGrabTriggered(() => {
      window.dispatchEvent(new CustomEvent("aerosnap:trigger-capture"));
    });
    return unsub;
  }, []);

  const [screen, setScreen] = useState<ActiveScreen>(loadStoredScreen);
  const returnScreenRef = useRef<'home' | 'sender' | 'receiver'>(
    screen === 'sender' || screen === 'receiver' ? screen : 'home'
  );
  const [codeInput, setCodeInput] = useState('');

  const role: DeviceRole =
    screen === 'receiver' ||
    (screen === 'settings' && returnScreenRef.current === 'receiver')
      ? 'receiver'
      : 'sender';

  // Screen share, Wake Lock & Global Floating Overlay state
  const [screenActive, setScreenActive] = useState(false);
  const [screenSource, setScreenSource] = useState<ScreenCaptureSource>('none');
  const [screenMessage, setScreenMessage] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [captureArmed, setCaptureArmed] = useState(true);
  const [overlayEnabled, setOverlayEnabled] = useState(loadStoredOverlay);
  const [overlayPermissionStatus, setOverlayPermissionStatus] =
    useState<OverlayPermissionState>('unsupported');
  const [isCapturing, setIsCapturing] = useState(false);
  const [sentFlash, setSentFlash] = useState(false);
  const [nativeStatusOverride, setNativeStatusOverride] =
    useState<BubbleStatus | null>(null);

  const displayStreamRef = useRef<MediaStream | null>(null);
  const internalDisplayVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewDisplayVideoRef = useRef<HTMLVideoElement | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const screenSourceRef = useRef<ScreenCaptureSource>('none');
  const sentFlashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    screenSourceRef.current = screenSource;
  }, [screenSource]);

  useEffect(() => {
    if (screen === 'home' || screen === 'sender' || screen === 'receiver') {
      try {
        sessionStorage.setItem(SCREEN_STORAGE_KEY, screen);
      } catch {
        // ignore
      }
    }
  }, [screen]);

  useEffect(() => {
    try {
      sessionStorage.setItem(OVERLAY_STORAGE_KEY, String(overlayEnabled));
    } catch {
      // ignore
    }
  }, [overlayEnabled]);

  // Sender state & outgoing transfer queue (survives brief app switches)
  const [lastSent, setLastSent] = useState<CapturedScreenshot | null>(null);
  const [sendStatus, setSendStatus] = useState<string | null>(null);
  const [outgoingQueue, setOutgoingQueue] = useState<CapturedScreenshot[]>(() =>
    loadStoredScreenshots(OUTGOING_QUEUE_STORAGE_KEY)
  );
  const outgoingQueueRef = useRef<CapturedScreenshot[]>(outgoingQueue);

  useEffect(() => {
    outgoingQueueRef.current = outgoingQueue;
    saveStoredScreenshots(OUTGOING_QUEUE_STORAGE_KEY, outgoingQueue);
  }, [outgoingQueue]);

  // Receiver locked queue + large floating popup + revealed history
  const [pendingLocked, setPendingLocked] = useState<CapturedScreenshot[]>(() =>
    loadStoredScreenshots(PENDING_LOCKED_STORAGE_KEY)
  );
  const pendingLockedRef = useRef<CapturedScreenshot[]>(pendingLocked);
  const [popupScreenshot, setPopupScreenshot] =
    useState<CapturedScreenshot | null>(null);
  const [recentRevealed, setRecentRevealed] = useState<CapturedScreenshot[]>([]);

  useEffect(() => {
    pendingLockedRef.current = pendingLocked;
    saveStoredScreenshots(PENDING_LOCKED_STORAGE_KEY, pendingLocked);
  }, [pendingLocked]);

  const sendSignalRef = useRef<(msg: PeerSignalMessage) => boolean>(() => false);
  const peerStateRef = useRef<string>('disconnected');
  const roomCodeRef = useRef<string>('');
  const screenActiveRef = useRef<boolean>(false);

  useEffect(() => {
    screenActiveRef.current = screenActive;
  }, [screenActive]);

  const triggerSentFlash = useCallback(() => {
    setSentFlash(true);
    setNativeStatusOverride(null);
    if (sentFlashTimerRef.current !== null) {
      window.clearTimeout(sentFlashTimerRef.current);
    }
    sentFlashTimerRef.current = window.setTimeout(() => {
      setSentFlash(false);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (sentFlashTimerRef.current !== null) {
        window.clearTimeout(sentFlashTimerRef.current);
      }
    };
  }, []);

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
      setPendingLocked((prev) => {
        if (prev.some((item) => item.id === incoming.id)) return prev;
        return [...prev, incoming];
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
    roomCodeRef.current = peer.roomCode;
  }, [peer.sendSignal, peer.connectionState, peer.roomCode]);

  // Flush any queued outgoing captures automatically once paired connection recovers
  useEffect(() => {
    if (peer.connectionState !== 'connected') return;
    const queued = outgoingQueueRef.current;
    if (queued.length === 0) return;

    const unsent: CapturedScreenshot[] = [];
    let sentCount = 0;

    for (const item of queued) {
      const ok = peer.sendSignal({
        type: 'SCREENSHOT_DATA',
        id: item.id,
        dataUrl: item.dataUrl,
        width: item.width,
        height: item.height,
        timestamp: item.timestamp,
      });
      if (ok) {
        sentCount += 1;
        setLastSent(item);
      } else {
        unsent.push(item);
      }
    }

    if (sentCount > 0) {
      setOutgoingQueue(unsent);
      setSendStatus(
        sentCount > 1
          ? `Sent ${sentCount} queued screenshots to Receiver`
          : 'Captured & sent to Receiver'
      );
      triggerSentFlash();
    }
  }, [peer.connectionState, peer.sendSignal, triggerSentFlash]);

  const refreshOverlayPermission = useCallback(async () => {
    const support = await checkOverlaySupport();
    setOverlayPermissionStatus(support.status);
  }, []);

  useEffect(() => {
    void refreshOverlayPermission();
    const onResume = () => void refreshOverlayPermission();
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [refreshOverlayPermission]);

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
      if (screenSourceRef.current === 'native-bridge') {
        void stopNativeScreenCapture();
      }
      void releaseWakeLock();
      setScreenActive(false);
      setScreenSource('none');
      if (!silent) {
        setScreenMessage('Screen sharing stopped.');
      }
    },
    [releaseWakeLock]
  );

  // Must be called directly inside the Share Screen button click handler
  const startScreenShare = useCallback(async () => {
    if (displayStreamRef.current || screenActiveRef.current) {
      stopScreenShare(false);
      return;
    }

    const inCapacitor = isCapacitorNative();

    // 1. Call Capacitor / Native Android MediaProjection bridge when available or inside Capacitor
    if (hasNativeScreenCapture() || inCapacitor) {
      const nativeRes = await startNativeScreenCapture();
      if (nativeRes.supported) {
        if (nativeRes.granted) {
          await acquireWakeLock();
          setScreenActive(true);
          setScreenSource('native-bridge');
          setCaptureArmed(true);
          setOverlayEnabled(true);
          setScreenMessage(
            'System screen capture active — Open Palm → Fist grabs any screen.'
          );
          return;
        }
        setScreenActive(false);
        setScreenSource('none');
        setScreenMessage(
          'Screen capture permission was canceled or waiting for native MediaProjection. Tap Share Screen to retry, or use Open Palm → Fist to capture the view.'
        );
        return;
      }
    }

    // 2. Standard Web getDisplayMedia flow
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      setScreenActive(false);
      setScreenSource('none');
      setScreenMessage(
        'Browser screen sharing is unavailable here. Open Palm → Fist or Grab will capture the live dashboard interface instead.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30 } },
          audio: false,
        });
      } catch (constraintErr) {
        const cname =
          constraintErr instanceof DOMException ? constraintErr.name : '';
        if (cname === 'OverconstrainedError' || cname === 'TypeError') {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: false,
          });
        } else {
          throw constraintErr;
        }
      }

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
      setScreenSource('display-media');
      setCaptureArmed(true);
      setOverlayEnabled(true);
      setScreenMessage(
        'Screen capture active — show Open Palm → Fist to grab a full screen frame.'
      );
    } catch (err) {
      setScreenActive(false);
      setScreenSource('none');
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotSupportedError' || err instanceof TypeError) {
        setScreenMessage(
          'Screen sharing is not supported in this browser. Open Palm → Fist or Grab will capture the live dashboard interface instead.'
        );
      } else if (name === 'NotAllowedError' || name === 'AbortError') {
        setScreenMessage(
          'Screen share prompt was canceled or blocked. Tap Share Screen to retry, or use Grab to capture the dashboard view.'
        );
      } else {
        setScreenMessage(
          'Unable to start screen share here. Open Palm → Fist or Grab will capture the live dashboard interface instead.'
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

  // Shared Sender transfer queue enqueue/send helper (used by gestures, Grab button, and window.AeroNative.receiveScreenFrame)
  const enqueueAndSendCapture = useCallback(
    (cap: CapturedScreenshot) => {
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
        if (sent) {
          setSendStatus('Sent to Receiver');
          triggerSentFlash();
          return;
        }
      }

      if (roomCodeRef.current) {
        // Pairing exists (reconnecting after app switch) — queue for immediate delivery on reconnect
        setOutgoingQueue((prev) => [...prev.slice(-5), cap]);
        setSendStatus('Queued — sending to Receiver once reconnected');
      } else {
        setSendStatus('Captured locally — pair a Receiver to send');
      }
    },
    [triggerSentFlash]
  );

  // Sender: capture active screen share (native MediaProjection or Web getDisplayMedia) OR live dashboard view
  const performGrab = useCallback(async () => {
    setIsCapturing(true);
    try {
      let cap: CapturedScreenshot | null = null;

      if (screenSourceRef.current === 'native-bridge' || isCapacitorNative()) {
        const nativeFrame = await captureNativeScreenFrame();
        if (nativeFrame?.dataUrl) {
          cap = await normalizeCapturedDataUrl(
            nativeFrame.dataUrl,
            nativeFrame.width,
            nativeFrame.height
          );
        }
      }

      if (!cap && displayStreamRef.current && internalDisplayVideoRef.current) {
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

      enqueueAndSendCapture(cap);
    } finally {
      setIsCapturing(false);
    }
  }, [enqueueAndSendCapture]);

  const handleGrab = useCallback(() => {
    void performGrab();
  }, [performGrab]);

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

  const keepCameraAliveInSettings =
    screen === 'settings' &&
    (returnScreenRef.current === 'sender' || returnScreenRef.current === 'receiver');

  const hands = useMediaPipeHands({
    role,
    active:
      screen === 'sender' ||
      screen === 'receiver' ||
      keepCameraAliveInSettings,
    paused: role === 'sender' ? !captureArmed : false,
    onGrab: handleGrab,
    onRelease: handleRevealPending,
  });

  useEffect(() => {
    handsRef.current = {
      getCameraVideoElement: hands.getCameraVideoElement,
      isMirrored: hands.isMirrored,
    };
  }, [hands.getCameraVideoElement, hands.isMirrored]);

  const handleToggleArmed = useCallback(() => {
    setNativeStatusOverride(null);
    setCaptureArmed((prev) => !prev);
  }, []);

  const handleToggleOverlay = useCallback(() => {
    setOverlayEnabled((prev) => !prev);
  }, []);

  const handleRequestOverlayPermission = useCallback(async () => {
    await requestNativeOverlayPermission();
    await refreshOverlayPermission();
  }, [refreshOverlayPermission]);

  const effectiveBubbleStatus: BubbleStatus = nativeStatusOverride
    ? nativeStatusOverride
    : isCapturing
      ? 'Capturing'
      : sentFlash
        ? 'Sent'
        : !captureArmed
          ? 'Paused'
          : screenActive || hands.isGestureArmed
            ? 'Active'
            : 'Ready';

  // Keep native floating overlay bridge synced globally across all screens
  useEffect(() => {
    syncNativeOverlay({
      active: overlayEnabled,
      armed: captureArmed,
      screenActive,
      peerConnected: peer.connectionState === 'connected',
      bubbleStatus: effectiveBubbleStatus,
      currentScreen: screen,
      statusText:
        sendStatus ||
        (captureArmed ? hands.gestureHint : 'Paused'),
    });
  }, [
    captureArmed,
    effectiveBubbleStatus,
    hands.gestureHint,
    overlayEnabled,
    peer.connectionState,
    screen,
    screenActive,
    sendStatus,
  ]);

  // Register clean window.AeroNative callbacks for Android overlay & MediaProjection
  useEffect(() => {
    const unregister = registerAeroNativeBridge({
      triggerCapture: () => {
        handleGrab();
      },
      receiveScreenFrame: (dataUrlOrBase64, width, height) => {
        setIsCapturing(true);
        void normalizeCapturedDataUrl(dataUrlOrBase64, width, height)
          .then((cap) => {
            enqueueAndSendCapture(cap);
          })
          .finally(() => {
            setIsCapturing(false);
          });
      },
      setPaused: (paused) => {
        setNativeStatusOverride(null);
        setCaptureArmed(!paused);
      },
      togglePause: () => {
        setNativeStatusOverride(null);
        setCaptureArmed((prev) => !prev);
      },
      startScreenShare: () => {
        if (!screenActiveRef.current) {
          void startScreenShare();
        }
      },
      stopScreenShare: () => {
        stopScreenShare(false);
      },
      openSender: () => {
        setScreen('sender');
      },
      openApp: () => {
        setScreen((prev) => (prev === 'receiver' ? 'receiver' : 'sender'));
      },
      closeOverlay: () => {
        setOverlayEnabled(false);
      },
      setBubbleStatus: (status, detail) => {
        setNativeStatusOverride(status);
        if (status === 'Paused') {
          setCaptureArmed(false);
        } else if (status === 'Active' || status === 'Ready') {
          setCaptureArmed(true);
        } else if (status === 'Sent') {
          triggerSentFlash();
        }
        if (detail) {
          setSendStatus(detail);
        }
      },
      getStatus: () => ({
        active: overlayEnabled,
        armed: captureArmed,
        screenActive: screenActiveRef.current,
        peerConnected: peerStateRef.current === 'connected',
        bubbleStatus: effectiveBubbleStatus,
        currentScreen: screen,
        statusText: sendStatus || hands.gestureHint,
      }),
    });

    return unregister;
  }, [
    captureArmed,
    effectiveBubbleStatus,
    enqueueAndSendCapture,
    handleGrab,
    hands.gestureHint,
    overlayEnabled,
    screen,
    sendStatus,
    startScreenShare,
    stopScreenShare,
    triggerSentFlash,
  ]);

  // Listen for legacy overlay custom actions
  useEffect(() => {
    const handleNativeAction = (action: string) => {
      if (action === 'grab') {
        handleGrab();
      } else if (action === 'togglePause') {
        setNativeStatusOverride(null);
        setCaptureArmed((prev) => !prev);
      } else if (action === 'toggleScreenShare') {
        void startScreenShare();
      } else if (action === 'openApp') {
        setScreen('sender');
      } else if (action === 'closeOverlay') {
        setOverlayEnabled(false);
      }
    };

    const onCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string }>).detail;
      if (detail?.action) handleNativeAction(detail.action);
    };

    window.addEventListener('aerosnap:overlay-action', onCustomEvent);
    return () => {
      window.removeEventListener('aerosnap:overlay-action', onCustomEvent);
    };
  }, [handleGrab, startScreenShare]);

  const handleBackToHome = () => {
    hands.disableCamera();
    setScreen('home');
  };

  const openSettings = (from: 'home' | 'sender' | 'receiver') => {
    returnScreenRef.current = from;
    setScreen('settings');
  };

  return (
    <>
      {screen === 'settings' && (
        <PermissionsSettingsView
          cameraState={hands.permissionState}
          wakeLockActive={wakeLockActive}
          overlayEnabled={overlayEnabled}
          screenActive={screenActive}
          screenMessage={screenMessage}
          onEnableCamera={() => hands.enableCamera()}
          onToggleWakeLock={toggleWakeLock}
          onToggleOverlay={handleToggleOverlay}
          onStartScreenShare={startScreenShare}
          onStopScreenShare={() => stopScreenShare(false)}
          onBack={() => setScreen(returnScreenRef.current)}
        />
      )}

      {screen === 'sender' && (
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
          screenSource={screenSource}
          screenMessage={screenMessage}
          peerState={peer.connectionState}
          roomCode={peer.roomCode}
          chargeProgress={hands.chargeProgress}
          captureArmed={captureArmed}
          overlayEnabled={overlayEnabled}
          overlayPermissionStatus={overlayPermissionStatus}
          lastSent={lastSent}
          sendStatus={sendStatus}
          onBack={handleBackToHome}
          onOpenSettings={() => openSettings('sender')}
          onEnableCamera={() => void hands.enableCamera()}
          onFlipCamera={() => void hands.flipCamera()}
          onStartScreenShare={() => void startScreenShare()}
          onStopScreenShare={() => stopScreenShare(false)}
          onGrab={handleGrab}
          onToggleArmed={handleToggleArmed}
          onToggleOverlay={handleToggleOverlay}
          onRequestOverlayPermission={() => void handleRequestOverlayPermission()}
        />
      )}

      {screen === 'receiver' && (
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
      )}

      {screen === 'home' && (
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

            {!overlayEnabled && (
              <button
                type="button"
                onClick={() => setOverlayEnabled(true)}
                className="min-h-[40px] w-full rounded-2xl border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-xs font-medium text-neutral-800 flex items-center justify-center cursor-pointer"
              >
                Show Floating Bubble
              </button>
            )}
          </div>
        </div>
      )}

      <FloatingBubbleOverlay
        visible={overlayEnabled}
        onSenderScreen={screen === 'sender'}
        captureArmed={captureArmed}
        bubbleStatus={effectiveBubbleStatus}
        cameraState={hands.permissionState}
        screenActive={screenActive}
        peerState={peer.connectionState}
        roomCode={peer.roomCode}
        gestureHint={hands.gestureHint}
        chargeProgress={hands.chargeProgress}
        sendStatus={sendStatus}
        overlayPermissionStatus={overlayPermissionStatus}
        onToggleArmed={handleToggleArmed}
        onGrab={handleGrab}
        onToggleScreenShare={() => void startScreenShare()}
        onOpenSender={() => setScreen('sender')}
        onRequestOverlayPermission={() => void handleRequestOverlayPermission()}
        onCloseOverlay={() => setOverlayEnabled(false)}
      />
          <AeroSnapGlobalBubbleMount
        onCapture={() => {
          window.dispatchEvent(new CustomEvent("aerosnap:trigger-capture"));
        }}
      />
</>
  );
}
