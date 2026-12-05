import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Hand,
  Layers,
  Monitor,
  Pause,
  Play,
  Settings,
  SwitchCamera,
} from 'lucide-react';
import type { CameraFacingMode } from '../hooks/useMediaPipeHands';
import type {
  CameraPermissionState,
  CapturedScreenshot,
  PeerConnectionState,
  ScreenCaptureSource,
} from '../types/airgrab';

interface SenderViewProps {
  setVideoElement: (el: HTMLVideoElement | null) => void;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  setDisplayPreviewElement: (el: HTMLVideoElement | null) => void;
  cameraState: CameraPermissionState;
  modelLoading: boolean;
  statusMessage: string | null;
  backgroundNotice: string | null;
  gestureHint: string;
  facingMode: CameraFacingMode;
  isMirrored: boolean;
  screenActive: boolean;
  screenSource: ScreenCaptureSource;
  screenMessage: string | null;
  peerState: PeerConnectionState;
  roomCode: string;
  chargeProgress: number;
  captureArmed: boolean;
  overlayEnabled: boolean;
  overlayPermissionStatus: 'granted' | 'prompt' | 'unsupported';
  lastSent: CapturedScreenshot | null;
  sendStatus: string | null;
  onBack: () => void;
  onOpenSettings: () => void;
  onEnableCamera: () => void;
  onFlipCamera: () => void;
  onStartScreenShare: () => void;
  onStopScreenShare: () => void;
  onGrab: () => void;
  onToggleArmed: () => void;
  onToggleOverlay: () => void;
  onRequestOverlayPermission: () => void;
}

