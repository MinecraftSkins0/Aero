import { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { analyzeHandGesture } from '../utils/handGestures';
import type { CameraPermissionState, DeviceRole, GestureType } from '../types/airgrab';

export type CameraFacingMode = 'user' | 'environment';

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const DETECT_SQUARE_SIZE = 480;

const ARM_HOLD_MS = 140;
const ARM_WINDOW_MS = 3200;
const TARGET_SETTLE_MS = 140;
const TRIGGER_COOLDOWN_MS = 900;

interface UseMediaPipeHandsOptions {
  role: DeviceRole;
  active: boolean;
  paused?: boolean;
  onGrab: () => void;
  onRelease: () => void;
}

export interface MediaPipeHandsState {
  setVideoElement: (el: HTMLVideoElement | null) => void;
  getCameraVideoElement: () => HTMLVideoElement | null;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  permissionState: CameraPermissionState;
  modelLoading: boolean;
  statusMessage: string | null;
  backgroundNotice: string | null;
  gestureHint: string;
  isGestureArmed: boolean;
  facingMode: CameraFacingMode;
  isMirrored: boolean;
  chargeProgress: number;
  enableCamera: (requestedFacing?: CameraFacingMode) => Promise<void>;
  flipCamera: () => Promise<void>;
  disableCamera: () => void;
}

export function useMediaPipeHands({
  role,
  active,
  paused = false,
  onGrab,
  onRelease,
}: UseMediaPipeHandsOptions): MediaPipeHandsState {
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);
  const displayVideoElRef = useRef<HTMLVideoElement | null>(null);
  const detectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const bgIntervalRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const initializingRef = useRef(false);

  const roleRef = useRef(role);
  const activeRef = useRef(active);
  const pausedRef = useRef(paused);
  const facingModeRef = useRef<CameraFacingMode>('user');
  const isMirroredRef = useRef(true);
  const wasBackgroundedRef = useRef(false);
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
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [backgroundNotice, setBackgroundNotice] = useState<string | null>(null);
  const [gestureHint, setGestureHint] = useState<string>('Open Palm → Fist');
  const [isGestureArmed, setIsGestureArmed] = useState(false);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('user');
  const [isMirrored, setIsMirrored] = useState(true);
  const [chargeProgress, setChargeProgress] = useState(0);

  const armPoseStartRef = useRef<number>(0);
  const armedAtRef = useRef<number>(0);
  const endPoseStartRef = useRef<number>(0);
  const latchedUntilRef = useRef<number>(0);
  const lastTriggerPoseRef = useRef<GestureType>('NONE');
  const lastVideoTimeRef = useRef<number>(-1);
  const lastReportedProgressRef = useRef<number>(0);
  const lastHintRef = useRef<string>('Open Palm → Fist');
  const lastReportedArmedRef = useRef<boolean>(false);

  const updateChargeProgress = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    if (
      (clamped === 0 && lastReportedProgressRef.current !== 0) ||
      Math.abs(clamped - lastReportedProgressRef.current) >= 0.04 ||
      clamped === 1
    ) {
      lastReportedProgressRef.current = clamped;
      if (mountedRef.current) {
        setChargeProgress(clamped);
      }
    }
  }, []);

  const updateHint = useCallback((hint: string) => {
    if (lastHintRef.current !== hint) {
      lastHintRef.current = hint;
      if (mountedRef.current) {
        setGestureHint(hint);
      }
    }
  }, []);

  const updateArmedState = useCallback((armed: boolean) => {
    if (lastReportedArmedRef.current !== armed) {
      lastReportedArmedRef.current = armed;
      if (mountedRef.current) {
        setIsGestureArmed(armed);
      }
    }
  }, []);

  const resetGestureMachine = useCallback(() => {
    armPoseStartRef.current = 0;
    armedAtRef.current = 0;
    endPoseStartRef.current = 0;
    lastTriggerPoseRef.current = 'NONE';
    updateChargeProgress(0);
    updateArmedState(false);
    updateHint(
      pausedRef.current
        ? 'Capture paused'
        : roleRef.current === 'sender'
          ? 'Open Palm → Fist'
          : 'Fist → Open Palm'
    );
  }, [updateArmedState, updateChargeProgress, updateHint]);

  useEffect(() => {
    pausedRef.current = paused;
    resetGestureMachine();
  }, [paused, resetGestureMachine]);

  useEffect(() => {
    resetGestureMachine();
  }, [role, resetGestureMachine]);

  const setVideoElement = useCallback((el: HTMLVideoElement | null) => {
    displayVideoElRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      void el.play().catch(() => {});
    }
  }, []);

  const getCameraVideoElement = useCallback((): HTMLVideoElement | null => {
    return displayVideoElRef.current || internalVideoRef.current;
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
        setStatusMessage(
          err instanceof Error
            ? `Hand tracking model failed to load: ${err.message}`
            : 'Hand tracking model failed to load.'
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

  const stopActiveStream = useCallback(() => {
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
  }, []);

  const disableCamera = useCallback(() => {
    stopLoops();
    stopActiveStream();
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    lastVideoTimeRef.current = -1;
    resetGestureMachine();
    if (mountedRef.current) {
      setPermissionState('idle');
      setStatusMessage(null);
      setBackgroundNotice(null);
    }
  }, [resetGestureMachine, stopActiveStream, stopLoops]);

  const processFrame = useCallback(
    (drawOverlay: boolean) => {
      if (!activeRef.current) return;

      const sourceVideo = displayVideoElRef.current || internalVideoRef.current;
      const canvas = canvasRef.current;
      const landmarker = landmarkerRef.current;

      if (!sourceVideo || !streamRef.current || !landmarker) return;

      const vw = sourceVideo.videoWidth;
      const vh = sourceVideo.videoHeight;
      if (sourceVideo.readyState < 2 || vw <= 0 || vh <= 0) {
        return;
      }

      const nowMs = performance.now();
      if (sourceVideo.currentTime === lastVideoTimeRef.current) return;
      lastVideoTimeRef.current = sourceVideo.currentTime;

      if (!detectCanvasRef.current) {
        const dc = document.createElement('canvas');
        dc.width = DETECT_SQUARE_SIZE;
        dc.height = DETECT_SQUARE_SIZE;
        detectCanvasRef.current = dc;
      }
      const detectCanvas = detectCanvasRef.current;
      const dctx = detectCanvas.getContext('2d', { willReadFrequently: false });
      if (!dctx) return;

      const sq = DETECT_SQUARE_SIZE;
      const fitScale = sq / Math.max(vw, vh);
      const scaledW = vw * fitScale;
      const scaledH = vh * fitScale;
      const padX = (sq - scaledW) / 2;
      const padY = (sq - scaledH) / 2;

      dctx.fillStyle = '#000000';
      dctx.fillRect(0, 0, sq, sq);
      dctx.drawImage(sourceVideo, padX, padY, scaledW, scaledH);

      let result;
      try {
        result = landmarker.detectForVideo(detectCanvas, nowMs);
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
        const startPose: GestureType =
          currentRole === 'sender' ? 'RELEASE' : 'GRAB';
        const endPose: GestureType =
          currentRole === 'sender' ? 'GRAB' : 'RELEASE';

        let visualProgress = 0;

        const isPaused = pausedRef.current;

        if (isPaused) {
          armPoseStartRef.current = 0;
          armedAtRef.current = 0;
          endPoseStartRef.current = 0;
          updateChargeProgress(0);
          updateArmedState(false);
          updateHint('Capture paused');
        } else {
          if (lastTriggerPoseRef.current !== 'NONE') {
            if (
              nowMs >= latchedUntilRef.current &&
              analysis.gesture !== lastTriggerPoseRef.current
            ) {
              lastTriggerPoseRef.current = 'NONE';
            }
          }

          if (lastTriggerPoseRef.current === 'NONE') {
            if (analysis.gesture === startPose) {
              endPoseStartRef.current = 0;
              if (armPoseStartRef.current === 0) {
                armPoseStartRef.current = nowMs;
              }
              if (nowMs - armPoseStartRef.current >= ARM_HOLD_MS) {
                armedAtRef.current = nowMs;
                updateArmedState(true);
                updateHint(
                  currentRole === 'sender'
                    ? 'Close fist to grab'
                    : 'Open palm to reveal'
                );
              }
            } else {
              armPoseStartRef.current = 0;
            }

            if (armedAtRef.current > 0) {
              if (nowMs - armedAtRef.current > ARM_WINDOW_MS) {
                armedAtRef.current = 0;
                endPoseStartRef.current = 0;
                updateChargeProgress(0);
                updateArmedState(false);
                updateHint(
                  currentRole === 'sender' ? 'Open Palm → Fist' : 'Fist → Open Palm'
                );
              } else {
                const transitionRatio =
                  currentRole === 'sender'
                    ? Math.max(0.15, 1 - analysis.openness)
                    : Math.max(0.15, analysis.openness);
                visualProgress = transitionRatio;
                updateChargeProgress(transitionRatio);

                if (analysis.gesture === endPose) {
                  if (endPoseStartRef.current === 0) {
                    endPoseStartRef.current = nowMs;
                  }
                  if (nowMs - endPoseStartRef.current >= TARGET_SETTLE_MS) {
                    armedAtRef.current = 0;
                    armPoseStartRef.current = 0;
                    endPoseStartRef.current = 0;
                    lastTriggerPoseRef.current = endPose;
                    latchedUntilRef.current = nowMs + TRIGGER_COOLDOWN_MS;
                    visualProgress = 1;
                    updateChargeProgress(0);
                    updateArmedState(false);

                    if (currentRole === 'sender') {
                      updateHint('Captured & sent');
                      onGrabRef.current();
                    } else {
                      updateHint('Revealed');
                      onReleaseRef.current();
                    }
                  }
                } else {
                  endPoseStartRef.current = 0;
                }
              }
            } else {
              updateChargeProgress(0);
              updateArmedState(false);
              if (analysis.gesture !== startPose) {
                updateHint(
                  currentRole === 'sender' ? 'Open Palm → Fist' : 'Fist → Open Palm'
                );
              }
            }
          }
        }

        if (ctx && canvas) {
          const videoAspect = vw / vh;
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

          const mirrored = isMirroredRef.current;
          const toCanvasPt = (sqNormX: number, sqNormY: number) => {
            const videoNormX = (sqNormX * sq - padX) / scaledW;
            const videoNormY = (sqNormY * sq - padY) / scaledH;
            return {
              x: offsetX + (mirrored ? 1 - videoNormX : videoNormX) * drawW,
              y: offsetY + videoNormY * drawH,
            };
          };

          const isArmed = armedAtRef.current > 0;

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = isArmed ? '#2563EB' : '#0F172A';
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
            ctx.strokeStyle = isArmed ? '#2563EB' : '#0F172A';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          });

          if (isArmed && visualProgress > 0) {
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
              -Math.PI / 2 + visualProgress * Math.PI * 2
            );
            ctx.strokeStyle = '#2563EB';
            ctx.lineWidth = Math.max(4, canvas.width * 0.012);
            ctx.stroke();
          }

          ctx.restore();
        }
      } else {
        armPoseStartRef.current = 0;
        endPoseStartRef.current = 0;
        if (armedAtRef.current > 0 && nowMs - armedAtRef.current > ARM_WINDOW_MS) {
          armedAtRef.current = 0;
          updateChargeProgress(0);
          updateArmedState(false);
          updateHint(
            pausedRef.current
              ? 'Capture paused'
              : roleRef.current === 'sender'
                ? 'Open Palm → Fist'
                : 'Fist → Open Palm'
          );
        }
      }
    },
    [updateArmedState, updateChargeProgress, updateHint]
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

  const enableCamera = useCallback(
    async (requestedFacing?: CameraFacingMode) => {
      if (initializingRef.current) return;

      const targetMode = requestedFacing ?? facingModeRef.current;

      if (streamRef.current && !requestedFacing) {
        const hasLiveTrack = streamRef.current
          .getVideoTracks()
          .some((t) => t.readyState === 'live');
        if (hasLiveTrack) {
          if (displayVideoElRef.current) {
            displayVideoElRef.current.srcObject = streamRef.current;
            await displayVideoElRef.current.play().catch(() => {});
          }
          setPermissionState('granted');
          return;
        }
        stopActiveStream();
      }

      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setPermissionState('unavailable');
        setStatusMessage(
          'Camera access requires a secure HTTPS connection or localhost.'
        );
        return;
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setPermissionState('unavailable');
        setStatusMessage(
          'Camera API is not supported in this browser or WebView.'
        );
        return;
      }

      initializingRef.current = true;
      if (requestedFacing) {
        stopLoops();
        stopActiveStream();
        lastVideoTimeRef.current = -1;
      }
      setPermissionState('requesting');
      setStatusMessage('Waiting for camera permission...');
      setBackgroundNotice(null);

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: targetMode },
          });
        } catch (constraintErr) {
          const cname =
            constraintErr instanceof DOMException ? constraintErr.name : '';
          if (cname === 'OverconstrainedError' || cname === 'NotFoundError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true });
          } else {
            throw constraintErr;
          }
        }

        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        const settings = videoTrack?.getSettings?.();
        const resolvedFacing =
          settings?.facingMode === 'environment' || settings?.facingMode === 'user'
            ? settings.facingMode
            : targetMode;
        const mirrored = resolvedFacing === 'user';

        facingModeRef.current = resolvedFacing;
        isMirroredRef.current = mirrored;
        setFacingMode(resolvedFacing);
        setIsMirrored(mirrored);

        if (videoTrack) {
          videoTrack.addEventListener('mute', () => {
            if (mountedRef.current && streamRef.current === stream) {
              setBackgroundNotice(
                'Camera paused while app is in background or another app is using it.'
              );
            }
          });
          videoTrack.addEventListener('unmute', () => {
            if (mountedRef.current && streamRef.current === stream) {
              setBackgroundNotice('Camera tracking resumed.');
              if (resumeTimerRef.current) window.clearTimeout(resumeTimerRef.current);
              resumeTimerRef.current = window.setTimeout(() => {
                if (mountedRef.current) setBackgroundNotice(null);
              }, 2400);
            }
          });
          videoTrack.addEventListener('ended', () => {
            if (mountedRef.current && streamRef.current === stream) {
              setPermissionState('idle');
              setStatusMessage(
                'Camera paused by system. Tap Allow Camera to resume.'
              );
            }
          });
        }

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

        setPermissionState('granted');
        setStatusMessage(
          landmarkerRef.current ? null : 'Loading hand tracking...'
        );

        const landmarker = await ensureModelLoaded();
        if (!mountedRef.current) return;

        if (!landmarker) {
          setStatusMessage(
            'Camera active, but hand tracking failed to initialize. Manual controls still work.'
          );
          return;
        }

        setStatusMessage(null);
        startDetectionLoop();
      } catch (err) {
        stopActiveStream();
        if (!mountedRef.current) return;

        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          let permDetail =
            'Camera permission blocked. Enable Camera in browser/site settings, then tap Allow Camera.';
          if (window.self !== window.top) {
            permDetail =
              'Camera blocked by browser or embedded preview settings. Allow camera in site permissions or open in a standalone tab, then retry.';
          } else if (navigator.permissions?.query) {
            try {
              const status = await navigator.permissions.query({
                name: 'camera' as PermissionName,
              });
              if (status.state === 'prompt') {
                permDetail =
                  'Permission prompt was dismissed. Tap Allow Camera to try again.';
              }
            } catch {
              // ignore permissions API quirks
            }
          }
          setPermissionState('denied');
          setStatusMessage(permDetail);
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setPermissionState('unavailable');
          setStatusMessage('No camera found on this device.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setPermissionState('error');
          setStatusMessage(
            'Camera is currently used by another app. Close it and tap Allow Camera.'
          );
        } else {
          setPermissionState('error');
          setStatusMessage(
            err instanceof Error
              ? `Could not start camera: ${err.message}`
              : 'Could not start camera.'
          );
        }
      } finally {
        initializingRef.current = false;
      }
    },
    [ensureModelLoaded, startDetectionLoop, stopActiveStream, stopLoops]
  );

  const flipCamera = useCallback(async () => {
    const nextMode: CameraFacingMode =
      facingModeRef.current === 'user' ? 'environment' : 'user';
    facingModeRef.current = nextMode;
    setFacingMode(nextMode);
    await enableCamera(nextMode);
  }, [enableCamera]);

  // Clear background pause/resume tracking on visibilitychange
  useEffect(() => {
    const handleVisibility = () => {
      if (!activeRef.current || !streamRef.current) return;

      if (document.hidden) {
        wasBackgroundedRef.current = true;
        setBackgroundNotice(
          'Backgrounded — camera tracking paused by browser/OS while pairing stays active.'
        );
      } else if (wasBackgroundedRef.current) {
        wasBackgroundedRef.current = false;
        const tracks = streamRef.current.getVideoTracks();
        const hasLive = tracks.some((t) => t.readyState === 'live');
        if (hasLive) {
          if (displayVideoElRef.current?.paused) {
            void displayVideoElRef.current.play().catch(() => {});
          }
          if (internalVideoRef.current?.paused) {
            void internalVideoRef.current.play().catch(() => {});
          }
          setBackgroundNotice('Camera & gesture tracking resumed.');
          if (resumeTimerRef.current) window.clearTimeout(resumeTimerRef.current);
          resumeTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) setBackgroundNotice(null);
          }, 2600);
        } else {
          // OS terminated camera stream in background; try seamless re-acquire
          setBackgroundNotice('Resuming camera after background...');
          void enableCamera(facingModeRef.current);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enableCamera]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (resumeTimerRef.current) window.clearTimeout(resumeTimerRef.current);
      stopLoops();
      stopActiveStream();
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, [stopActiveStream, stopLoops]);

  return {
    setVideoElement,
    getCameraVideoElement,
    canvasRef,
    permissionState,
    modelLoading,
    statusMessage,
    backgroundNotice,
    gestureHint,
    isGestureArmed,
    facingMode,
    isMirrored,
    chargeProgress,
    enableCamera,
    flipCamera,
    disableCamera,
  };
}
