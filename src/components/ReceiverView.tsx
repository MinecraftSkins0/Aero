import { useEffect } from 'react';
import {
  ArrowLeft,
  Camera,
  ChevronRight,
  Download,
  Eye,
  Lock,
  Settings,
  SwitchCamera,
  X,
} from 'lucide-react';
import type { CameraFacingMode } from '../hooks/useMediaPipeHands';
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
  statusMessage: string | null;
  backgroundNotice: string | null;
  gestureHint: string;
  facingMode: CameraFacingMode;
  isMirrored: boolean;
  peerState: PeerConnectionState;
  roomCode: string;
  chargeProgress: number;
  pendingCount: number;
  popupScreenshot: CapturedScreenshot | null;
  recentRevealed: CapturedScreenshot[];
  onBack: () => void;
  onOpenSettings: () => void;
  onEnableCamera: () => void;
  onFlipCamera: () => void;
  onRevealPending: () => void;
  onSelectPopup: (item: CapturedScreenshot) => void;
  onClosePopup: () => void;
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
  statusMessage,
  backgroundNotice,
  gestureHint,
  facingMode,
  isMirrored,
  peerState,
  roomCode,
  chargeProgress,
  pendingCount,
  popupScreenshot,
  recentRevealed,
  onBack,
  onOpenSettings,
  onEnableCamera,
  onFlipCamera,
  onRevealPending,
  onSelectPopup,
  onClosePopup,
}: ReceiverViewProps) {
  // Close popup on Escape key
  useEffect(() => {
    if (!popupScreenshot) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClosePopup();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popupScreenshot, onClosePopup]);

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

        {/* Locked / Pending Screenshot Card (Held hidden until Fist -> Open Palm) */}
        {pendingCount > 0 && (
          <div className="rounded-2xl border border-neutral-300 bg-neutral-50 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4 text-neutral-900" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-950 truncate">
                  {pendingCount > 1
                    ? `${pendingCount} Locked Screenshots`
                    : 'Screenshot Locked'}
                </div>
                <div className="text-xs text-neutral-500">
                  Hold fist, then slowly open palm to reveal
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onRevealPending}
              className="min-h-[44px] px-4 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Eye className="w-4 h-4" />
              <span>Reveal</span>
            </button>
          </div>
        )}

        {/* Revealed Screenshot Thumbnails (Tap to re-open large popup) */}
        {recentRevealed.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-medium text-neutral-500">
              Revealed
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {recentRevealed.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPopup(item)}
                  className="group rounded-xl border border-neutral-200 bg-neutral-50 overflow-hidden text-left hover:border-neutral-400 transition-colors cursor-pointer"
                >
                  <img
                    src={item.dataUrl}
                    alt="Revealed screenshot thumbnail"
                    className="w-full aspect-[4/3] object-cover"
                  />
                  <div className="px-2.5 py-1.5 bg-white border-t border-neutral-100 flex items-center justify-between text-[11px] font-mono text-neutral-600">
                    <span>
                      {item.width}×{item.height}
                    </span>
                    <ChevronRight className="w-3 h-3 text-neutral-400 group-hover:text-neutral-900" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Large Floating Popup Modal with Subtle Outer Margin/Border (Not Edge-to-Edge) */}
      {popupScreenshot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Revealed screenshot"
          onClick={onClosePopup}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] p-5 sm:p-8 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[88vh] rounded-3xl bg-white border border-neutral-200 shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Modal Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-neutral-950 truncate">
                  Screenshot
                </div>
                <div className="text-xs font-mono text-neutral-500">
                  {popupScreenshot.width}×{popupScreenshot.height}
                  {pendingCount > 0 ? ` · ${pendingCount} waiting` : ''}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={onRevealPending}
                    className="min-h-[40px] px-3.5 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-semibold text-neutral-900 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Next ({pendingCount})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void saveScreenshot(popupScreenshot)}
                  className="min-h-[40px] px-4 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>

                <button
                  type="button"
                  onClick={onClosePopup}
                  aria-label="Close popup"
                  className="min-h-[40px] min-w-[40px] rounded-xl border border-neutral-200 hover:bg-neutral-100 text-neutral-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Aspect-Preserving Image Area */}
            <div className="p-3 sm:p-5 bg-neutral-50 flex-1 min-h-0 flex items-center justify-center overflow-hidden">
              <img
                src={popupScreenshot.dataUrl}
                alt="Revealed screenshot"
                className="max-w-full max-h-[68vh] w-auto h-auto object-contain rounded-xl border border-neutral-200 bg-white shadow-sm"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