export function SenderView({
  setVideoElement,
  canvasRef,
  setDisplayPreviewElement,
  cameraState,
  modelLoading,
  statusMessage,
  backgroundNotice,
  gestureHint,
  facingMode,
  isMirrored,
  screenActive,
  screenSource,
  screenMessage,
  peerState,
  roomCode,
  chargeProgress,
  captureArmed,
  overlayEnabled,
  overlayPermissionStatus,
  lastSent,
  sendStatus,
  onBack,
  onOpenSettings,
  onEnableCamera,
  onFlipCamera,
  onStartScreenShare,
  onStopScreenShare,
  onGrab,
  onToggleArmed,
  onToggleOverlay,
  onRequestOverlayPermission,
}: SenderViewProps) {
  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <header className="border-b border-neutral-200 px-4 h-14 flex items-center justify-between max-w-2xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] min-w-[44px] -ml-2 px-2 flex items-center gap-1.5 text-sm font-medium text-neutral-700 hover:text-neutral-950 cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Sender</span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-mono text-neutral-500 whitespace-nowrap">
            {peerState === 'connected'
              ? `Connected · ${roomCode}`
              : roomCode
                ? `Code ${roomCode}`
                : 'Unpaired'}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Permissions and Settings"
            className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-neutral-100 flex items-center justify-center text-neutral-700 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-6 flex flex-col gap-4">
        {backgroundNotice && (
          <div
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            {backgroundNotice}
          </div>
        )}

        <div className="relative aspect-[4/3] w-full rounded-2xl border border-neutral-200 bg-neutral-50 overflow-hidden">
          <video
            ref={setVideoElement}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover ${isMirrored ? 'scale-x-[-1]' : ''} ${
              cameraState === 'granted' ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {cameraState !== 'granted' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center gap-3">
              <button
                type="button"
                onClick={onEnableCamera}
                disabled={cameraState === 'requesting'}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-medium flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                <span>
                  {cameraState === 'requesting'
                    ? 'Requesting...'
                    : 'Allow Camera'}
                </span>
              </button>
              {statusMessage && (
                <p
                  role="status"
                  className={`text-xs max-w-xs leading-relaxed ${
                    cameraState === 'denied' || cameraState === 'error'
                      ? 'text-rose-600'
                      : 'text-neutral-600'
                  }`}
                >
                  {statusMessage}
                </p>
              )}
            </div>
          )}

          {cameraState === 'granted' && (
            <>
              <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-white/95 border border-neutral-200 text-xs font-medium text-neutral-800">
                {modelLoading
                  ? 'Loading AI...'
                  : !captureArmed
                    ? 'Paused · Tap Resume to arm'
                    : chargeProgress > 0
                      ? `${gestureHint} · ${Math.round(chargeProgress * 100)}%`
                      : statusMessage || gestureHint}
              </div>

              <button
                type="button"
                onClick={onFlipCamera}
                aria-label={
                  facingMode === 'user'
                    ? 'Switch to rear camera'
                    : 'Switch to front camera'
                }
                title={facingMode === 'user' ? 'Front camera' : 'Rear camera'}
                className="absolute top-3 right-3 min-h-[40px] px-2.5 rounded-xl bg-white/95 hover:bg-white border border-neutral-200 text-xs font-medium text-neutral-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <SwitchCamera className="w-4 h-4" />
                <span>{facingMode === 'user' ? 'Front' : 'Rear'}</span>
              </button>
            </>
          )}
        </div>

        {screenActive && screenSource === 'display-media' && (
          <video
            ref={setDisplayPreviewElement}
            autoPlay
            playsInline
            muted
            className="w-full h-24 object-contain rounded-xl border border-neutral-200 bg-neutral-50"
          />
        )}

        {screenActive && screenSource === 'native-bridge' && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2">
            <span>System screen capture active — Open Palm → Fist grabs any app</span>
            <button
              type="button"
              onClick={onStopScreenShare}
              className="text-xs font-semibold underline underline-offset-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              Stop
            </button>
          </div>
        )}

        {/* Primary Capture & Screen Share Controls */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={screenActive ? onStopScreenShare : onStartScreenShare}
            className={`min-h-[52px] px-4 rounded-2xl border text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              screenActive
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white border-neutral-300 text-neutral-900 hover:bg-neutral-50'
            }`}
          >
            <Monitor className="w-4 h-4" />
            <span>{screenActive ? 'Stop Share' : 'Share Screen'}</span>
          </button>

          <button
            type="button"
            onClick={onGrab}
            className="min-h-[52px] px-4 rounded-2xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            <Hand className="w-4 h-4" />
            <span>Grab</span>
          </button>
        </div>

        {/* Screen-Recorder Style Overlay & Gesture Arm Controls */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onToggleArmed}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              captureArmed
                ? 'bg-neutral-50 border-neutral-300 text-neutral-900 hover:bg-neutral-100'
                : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
            }`}
          >
            {captureArmed ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Gesture Armed</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Resume Gesture</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleOverlay}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              overlayEnabled
                ? 'bg-neutral-950 border-neutral-950 text-white hover:bg-neutral-800'
                : 'bg-white border-neutral-200 text-neutral-800 hover:bg-neutral-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{overlayEnabled ? 'Overlay Active' : 'Floating Bubble'}</span>
          </button>
        </div>

        {overlayEnabled && overlayPermissionStatus === 'prompt' && (
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <span className="text-xs text-neutral-700 leading-relaxed">
              Allow Display over other apps to keep the floating bubble above other apps.
            </span>
            <button
              type="button"
              onClick={onRequestOverlayPermission}
              className="min-h-[36px] px-3 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Allow
            </button>
          </div>
        )}

        {screenMessage && (
          <p role="status" className="text-xs text-neutral-600 px-1 leading-relaxed">
            {screenMessage}
          </p>
        )}

        {(lastSent || sendStatus) && (
          <div className="rounded-2xl border border-neutral-200 p-3 flex items-center gap-3">
            {lastSent && (
              <img
                src={lastSent.dataUrl}
                alt="Captured screenshot"
                className="w-16 h-12 object-cover rounded-lg border border-neutral-200 shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              {sendStatus && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-900">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{sendStatus}</span>
                </div>
              )}
              {lastSent && (
                <div className="text-xs text-neutral-500 font-mono mt-0.5">
                  {lastSent.width}×{lastSent.height}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
