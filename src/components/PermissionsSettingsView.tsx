import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BatteryCharging,
  Bell,
  Camera,
  ExternalLink,
  HardDrive,
  Layers,
  Mic,
  Monitor,
  RefreshCw,
} from 'lucide-react';
import type { CameraPermissionState } from '../types/airgrab';
import {
  checkOverlaySupport,
  getBridges,
  hasNativeScreenCapture,
  isCapacitorNative,
  requestNativeOverlayPermission,
} from '../utils/nativeBridge';

type PermStatus =
  | 'granted'
  | 'denied'
  | 'blocked'
  | 'prompt'
  | 'unsupported'
  | 'active';

interface PermissionsSettingsViewProps {
  cameraState: CameraPermissionState;
  wakeLockActive: boolean;
  overlayEnabled: boolean;
  screenActive: boolean;
  screenMessage: string | null;
  onEnableCamera: () => Promise<void>;
  onToggleWakeLock: () => Promise<void>;
  onToggleOverlay: () => void;
  onStartScreenShare: () => Promise<void>;
  onStopScreenShare: () => void;
  onBack: () => void;
}

function statusBadgeClass(status: PermStatus): string {
  switch (status) {
    case 'granted':
    case 'active':
      return 'text-emerald-700 bg-emerald-50 border-emerald-200';
    case 'denied':
      return 'text-amber-700 bg-amber-50 border-amber-200';
    case 'blocked':
      return 'text-rose-700 bg-rose-50 border-rose-200';
    case 'unsupported':
      return 'text-neutral-500 bg-neutral-100 border-neutral-200';
    default:
      return 'text-neutral-700 bg-neutral-100 border-neutral-200';
  }
}

function statusText(status: PermStatus): string {
  switch (status) {
    case 'granted':
      return 'Allowed';
    case 'active':
      return 'Active';
    case 'denied':
      return 'Denied';
    case 'blocked':
      return 'Blocked';
    case 'unsupported':
      return 'System Only';
    default:
      return 'Pending';
  }
}

