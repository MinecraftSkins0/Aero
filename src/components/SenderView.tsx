import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Hand,
  Monitor,
  Settings,
  SwitchCamera,
} from 'lucide-react';
import type { CameraFacingMode } from '../hooks/useMediaPipeHands';
import type {
  CameraPermissionState,
  CapturedScreenshot,
  PeerConnectionState,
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
  screenMessage: string | null;
  peerState: PeerConnectionState;
  roomCode: string;
  chargeProgress: number;
  lastSent: CapturedScreenshot | null;
  sendStatus: string | null;
  onBack: () => void;
  onOpenSettings: () => void;
  onEnableCamera: () => void;
  onFlipCamera: () => void;
  onStartScreenShare: () => void;
  onStopScreenShare: () => void;
  onGrab: () => void;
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
  screenMessage,
  peerState,
  roomCode,
  chargeProgress,
  lastSent,
  sendStatus,
  onBack,
  onOpenSettings,
  onEnableCamera,
  onFlipCamera,
  onStartScreenShare,
  onStopScreenShare,
  onGrab,
}: SenderViewProps) {
  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <header className="border-b border-neutral-200 px-4 h-14 flex items-center justify-between max-w-xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] min-w-[44px] -ml-2 px-2 flex items-center gap-1.5 text-sm font-medium text-neutral-700 hover:text-neutral-950 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Sender</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-neutral-500">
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

      <main className="flex-1 max-w-xl w-full mx-auto px-4 py-6 flex flex-col gap-4">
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
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-medium flex items-center gap-2 cursor-pointer disabled:opacity-50"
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
                className="absolute top-3 right-3 min-h-[40px] px-2.5 rounded-xl bg-white/95 hover:bg-white border border-neutral-200 text-xs font-medium text-neutral-800 flex items-center gap-1.5 cursor-pointer"
              >
                <SwitchCamera className="w-4 h-4" />
                <span>{facingMode === 'user' ? 'Front' : 'Rear'}</span>
              </button>
            </>
          )}
        </div>

        {screenActive && (
          <video
            ref={setDisplayPreviewElement}
            autoPlay
            playsInline
            muted
            className="w-full h-24 object-contain rounded-xl border border-neutral-200 bg-neutral-50"
          />
        )}

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={screenActive ? onStopScreenShare : onStartScreenShare}
            className={`min-h-[52px] px-4 rounded-2xl border text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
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
            className="min-h-[52px] px-4 rounded-2xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Hand className="w-4 h-4" />
            <span>Grab</span>
          </button>
        </div>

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
