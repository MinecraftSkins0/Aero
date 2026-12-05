import React, { useEffect, useState } from "react";
import { syncNativeOverlay } from "../utils/nativeBridge";

interface FloatingBubbleOverlayProps {
  visible?: boolean;
  statusText?: string;
  isCapturing?: boolean;
  gestureActive?: boolean;
  onCaptureAndSend: () => void | Promise<void>;
  onOpenApp?: () => void;
  onToggleGesture?: () => void;
}

export const FloatingBubbleOverlay: React.FC<FloatingBubbleOverlayProps> = ({
  visible = true,
  statusText = "Palm Ready",
  isCapturing = false,
  gestureActive = true,
  onCaptureAndSend,
  onOpenApp,
  onToggleGesture,
}) => {
  const [position, setPosition] = useState({ x: 16, y: 220 });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    syncNativeOverlay(visible, statusText);
  }, [visible, statusText]);

  if (!visible) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).dataset.action) return;
    setDragging(true);
    const startX = e.clientX - position.x;
    const startY = e.clientY - position.y;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      setPosition({
        x: Math.max(8, moveEvent.clientX - startX),
        y: Math.max(24, moveEvent.clientY - startY),
      });
    };

    const handlePointerUp = () => {
      setDragging(false);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      style={{ transform: `translate3d(${position.x}px, ${position.y}px, 0)` }}
      className="fixed top-0 left-0 z-50 flex items-center gap-2 rounded-full border border-emerald-400/60 bg-slate-950/90 px-3 py-2 text-white shadow-xl backdrop-blur-md select-none"
    >
      <button
        type="button"
        data-action="open-app"
        onClick={() => onOpenApp?.()}
        className="flex items-center gap-1.5 text-left"
        title="Open AeroSnap"
      >
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            isCapturing
              ? "animate-ping bg-amber-400"
              : gestureActive
              ? "bg-emerald-400"
              : "bg-slate-500"
          }`}
        />
        <span className="text-xs font-semibold tracking-wide">
          {isCapturing ? "Sending..." : statusText}
        </span>
      </button>

      {onToggleGesture && (
        <button
          type="button"
          data-action="toggle-gesture"
          onClick={onToggleGesture}
          className="rounded-full bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
        >
          {gestureActive ? "Palm On" : "Palm Off"}
        </button>
      )}

      <button
        type="button"
        data-action="grab"
        disabled={isCapturing}
        onClick={() => void onCaptureAndSend()}
        className="rounded-full bg-emerald-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
      >
        {isCapturing ? "Grabbing" : "Grab"}
      </button>

      {dragging && <span className="sr-only">Moving bubble</span>}
    </div>
  );
};
