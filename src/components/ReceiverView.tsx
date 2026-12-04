import { ArrowLeft, Camera, Check, Download, X } from 'lucide-react';
import type {
  CameraPermissionState,
  CapturedScreenshot,
  PeerConnectionState,
} from '../types/airgrab';

interface ReceiverViewProps {
  setVideoElement: (el: HTMLVideoElement | null) => void;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  cameraState: CameraPermissionState;
  modelLoading: boolean;
  cameraError: string | null;
  peerState: PeerConnectionState;
  roomCode: string;
  chargeProgress: number;
  hasIncomingOffer: boolean;
  transferring: boolean;
  received: CapturedScreenshot | null;
  onBack: () => void;
  onEnableCamera: () => void;
  onAllow: () => void;
  onDeny: () => void;
}

async function saveScreenshot(item: CapturedScreenshot): Promise<void> {
  const filename = `screenshot-${item.timestamp}.jpg`;
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const res = await fetch(item.dataUrl);
      const blob = await res.blob();
      const file = new File([blob], filename, { type: 'image/jpeg' });
      if (
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({ files: [file] });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }
  const link = document.createElement('a');
  link.href = item.dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function ReceiverView({
  setVideoElement,
  canvasRef,
  cameraState,
  modelLoading,
  cameraError,
  peerState,
  roomCode,
  chargeProgress,
  hasIncomingOffer,
  transferring,
  received,
  onBack,
  onEnableCamera,
  onAllow,
  onDeny,
}: ReceiverViewProps) {
  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <header className="border-b border-neutral-200 px-4 h-14 flex items-center justify-between max-w-xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] min-w-[44px] -ml-2 px-2 flex items-center gap-1.5 text-sm font-medium text-neutral-700 hover:text-neutral-950 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Receiver</span>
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
                : 'Palm Release'}
            </div>
          )}
        </div>

        {hasIncomingOffer && (
          <div className="rounded-2xl border border-neutral-300 bg-white p-4 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-neutral-900">
              Incoming
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAllow}
                disabled={transferring}
                className="min-h-[44px] px-4 rounded-xl bg-neutral-950 text-white text-sm font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{transferring ? '...' : 'Allow'}</span>
              </button>
              <button
                type="button"
                onClick={onDeny}
                disabled={transferring}
                className="min-h-[44px] px-4 rounded-xl border border-neutral-300 text-neutral-800 text-sm font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Deny</span>
              </button>
            </div>
          </div>
        )}

        {received && (
          <div className="rounded-2xl border border-neutral-200 p-3 flex flex-col gap-3">
            <img
              src={received.dataUrl}
              alt="Received screenshot"
              className="w-full max-h-[380px] object-contain rounded-xl border border-neutral-100 bg-neutral-50"
            />
            <button
              type="button"
              onClick={() => void saveScreenshot(received)}
              className="min-h-[48px] w-full rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Save</span>
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
