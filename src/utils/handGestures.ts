import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { GestureType } from '../types/airgrab';

export interface HandAnalysis {
  gesture: GestureType;
  openness: number; // 0 = tight closed fist, 1 = wide open palm
  palmCenter: { x: number; y: number };
  palmRadius: number;
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Scale-invariant 21-landmark classifier for:
 * - GRAB (Closed Fist: all 4 fingers curled, 0 extended, thumb not flared)
 * - RELEASE (Open Palm: all 4 fingers extended + spread, thumb extended)
 * - openness (0..1 continuous score for smooth fist-to-open transitions)
 */
export function analyzeHandGesture(landmarks: NormalizedLandmark[]): HandAnalysis {
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const indexPip = landmarks[6];
  const indexTip = landmarks[8];
  const middleMcp = landmarks[9];
  const middlePip = landmarks[10];
  const middleTip = landmarks[12];
  const ringMcp = landmarks[13];
  const ringPip = landmarks[14];
  const ringTip = landmarks[16];
  const pinkyMcp = landmarks[17];
  const pinkyPip = landmarks[18];
  const pinkyTip = landmarks[20];

  const palmCenter = {
    x: (wrist.x + indexMcp.x + middleMcp.x + ringMcp.x + pinkyMcp.x) / 5,
    y: (wrist.y + indexMcp.y + middleMcp.y + ringMcp.y + pinkyMcp.y) / 5,
  };

  const palmScale = Math.max(dist2D(wrist, middleMcp), 0.04);

  const fingers = [
    { pip: indexPip, tip: indexTip },
    { pip: middlePip, tip: middleTip },
    { pip: ringPip, tip: ringTip },
    { pip: pinkyPip, tip: pinkyTip },
  ];

  let curledCount = 0;
  let extendedCount = 0;
  let ratioSum = 0;

  for (const f of fingers) {
    const tipToWrist = dist2D(f.tip, wrist);
    const pipToWrist = dist2D(f.pip, wrist);
    const tipToPalm = Math.hypot(f.tip.x - palmCenter.x, f.tip.y - palmCenter.y);

    ratioSum += tipToPalm / palmScale;

    if (tipToWrist < pipToWrist * 1.12 || tipToPalm < palmScale * 0.78) {
      curledCount += 1;
    }
    if (tipToWrist > pipToWrist * 1.16 && tipToPalm > palmScale * 0.9) {
      extendedCount += 1;
    }
  }

  const avgTipRatio = ratioSum / fingers.length;
  const openness = Math.max(0, Math.min(1, (avgTipRatio - 0.58) / (1.32 - 0.58)));

  const thumbToPinkyMcp = dist2D(thumbTip, pinkyMcp);
  const thumbToIndexMcp = dist2D(thumbTip, indexMcp);
  const thumbExtended =
    thumbToPinkyMcp > palmScale * 0.92 && thumbToIndexMcp > palmScale * 0.45;
  const thumbNotFlared =
    thumbToPinkyMcp < palmScale * 1.12 ||
    thumbToIndexMcp < palmScale * 0.85 ||
    dist2D(thumbTip, middleMcp) < palmScale * 0.85;

  const fingerSpread = dist2D(indexTip, pinkyTip);
  const palmSpreadEnough = fingerSpread > palmScale * 0.62;

  let gesture: GestureType = 'NONE';
  if (curledCount === 4 && extendedCount === 0 && thumbNotFlared) {
    gesture = 'GRAB';
  } else if (extendedCount === 4 && thumbExtended && palmSpreadEnough) {
    gesture = 'RELEASE';
  }

  return {
    gesture,
    openness,
    palmCenter,
    palmRadius: palmScale,
  };
}
