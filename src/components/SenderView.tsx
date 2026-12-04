import { ArrowLeft, Camera, Hand, Monitor } from 'lucide-react';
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
  cameraError: string | null;
  screenActive: boolean;
  peerState: PeerConnectionState;
  roomCode: string;
  chargeProgress: number;
  lastSent: CapturedScreenshot | null;
  onBack: () => void;
  onEnableCamera: () => void;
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
  cameraError,
  screenActive,
  peerState,
  roomCode,
  chargeProgress,
  lastSent,
  onBack,
  onEnableCamera,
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

        <div className="text-xs font-mono text-neutral-500">
          {peerState === 'connected'
            ? `Connected · ${roomCode}`
            : roomCode
              ? `Code ${roomCode}`
              : 'Unpaired'}
        </div>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 py-6 flex flex-col gap-4">
        <div className="relative aspect-[4/3] w-full rounded-2xl border border-neutral-200 bg-neutral-50 overflow-hidden">
          <video
            ref={setVideoElement}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover scale-x-[-1] ${
              cameraState === 'granted' ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {cameraState !== 'granted' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 gap-3">
              <button
                type="button"
                onClick={onEnableCamera}
                disabled={modelLoading || cameraState === 'requesting'}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 text-white text-sm font-medium flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>
                  {modelLoading || cameraState === 'requesting'
                    ? 'Starting...'
                    : 'Allow Camera'}
                </span>
              </button>
              {cameraError && (
                <span className="text-xs text-rose-600">{cameraError}</span>
              )}
            </div>
          )}

          {cameraState === 'granted' && (
            <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-white/95 border border-neutral-200 text-xs font-medium text-neutral-800">
              {chargeProgress > 0
                ? `${Math.round(chargeProgress * 100)}%`
                : 'Palm Grab'}
            </div>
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
            <span>{screenActive ? 'Screen On' : 'Share Screen'}</span>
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

        {lastSent && (
          <div className="rounded-2xl border border-neutral-200 p-3 flex items-center gap-3">
            <img
              src={lastSent.dataUrl}
              alt="Captured screenshot"
              className="w-16 h-12 object-cover rounded-lg border border-neutral-200 shrink-0"
            />
            <div className="text-xs text-neutral-600 font-mono">
              {lastSent.width}×{lastSent.height}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
