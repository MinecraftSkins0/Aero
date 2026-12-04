import { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { analyzeHandGesture } from '../utils/handGestures';
import type { CameraPermissionState, DeviceRole, GestureType } from '../types/airgrab';

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const HOLD_DURATION_MS = 300;
const GRACE_MS = 90;
const TRIGGER_COOLDOWN_MS = 850;
const RELEASE_RESET_MS = 140;

interface UseMediaPipeHandsOptions {
  role: DeviceRole;
  active: boolean;
  onGrab: () => void;
  onRelease: () => void;
}

export interface MediaPipeHandsState {
  setVideoElement: (el: HTMLVideoElement | null) => void;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  permissionState: CameraPermissionState;
  modelLoading: boolean;
  errorMessage: string | null;
  chargeProgress: number;
  enableCamera: () => Promise<void>;
  disableCamera: () => void;
}

export function useMediaPipeHands({
  role,
  active,
  onGrab,
  onRelease,
}: UseMediaPipeHandsOptions): MediaPipeHandsState {
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);
  const displayVideoElRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const bgIntervalRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const initializingRef = useRef(false);

  const roleRef = useRef(role);
  const activeRef = useRef(active);
  const onGrabRef = useRef(onGrab);
  const onReleaseRef = useRef(onRelease);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    onGrabRef.current = onGrab;
    onReleaseRef.current = onRelease;
  }, [onGrab, onRelease]);

  const [permissionState, setPermissionState] =
    useState<CameraPermissionState>('idle');
  const [modelLoading, setModelLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [chargeProgress, setChargeProgress] = useState(0);

  // Debounce & latch refs
  const holdGestureRef = useRef<GestureType>('NONE');
  const holdStartRef = useRef<number>(0);
  const lastSeenTargetAtRef = useRef<number>(0);
  const latchedRef = useRef<boolean>(false);
  const neutralSinceRef = useRef<number>(0);
  const lastTriggerAtRef = useRef<number>(0);
  const lastVideoTimeRef = useRef<number>(-1);
  const lastReportedProgressRef = useRef<number>(0);

  const updateChargeProgress = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    if (
      clamped === 0 && lastReportedProgressRef.current !== 0 ||
      Math.abs(clamped - lastReportedProgressRef.current) >= 0.05 ||
      clamped === 1
    ) {
      lastReportedProgressRef.current = clamped;
      if (mountedRef.current) {
        setChargeProgress(clamped);
      }
    }
  }, []);

  const setVideoElement = useCallback((el: HTMLVideoElement | null) => {
    displayVideoElRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      void el.play().catch(() => {});
    }
  }, []);

  const ensureModelLoaded = useCallback(async (): Promise<HandLandmarker | null> => {
    if (landmarkerRef.current) return landmarkerRef.current;

    if (mountedRef.current) setModelLoading(true);
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      let landmarker: HandLandmarker;
      try {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_LANDMARKER_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      } catch {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_LANDMARKER_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      }
      landmarkerRef.current = landmarker;
      return landmarker;
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Model load failed.'
        );
      }
      return null;
    } finally {
      if (mountedRef.current) setModelLoading(false);
    }
  }, []);

  const stopLoops = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (bgIntervalRef.current !== null) {
      window.clearInterval(bgIntervalRef.current);
      bgIntervalRef.current = null;
    }
  }, []);

  const disableCamera = useCallback(() => {
    stopLoops();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (internalVideoRef.current) {
      internalVideoRef.current.srcObject = null;
    }
    if (displayVideoElRef.current) {
      displayVideoElRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    holdGestureRef.current = 'NONE';
    latchedRef.current = false;
    updateChargeProgress(0);
    if (mountedRef.current) {
      setPermissionState('idle');
    }
  }, [stopLoops, updateChargeProgress]);

  const processFrame = useCallback(
    (drawOverlay: boolean) => {
      if (!activeRef.current) return;

      const sourceVideo = displayVideoElRef.current || internalVideoRef.current;
      const canvas = canvasRef.current;
      const landmarker = landmarkerRef.current;

      if (!sourceVideo || !streamRef.current || !landmarker) return;
      if (
        sourceVideo.readyState < 2 ||
        sourceVideo.videoWidth <= 0 ||
        sourceVideo.videoHeight <= 0
      ) {
        return;
      }

      const nowMs = performance.now();
      if (sourceVideo.currentTime === lastVideoTimeRef.current) return;
      lastVideoTimeRef.current = sourceVideo.currentTime;

      let result;
      try {
        result = landmarker.detectForVideo(sourceVideo, nowMs);
      } catch {
        return;
      }

      let ctx: CanvasRenderingContext2D | null = null;
      if (drawOverlay && canvas) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const targetW = Math.round(rect.width * window.devicePixelRatio);
          const targetH = Math.round(rect.height * window.devicePixelRatio);
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }
          ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
      }

      if (result.landmarks && result.landmarks.length > 0) {
        const landmarks = result.landmarks[0];
        const analysis = analyzeHandGesture(landmarks);

        const currentRole = roleRef.current;
        const targetGesture: GestureType =
          currentRole === 'sender'
            ? analysis.gesture === 'GRAB'
              ? 'GRAB'
              : 'NONE'
            : analysis.gesture === 'RELEASE'
              ? 'RELEASE'
              : 'NONE';

        // Latch recovery: require neutral pose for RELEASE_RESET_MS + cooldown before next trigger
        if (latchedRef.current) {
          if (targetGesture === 'NONE') {
            if (neutralSinceRef.current === 0) {
              neutralSinceRef.current = nowMs;
            }
            if (
              nowMs - neutralSinceRef.current >= RELEASE_RESET_MS &&
              nowMs - lastTriggerAtRef.current >= TRIGGER_COOLDOWN_MS
            ) {
              latchedRef.current = false;
              neutralSinceRef.current = 0;
            }
          } else {
            neutralSinceRef.current = 0;
          }
        }

        let currentProgress = 0;

        if (!latchedRef.current && targetGesture !== 'NONE') {
          if (holdGestureRef.current !== targetGesture) {
            holdGestureRef.current = targetGesture;
            holdStartRef.current = nowMs;
          }
          lastSeenTargetAtRef.current = nowMs;
          const elapsed = nowMs - holdStartRef.current;
          currentProgress = Math.min(1, elapsed / HOLD_DURATION_MS);
          updateChargeProgress(currentProgress);

          if (elapsed >= HOLD_DURATION_MS) {
            lastTriggerAtRef.current = nowMs;
            latchedRef.current = true;
            neutralSinceRef.current = 0;
            holdGestureRef.current = 'NONE';
            updateChargeProgress(0);
            if (targetGesture === 'GRAB') {
              onGrabRef.current();
            } else if (targetGesture === 'RELEASE') {
              onReleaseRef.current();
            }
          }
        } else if (
          holdGestureRef.current !== 'NONE' &&
          nowMs - lastSeenTargetAtRef.current < GRACE_MS
        ) {
          // Preserve partial hold across a brief 1-frame flicker
          const elapsed = nowMs - holdStartRef.current;
          currentProgress = Math.min(1, elapsed / HOLD_DURATION_MS);
          updateChargeProgress(currentProgress);
        } else {
          holdGestureRef.current = 'NONE';
          updateChargeProgress(0);
        }

        if (ctx && canvas) {
          const videoAspect = sourceVideo.videoWidth / sourceVideo.videoHeight;
          const canvasAspect = canvas.width / canvas.height;
          let drawW = canvas.width;
          let drawH = canvas.height;
          let offsetX = 0;
          let offsetY = 0;

          if (videoAspect > canvasAspect) {
            drawW = canvas.height * videoAspect;
            offsetX = (canvas.width - drawW) / 2;
          } else {
            drawH = canvas.width / videoAspect;
            offsetY = (canvas.height - drawH) / 2;
          }

          const toCanvasPt = (normX: number, normY: number) => ({
            x: offsetX + (1 - normX) * drawW,
            y: offsetY + normY * drawH,
          });

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = targetGesture !== 'NONE' ? '#2563EB' : '#0F172A';
          ctx.lineWidth = Math.max(2, canvas.width * 0.005);

          for (const conn of HandLandmarker.HAND_CONNECTIONS) {
            const a = landmarks[conn.start];
            const b = landmarks[conn.end];
            if (!a || !b) continue;
            const pA = toCanvasPt(a.x, a.y);
            const pB = toCanvasPt(b.x, b.y);
            ctx.beginPath();
            ctx.moveTo(pA.x, pA.y);
            ctx.lineTo(pB.x, pB.y);
            ctx.stroke();
          }

          landmarks.forEach((lm) => {
            const pt = toCanvasPt(lm.x, lm.y);
            ctx.beginPath();
            ctx.arc(
              pt.x,
              pt.y,
              Math.max(2.5, canvas.width * 0.008),
              0,
              Math.PI * 2
            );
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          });

          if (currentProgress > 0) {
            const palmPt = toCanvasPt(
              analysis.palmCenter.x,
              analysis.palmCenter.y
            );
            const ringRadius = Math.max(
              30,
              analysis.palmRadius * Math.min(drawW, drawH) * 0.9
            );
            ctx.beginPath();
            ctx.arc(
              palmPt.x,
              palmPt.y,
              ringRadius,
              -Math.PI / 2,
              -Math.PI / 2 + currentProgress * Math.PI * 2
            );
            ctx.strokeStyle = '#2563EB';
            ctx.lineWidth = Math.max(4, canvas.width * 0.012);
            ctx.stroke();
          }

          ctx.restore();
        }
      } else {
        if (
          holdGestureRef.current !== 'NONE' &&
          nowMs - lastSeenTargetAtRef.current >= GRACE_MS
        ) {
          holdGestureRef.current = 'NONE';
          updateChargeProgress(0);
        }
      }
    },
    [updateChargeProgress]
  );

  const startDetectionLoop = useCallback(() => {
    stopLoops();

    const loop = () => {
      if (document.visibilityState === 'visible') {
        processFrame(true);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);

    bgIntervalRef.current = window.setInterval(() => {
      if (document.visibilityState !== 'visible') {
        processFrame(false);
      }
    }, 90);
  }, [processFrame, stopLoops]);

  const enableCamera = useCallback(async () => {
    if (initializingRef.current || streamRef.current) return;
    initializingRef.current = true;

    if (mountedRef.current) setErrorMessage(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      if (mountedRef.current) {
        setPermissionState('unavailable');
        setErrorMessage('Camera unavailable.');
      }
      initializingRef.current = false;
      return;
    }

    if (mountedRef.current) setPermissionState('requesting');

    try {
      const [stream, landmarker] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        }),
        ensureModelLoaded(),
      ]);

      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        initializingRef.current = false;
        return;
      }

      streamRef.current = stream;

      // Always keep a persistent internal video element playing so upfront camera grants work seamlessly across view transitions
      if (!internalVideoRef.current) {
        const v = document.createElement('video');
        v.playsInline = true;
        v.muted = true;
        v.autoplay = true;
        internalVideoRef.current = v;
      }
      internalVideoRef.current.srcObject = stream;
      await internalVideoRef.current.play().catch(() => {});

      if (displayVideoElRef.current) {
        displayVideoElRef.current.srcObject = stream;
        await displayVideoElRef.current.play().catch(() => {});
      }

      if (!landmarker) {
        setPermissionState('error');
        initializingRef.current = false;
        return;
      }

      setPermissionState('granted');
      startDetectionLoop();
    } catch (err) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (mountedRef.current) {
        const name = err instanceof DOMException ? err.name : '';
        setPermissionState(name === 'NotAllowedError' ? 'denied' : 'error');
        setErrorMessage(
          name === 'NotAllowedError' ? 'Camera denied.' : 'Camera error.'
        );
      }
    } finally {
      initializingRef.current = false;
    }
  }, [ensureModelLoaded, startDetectionLoop]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopLoops();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, [stopLoops]);

  return {
    setVideoElement,
    canvasRef,
    permissionState,
    modelLoading,
    errorMessage,
    chargeProgress,
    enableCamera,
    disableCamera,
  };
}
