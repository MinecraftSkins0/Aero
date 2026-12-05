import type { CapturedScreenshot } from '../types/airgrab';

export interface DashboardCaptureContext {
  cameraVideo: HTMLVideoElement | null;
  isMirrored: boolean;
  roomCode: string;
  peerConnected: boolean;
  screenActive: boolean;
}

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
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);

  return {
    id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dataUrl,
    width,
    height,
    timestamp: Date.now(),
  };
}

export async function normalizeCapturedDataUrl(
  rawDataUrl: string,
  fallbackWidth = 1080,
  fallbackHeight = 1920
): Promise<CapturedScreenshot> {
  const dataUrl = rawDataUrl.startsWith('data:')
    ? rawDataUrl
    : `data:image/jpeg;base64,${rawDataUrl}`;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        dataUrl,
        width: img.naturalWidth || fallbackWidth,
        height: img.naturalHeight || fallbackHeight,
        timestamp: Date.now(),
      });
    };
    img.onerror = () => {
      resolve({
        id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        dataUrl,
        width: fallbackWidth,
        height: fallbackHeight,
        timestamp: Date.now(),
      });
    };
    img.src = dataUrl;
  });
}

/**
 * Captures a clean composite snapshot of the active Sender dashboard/interface
 * (including live camera frame when active) when OS screen sharing is unavailable.
 */
export function captureDashboardInterface(
  opts: DashboardCaptureContext
): CapturedScreenshot {
  const width = 960;
  const height = 1120;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Pure white background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    // Header bar
    ctx.strokeStyle = '#E5E7EB';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 88);
    ctx.lineTo(width, 88);
    ctx.stroke();

    ctx.fillStyle = '#0A0A0A';
    ctx.font = '600 26px sans-serif';
    ctx.fillText('AeroSnap · Sender', 48, 54);

    ctx.textAlign = 'right';
    ctx.fillStyle = opts.peerConnected ? '#059669' : '#737373';
    ctx.font = '500 20px monospace';
    const connText = opts.peerConnected
      ? `Connected · ${opts.roomCode}`
      : opts.roomCode
        ? `Code ${opts.roomCode}`
        : 'Local Capture';
    ctx.fillText(connText, width - 48, 54);
    ctx.textAlign = 'left';

    // Camera viewport box
    const boxX = 48;
    const boxY = 128;
    const boxW = width - 96;
    const boxH = 648;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 28);
    ctx.clip();

    ctx.fillStyle = '#F5F5F5';
    ctx.fillRect(boxX, boxY, boxW, boxH);

    const v = opts.cameraVideo;
    if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
      const vAspect = v.videoWidth / v.videoHeight;
      const bAspect = boxW / boxH;
      let drawW = boxW;
      let drawH = boxH;
      let drawX = boxX;
      let drawY = boxY;

      if (vAspect > bAspect) {
        drawW = boxH * vAspect;
        drawX = boxX - (drawW - boxW) / 2;
      } else {
        drawH = boxW / vAspect;
        drawY = boxY - (drawH - boxH) / 2;
      }

      ctx.save();
      if (opts.isMirrored) {
        ctx.translate(boxX + boxW / 2, boxY + boxH / 2);
        ctx.scale(-1, 1);
        ctx.translate(-(boxX + boxW / 2), -(boxY + boxH / 2));
      }
      ctx.drawImage(v, drawX, drawY, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = '#525252';
      ctx.font = '500 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Sender Dashboard View', width / 2, boxY + boxH / 2);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    ctx.strokeStyle = '#E5E7EB';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 28);
    ctx.stroke();

    // Controls mirror strip
    const btnY = 816;
    const btnW = (boxW - 24) / 2;
    const btnH = 88;

    ctx.fillStyle = opts.screenActive ? '#ECFDF5' : '#FFFFFF';
    ctx.strokeStyle = opts.screenActive ? '#6EE7B7' : '#D4D4D4';
    ctx.beginPath();
    ctx.roundRect(boxX, btnY, btnW, btnH, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = opts.screenActive ? '#065F46' : '#171717';
    ctx.font = '600 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      opts.screenActive ? 'Screen Active' : 'Share Screen',
      boxX + btnW / 2,
      btnY + 52
    );

    ctx.fillStyle = '#0A0A0A';
    ctx.beginPath();
    ctx.roundRect(boxX + btnW + 24, btnY, btnW, btnH, 22);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Grabbed', boxX + btnW + 24 + btnW / 2, btnY + 52);
    ctx.textAlign = 'left';

    // Timestamp footer
    ctx.fillStyle = '#737373';
    ctx.font = '400 18px monospace';
    ctx.fillText(
      `Captured ${new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}`,
      boxX,
      968
    );
  }

  return {
    id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dataUrl: canvas.toDataURL('image/jpeg', 0.8),
    width,
    height,
    timestamp: Date.now(),
  };
}
