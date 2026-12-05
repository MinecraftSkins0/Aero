export interface AeroNativeBridge {
  startOverlay?: (status?: string) => void;
  stopOverlay?: () => void;
  updateBubbleStatus?: (status: string) => void;
  requestScreenCapture?: () => Promise<boolean> | boolean | void;
  captureScreenFrame?: () => Promise<string | null> | string | null;
  isScreenCaptureActive?: () => boolean;
}

declare global {
  interface Window {
    AeroNative?: AeroNativeBridge;
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  }
}

export function isNativeAndroidApp(): boolean {
  if (typeof window === "undefined") return false;
  if (window.AeroNative) return true;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  return window.Capacitor?.getPlatform?.() === "android";
}

export function syncNativeOverlay(enabled: boolean, status = "Ready"): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.AeroNative?.startOverlay?.(status);
      window.AeroNative?.updateBubbleStatus?.(status);
    } else {
      window.AeroNative?.stopOverlay?.();
    }
  } catch {
    // Fallback in browser preview
  }
}

export function updateNativeBubbleStatus(status: string): void {
  if (typeof window === "undefined") return;
  try {
    window.AeroNative?.updateBubbleStatus?.(status);
  } catch {
    // Ignore when bridge is not present
  }
}

export async function triggerNativeOrDisplayCapture(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    if (window.AeroNative?.captureScreenFrame) {
      const frame = await window.AeroNative.captureScreenFrame();
      if (frame) return frame;
    }
  } catch {
    // Fall through to getDisplayMedia
  }

  try {
    const mediaDevices = navigator.mediaDevices as MediaDevices & {
      getDisplayMedia?: (constraints?: MediaStreamConstraints) => Promise<MediaStream>;
    };
    if (mediaDevices?.getDisplayMedia) {
      const stream = await mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      if (track) {
        const video = document.createElement("video");
        video.srcObject = stream;
        video.muted = true;
        await video.play();

        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);

        stream.getTracks().forEach((t) => t.stop());
        return canvas.toDataURL("image/jpeg", 0.85);
      }
    }
  } catch {
    // Handled by caller
  }

  return null;
}

export function onNativeGrabTriggered(callback: () => void | Promise<void>): () => void {
  if (typeof window === "undefined") return () => {};

  const handleCustomEvent = () => {
    void callback();
  };
  const handleMessage = (event: MessageEvent) => {
    if (event.data?.type === "AEROSNAP_NATIVE_GRAB") {
      void callback();
    }
  };

  window.addEventListener("aerosnap:native-grab", handleCustomEvent);
  window.addEventListener("message", handleMessage);

  return () => {
    window.removeEventListener("aerosnap:native-grab", handleCustomEvent);
    window.removeEventListener("message", handleMessage);
  };
}