export function PermissionsSettingsView({
  cameraState,
  wakeLockActive,
  overlayEnabled,
  screenActive,
  screenMessage,
  onEnableCamera,
  onToggleWakeLock,
  onToggleOverlay,
  onStartScreenShare,
  onStopScreenShare,
  onBack,
}: PermissionsSettingsViewProps) {
  const [camStatus, setCamStatus] = useState<PermStatus>('prompt');
  const [micStatus, setMicStatus] = useState<PermStatus>('prompt');
  const [storageStatus, setStorageStatus] = useState<PermStatus>('prompt');
  const [notifStatus, setNotifStatus] = useState<PermStatus>('prompt');
  const [overlayStatus, setOverlayStatus] = useState<PermStatus>('prompt');
  const [screenCaptureStatus, setScreenCaptureStatus] =
    useState<PermStatus>('prompt');
  const [overlayModeLabel, setOverlayModeLabel] = useState<'native' | 'pip' | 'in-app'>('in-app');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const guideRef = useRef<HTMLElement | null>(null);
  const camDeniedOnceRef = useRef(false);
  const micDeniedOnceRef = useRef(false);
  const notifDismissedRef = useRef(false);
  const screenDeniedOnceRef = useRef(false);

  const refreshStatuses = useCallback(async () => {
    const { android, cap } = getBridges();
    const hasGetUserMedia =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function';

    // 1. Camera
    if (cameraState === 'granted') {
      setCamStatus('granted');
    } else if (cap?.Plugins?.Camera?.checkPermissions) {
      try {
        const res = await cap.Plugins.Camera.checkPermissions();
        const st = res.camera;
        setCamStatus(
          st === 'granted'
            ? 'granted'
            : st === 'denied'
              ? 'blocked'
              : camDeniedOnceRef.current
                ? 'denied'
                : 'prompt'
        );
      } catch {
        setCamStatus(cameraState === 'denied' ? 'blocked' : 'prompt');
      }
    } else if (navigator.permissions?.query) {
      try {
        const res = await navigator.permissions.query({
          name: 'camera' as PermissionName,
        });
        if (res.state === 'granted') {
          camDeniedOnceRef.current = false;
          setCamStatus('granted');
        } else if (res.state === 'denied') {
          setCamStatus('blocked');
        } else {
          setCamStatus(camDeniedOnceRef.current ? 'denied' : 'prompt');
        }
      } catch {
        setCamStatus(
          cameraState === 'denied'
            ? 'blocked'
            : hasGetUserMedia
              ? 'prompt'
              : 'unsupported'
        );
      }
    } else {
      setCamStatus(
        cameraState === 'denied'
          ? 'denied'
          : hasGetUserMedia
            ? 'prompt'
            : 'unsupported'
      );
    }

    // 2. Microphone / Audio
    if (navigator.permissions?.query) {
      try {
        const res = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (res.state === 'granted') {
          micDeniedOnceRef.current = false;
          setMicStatus('granted');
        } else if (res.state === 'denied') {
          setMicStatus('blocked');
        } else {
          setMicStatus(micDeniedOnceRef.current ? 'denied' : 'prompt');
        }
      } catch {
        setMicStatus(hasGetUserMedia ? 'prompt' : 'unsupported');
      }
    } else {
      setMicStatus(
        micDeniedOnceRef.current
          ? 'denied'
          : hasGetUserMedia
            ? 'prompt'
            : 'unsupported'
      );
    }

    // 3. Photos / Media / Storage
    if (android?.hasStoragePermission) {
      try {
        setStorageStatus(android.hasStoragePermission() ? 'granted' : 'prompt');
      } catch {
        setStorageStatus('prompt');
      }
    } else if (cap?.Plugins?.Filesystem?.checkPermissions) {
      try {
        const res = await cap.Plugins.Filesystem.checkPermissions();
        const st = res.publicStorage;
        setStorageStatus(
          st === 'granted' ? 'granted' : st === 'denied' ? 'blocked' : 'prompt'
        );
      } catch {
        setStorageStatus('prompt');
      }
    } else if (navigator.storage?.persisted) {
      try {
        const persisted = await navigator.storage.persisted();
        setStorageStatus(persisted ? 'granted' : 'prompt');
      } catch {
        setStorageStatus('granted');
      }
    } else {
      setStorageStatus('granted');
    }

    // 4. Notifications
    if (cap?.Plugins?.LocalNotifications?.checkPermissions) {
      try {
        const res = await cap.Plugins.LocalNotifications.checkPermissions();
        const st = res.display;
        setNotifStatus(
          st === 'granted'
            ? 'granted'
            : st === 'denied'
              ? 'blocked'
              : notifDismissedRef.current
                ? 'denied'
                : 'prompt'
        );
      } catch {
        setNotifStatus('prompt');
      }
    } else if (typeof window !== 'undefined' && 'Notification' in window) {
      const p = Notification.permission;
      setNotifStatus(
        p === 'granted'
          ? 'granted'
          : p === 'denied'
            ? 'blocked'
            : notifDismissedRef.current
              ? 'denied'
              : 'prompt'
      );
    } else {
      setNotifStatus('unsupported');
    }

    // 5. Display Over Other Apps / Overlay
    const overlaySupport = await checkOverlaySupport();
    setOverlayModeLabel(overlaySupport.mode);
    if (overlaySupport.status === 'granted') {
      setOverlayStatus('granted');
    } else if (overlaySupport.status === 'prompt') {
      setOverlayStatus('denied');
    } else {
      setOverlayStatus(overlayEnabled ? 'active' : 'unsupported');
    }

    // 6. Screen Capture / MediaProjection
    const supportsDisplayMedia =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function';
    const supportsNativeScreen = hasNativeScreenCapture() || isCapacitorNative();

    if (screenActive) {
      screenDeniedOnceRef.current = false;
      setScreenCaptureStatus('granted');
    } else if (supportsNativeScreen || supportsDisplayMedia) {
      setScreenCaptureStatus(screenDeniedOnceRef.current ? 'denied' : 'prompt');
    } else {
      setScreenCaptureStatus('unsupported');
    }
  }, [cameraState, overlayEnabled, screenActive]);

  // Real-time listeners: PermissionStatus.onchange + window focus + visibilitychange
  useEffect(() => {
    void refreshStatuses();

    const cleanups: Array<() => void> = [];

    if (navigator.permissions?.query) {
      (['camera', 'microphone', 'notifications'] as const).forEach((name) => {
        navigator.permissions
          .query({ name: name as PermissionName })
          .then((status) => {
            const onChange = () => void refreshStatuses();
            status.addEventListener('change', onChange);
            cleanups.push(() => status.removeEventListener('change', onChange));
          })
          .catch(() => {});
      });
    }

    const onResume = () => void refreshStatuses();
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);

    return () => {
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
      cleanups.forEach((fn) => fn());
    };
  }, [refreshStatuses]);

  const handleOpenAppSettings = useCallback(async () => {
    const { android, cap } = getBridges();
    if (typeof android?.openAppSettings === 'function') {
      android.openAppSettings();
      return;
    }
    if (typeof cap?.Plugins?.App?.openSettings === 'function') {
      await cap.Plugins.App.openSettings().catch(() => {});
      return;
    }
    guideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setFeedback(
      'Open your browser site settings (lock icon in address bar) or phone Settings → Apps → AeroSnap to unblock permanently denied permissions.'
    );
  }, []);

  const handleRequestCamera = async () => {
    setBusyKey('camera');
    setFeedback(null);
    const { cap } = getBridges();

    try {
      if (cap?.Plugins?.Camera?.requestPermissions) {
        await cap.Plugins.Camera.requestPermissions();
      }
      await onEnableCamera();
    } catch {
      camDeniedOnceRef.current = true;
    }

    // Re-evaluate exact state immediately after prompt resolves
    if (navigator.permissions?.query) {
      try {
        const res = await navigator.permissions.query({
          name: 'camera' as PermissionName,
        });
        if (res.state === 'granted') {
          camDeniedOnceRef.current = false;
          setCamStatus('granted');
          setFeedback('Camera permission allowed.');
        } else if (res.state === 'denied') {
          setFeedback(
            'Camera is permanently blocked. Tap Open App Settings or allow Camera in your browser site permissions.'
          );
        } else {
          camDeniedOnceRef.current = true;
          setFeedback(
            'Camera prompt was dismissed. Tap Allow to prompt again.'
          );
        }
      } catch {
        // ignore
      }
    }

    await refreshStatuses();
    setBusyKey(null);
  };

  const handleRequestMic = async () => {
    setBusyKey('mic');
    setFeedback(null);

    if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      setMicStatus('unsupported');
      setFeedback('Microphone API is unavailable in this browser.');
      setBusyKey(null);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      micDeniedOnceRef.current = false;
      setMicStatus('granted');
      setFeedback('Microphone permission allowed.');
    } catch {
      micDeniedOnceRef.current = true;
      let isPermanent = false;
      if (navigator.permissions?.query) {
        try {
          const res = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          isPermanent = res.state === 'denied';
        } catch {
          // ignore
        }
      }
      setMicStatus(isPermanent ? 'blocked' : 'denied');
      setFeedback(
        isPermanent
          ? 'Microphone is permanently blocked. Unblock it in system/site settings.'
          : 'Microphone prompt was denied. Tap Allow to request again.'
      );
    } finally {
      await refreshStatuses();
      setBusyKey(null);
    }
  };

  const handleRequestStorage = async () => {
    setBusyKey('storage');
    setFeedback(null);
    const { android, cap } = getBridges();

    try {
      if (android?.requestStoragePermission) {
        const granted = await Promise.resolve(android.requestStoragePermission());
        setStorageStatus(granted ? 'granted' : 'denied');
        setFeedback(
          granted
            ? 'Photos & Storage permission allowed.'
            : 'Photos & Storage permission denied.'
        );
      } else if (cap?.Plugins?.Filesystem?.requestPermissions) {
        const res = await cap.Plugins.Filesystem.requestPermissions();
        const st = res.publicStorage;
        setStorageStatus(
          st === 'granted' ? 'granted' : st === 'denied' ? 'blocked' : 'denied'
        );
      } else if (navigator.storage?.persist) {
        const ok = await navigator.storage.persist();
        setStorageStatus('granted');
        setFeedback(
          ok
            ? 'Persistent media storage allowed.'
            : 'Media Save / Share sheet is ready for saving screenshots.'
        );
      } else {
        setStorageStatus('granted');
      }
    } catch {
      setStorageStatus('denied');
      setFeedback('Could not request storage permission.');
    } finally {
      await refreshStatuses();
      setBusyKey(null);
    }
  };

  const handleRequestNotifications = async () => {
    setBusyKey('notifications');
    setFeedback(null);
    const { cap } = getBridges();

    try {
      if (cap?.Plugins?.LocalNotifications?.requestPermissions) {
        const res = await cap.Plugins.LocalNotifications.requestPermissions();
        setNotifStatus(res.display === 'granted' ? 'granted' : 'blocked');
      } else if (typeof window !== 'undefined' && 'Notification' in window) {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          notifDismissedRef.current = false;
          setNotifStatus('granted');
          setFeedback('Notifications allowed.');
        } else if (perm === 'denied') {
          setNotifStatus('blocked');
          setFeedback(
            'Notifications blocked. Enable them in browser site settings or Android App info.'
          );
        } else {
          notifDismissedRef.current = true;
          setNotifStatus('denied');
          setFeedback('Notification prompt was dismissed. Tap Allow to try again.');
        }
      } else {
        setNotifStatus('unsupported');
        setFeedback('Notifications are managed in Android App info on this device.');
      }
    } catch {
      setFeedback('Could not trigger notification prompt here.');
    } finally {
      await refreshStatuses();
      setBusyKey(null);
    }
  };

  const handleOverlayAction = async () => {
    setBusyKey('overlay');
    setFeedback(null);
    const support = await checkOverlaySupport();

    if (support.mode === 'native' && support.status !== 'granted') {
      const granted = await requestNativeOverlayPermission();
      await refreshStatuses();
      setFeedback(
        granted
          ? 'Display over other apps allowed. Floating recorder bubble ready.'
          : 'Enable "Display over other apps" for AeroSnap in the system screen that opened, then return here.'
      );
      setBusyKey(null);
      return;
    }

    onToggleOverlay();
    await refreshStatuses();
    setFeedback(
      !overlayEnabled
        ? support.mode === 'pip'
          ? 'Floating recorder bubble enabled (supports pop-out mini window).'
          : 'In-app floating recorder bubble enabled.'
        : 'Floating recorder bubble turned off.'
    );
    setBusyKey(null);
  };

  const handleScreenCaptureAction = async () => {
    setBusyKey('screen');
    setFeedback(null);
    if (screenActive) {
      onStopScreenShare();
      await refreshStatuses();
      setFeedback('Screen Capture stopped.');
      setBusyKey(null);
      return;
    }

    await onStartScreenShare();
    // Re-check whether screenActive updated via ref/next tick
    setTimeout(() => {
      void refreshStatuses();
    }, 60);
    setBusyKey(null);
  };

  const wakeSupported =
    typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <header className="border-b border-neutral-200 px-4 h-14 flex items-center justify-between max-w-xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] min-w-[44px] -ml-2 px-2 flex items-center gap-1.5 text-sm font-medium text-neutral-700 hover:text-neutral-950 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Permissions & Settings</span>
        </button>

        <button
          type="button"
          onClick={() => void refreshStatuses()}
          aria-label="Refresh permission status"
          className="min-h-[40px] px-3 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 py-6 flex flex-col gap-5">
        {(feedback || screenMessage) && (
          <div
            role="status"
            className="rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-xs text-neutral-700 leading-relaxed"
          >
            {feedback || screenMessage}
          </div>
        )}

        <div className="rounded-2xl border border-neutral-200 divide-y divide-neutral-200 bg-white">
          {/* Camera */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Camera className="w-4 h-4 text-neutral-700 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950">Camera</div>
                <div className="text-xs text-neutral-500">
                  {camStatus === 'blocked'
                    ? 'Permanently blocked — open Settings'
                    : 'Hand gesture tracking'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                  camStatus
                )}`}
              >
                {statusText(camStatus)}
              </span>
              {camStatus === 'blocked' ? (
                <button
                  type="button"
                  onClick={() => void handleOpenAppSettings()}
                  className="min-h-[38px] px-3 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-medium cursor-pointer"
                >
                  Settings
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey === 'camera'}
                  onClick={() => void handleRequestCamera()}
                  className="min-h-[38px] px-3 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {busyKey === 'camera'
                    ? '...'
                    : camStatus === 'granted'
                      ? 'Ready'
                      : 'Allow'}
                </button>
              )}
            </div>
          </div>

          {/* Microphone / Audio */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Mic className="w-4 h-4 text-neutral-700 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950">
                  Microphone / Audio
                </div>
                <div className="text-xs text-neutral-500">
                  {micStatus === 'blocked'
                    ? 'Permanently blocked — open Settings'
                    : 'Optional audio capture'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                  micStatus
                )}`}
              >
                {statusText(micStatus)}
              </span>
              {micStatus === 'blocked' ? (
                <button
                  type="button"
                  onClick={() => void handleOpenAppSettings()}
                  className="min-h-[38px] px-3 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-medium cursor-pointer"
                >
                  Settings
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey === 'mic'}
                  onClick={() => void handleRequestMic()}
                  className="min-h-[38px] px-3 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-medium text-neutral-900 cursor-pointer disabled:opacity-50"
                >
                  {busyKey === 'mic'
                    ? '...'
                    : micStatus === 'granted'
                      ? 'Ready'
                      : 'Allow'}
                </button>
              )}
            </div>
          </div>

          {/* Photos / Media / Storage */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <HardDrive className="w-4 h-4 text-neutral-700 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950">
                  Photos / Media / Storage
                </div>
                <div className="text-xs text-neutral-500">
                  Save caught screenshots
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                  storageStatus
                )}`}
              >
                {statusText(storageStatus)}
              </span>
              <button
                type="button"
                disabled={busyKey === 'storage'}
                onClick={() => void handleRequestStorage()}
                className="min-h-[38px] px-3 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-medium text-neutral-900 cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'storage'
                  ? '...'
                  : storageStatus === 'granted'
                    ? 'Ready'
                    : 'Allow'}
              </button>
            </div>
          </div>

          {/* Notifications */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Bell className="w-4 h-4 text-neutral-700 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950">
                  Notifications
                </div>
                <div className="text-xs text-neutral-500">
                  {notifStatus === 'blocked'
                    ? 'Permanently blocked — open Settings'
                    : 'Transfer & service alerts'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                  notifStatus
                )}`}
              >
                {statusText(notifStatus)}
              </span>
              {notifStatus === 'blocked' ? (
                <button
                  type="button"
                  onClick={() => void handleOpenAppSettings()}
                  className="min-h-[38px] px-3 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-medium cursor-pointer"
                >
                  Settings
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey === 'notifications'}
                  onClick={() => void handleRequestNotifications()}
                  className="min-h-[38px] px-3 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-medium text-neutral-900 cursor-pointer disabled:opacity-50"
                >
                  {busyKey === 'notifications'
                    ? '...'
                    : notifStatus === 'granted'
                      ? 'Ready'
                      : 'Allow'}
                </button>
              )}
            </div>
          </div>

          {/* Display over other apps / Overlay */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Layers className="w-4 h-4 text-neutral-700 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950">
                  Display Over Other Apps
                </div>
                <div className="text-xs text-neutral-500">
                  {overlayModeLabel === 'native'
                    ? 'Floating recorder bubble & system overlay'
                    : overlayModeLabel === 'pip'
                      ? 'Floating bubble & pop-out mini window'
                      : 'Floating recorder bubble in app'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                  overlayStatus
                )}`}
              >
                {overlayStatus === 'granted'
                  ? overlayEnabled
                    ? 'Allowed · On'
                    : 'Allowed'
                  : overlayStatus === 'active'
                    ? 'Bubble On'
                    : overlayStatus === 'denied'
                      ? 'Denied'
                      : 'In-App Only'}
              </span>
              <button
                type="button"
                disabled={busyKey === 'overlay'}
                onClick={() => void handleOverlayAction()}
                className="min-h-[38px] px-3 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-medium text-neutral-900 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {busyKey === 'overlay'
                  ? '...'
                  : overlayStatus === 'denied'
                    ? 'Allow'
                    : overlayEnabled
                      ? 'Hide Bubble'
                      : 'Show Bubble'}
              </button>
            </div>
          </div>

          {/* Screen Capture / MediaProjection */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Monitor className="w-4 h-4 text-neutral-700 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950">
                  Screen Capture
                </div>
                <div className="text-xs text-neutral-500">
                  Capture other apps via MediaProjection
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                  screenActive ? 'granted' : screenCaptureStatus
                )}`}
              >
                {screenActive
                  ? 'Allowed'
                  : statusText(screenCaptureStatus)}
              </span>
              <button
                type="button"
                disabled={busyKey === 'screen'}
                onClick={() => {
                  if (!screenActive) screenDeniedOnceRef.current = true;
                  void handleScreenCaptureAction();
                }}
                className="min-h-[38px] px-3 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-medium text-neutral-900 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {busyKey === 'screen'
                  ? '...'
                  : screenActive
                    ? 'Stop'
                    : 'Allow'}
              </button>
            </div>
          </div>

          {/* Wake / Background Status */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <BatteryCharging className="w-4 h-4 text-neutral-700 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950">
                  Wake & Background Status
                </div>
                <div className="text-xs text-neutral-500">
                  {wakeLockActive
                    ? 'Screen kept awake'
                    : wakeSupported
                      ? 'Auto-reconnect active'
                      : 'Background reconnect active'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                  wakeLockActive ? 'active' : 'granted'
                )}`}
              >
                {wakeLockActive ? 'Awake' : 'Ready'}
              </span>
              <button
                type="button"
                onClick={() => void onToggleWakeLock()}
                className="min-h-[38px] px-3 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-medium text-neutral-900 cursor-pointer"
              >
                {wakeLockActive ? 'Release' : 'Keep Awake'}
              </button>
            </div>
          </div>
        </div>

        {/* Open App Settings Action */}
        <button
          type="button"
          onClick={() => void handleOpenAppSettings()}
          className="min-h-[48px] w-full rounded-2xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <ExternalLink className="w-4 h-4" />
          <span>Open App Settings</span>
        </button>

        {/* Short Step-by-Step Guide */}
        <section
          ref={guideRef}
          aria-label="Step-by-step permission guide"
          className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 flex flex-col gap-2.5"
        >
          <h2 className="text-sm font-semibold text-neutral-950">
            How to Enable Overlay & Screen Capture
          </h2>
          <ol className="text-xs text-neutral-700 space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              <strong>Camera & Storage:</strong> Tap <strong>Allow</strong> above, or open{' '}
              <strong>Settings → Apps → AeroSnap → Permissions</strong> and allow{' '}
              <strong>Camera</strong> and <strong>Photos / Storage</strong>.
            </li>
            <li>
              <strong>Display over other apps:</strong> Tap <strong>Allow</strong> on{' '}
              <strong>Display Over Other Apps</strong> above (or open{' '}
              <strong>App info → Display over other apps</strong>) and switch it{' '}
              <strong>On</strong> so the floating bubble stays visible outside AeroSnap.
            </li>
            <li>
              <strong>Screen Capture:</strong> On Sender, tap <strong>Share Screen</strong>{' '}
              and tap <strong>Start now / Allow</strong> on the Android screen-capture prompt.
              Every <strong>Open Palm → Closed Fist</strong> gesture will then grab the active screen.
            </li>
            <li>
              <strong>Stay connected:</strong> Set <strong>Battery</strong> to{' '}
              <strong>Unrestricted</strong> if your phone pauses background pairing, then return
              to AeroSnap — all statuses update automatically.
            </li>
          </ol>
        </section>
      </main>
    </div>
  );
}
