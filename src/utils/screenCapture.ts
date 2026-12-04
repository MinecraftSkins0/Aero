import type { CapturedScreenshot } from '../types/airgrab';

/**
 * Captures and fast-compresses a full-screen frame from an active getDisplayMedia video element.
 */
export function captureFromDisplayVideo(
  video: HTMLVideoElement
): CapturedScreenshot | null {
  if (!video.videoWidth || !video.videoHeight) return null;

  const maxWidth = 1280;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.78);

  return {
    id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dataUrl,
    width,
    height,
    timestamp: Date.now(),
  };
}

/**
 * Fallback capture when getDisplayMedia is unavailable or not yet granted.
 */
export function captureFallbackScreen(): CapturedScreenshot {
  const width = 1080;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#E5E7EB';
    ctx.lineWidth = 2;
    ctx.strokeRect(32, 32, width - 64, height - 64);

    ctx.fillStyle = '#0A0A0A';
    ctx.font = '600 28px sans-serif';
    ctx.fillText('Screen Capture', 72, 110);

    ctx.fillStyle = '#737373';
    ctx.font = '400 18px monospace';
    ctx.fillText(new Date().toLocaleTimeString(), 72, 152);
  }

  return {
    id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dataUrl: canvas.toDataURL('image/jpeg', 0.78),
    width,
    height,
    timestamp: Date.now(),
  };
}
