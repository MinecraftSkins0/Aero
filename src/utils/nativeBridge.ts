export type NativeGrabCallback = () => void;

export function isCapacitorNative(): boolean {
  try {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap && typeof cap.isNativePlatform === "function") {
      return Boolean(cap.isNativePlatform());
    }
    return Boolean((window as unknown as { AeroNative?: unknown }).AeroNative);
  } catch {
    return false;
  }
}

export async function checkOverlaySupport(): Promise<boolean> {
  try {
    const nativeObj = (window as unknown as {
      AeroNative?: { canDrawOverlays?: () => boolean | Promise<boolean> };
    }).AeroNative;
    if (nativeObj && typeof nativeObj.canDrawOverlays === "function") {
      return Boolean(await nativeObj.canDrawOverlays());
    }
    return isCapacitorNative();
  } catch {
    return false;
  }
}

export async function syncNativeOverlay(payload?: {
  visible?: boolean;
  statusText?: string;
  gestureActive?: boolean;
}): Promise<void> {
  try {
    const nativeObj = (window as unknown as {
      AeroNative?: { syncOverlay?: (data?: unknown) => void | Promise<void> };
    }).AeroNative;
    if (nativeObj && typeof nativeObj.syncOverlay === "function") {
      await nativeObj.syncOverlay(payload ?? {});
    }
  } catch {
    // Ignore bridge errors on web/non-native runtimes
  }
}

export async function hasNativeScreenCapture(): Promise<boolean> {
  try {
    const nativeObj = (window as unknown as {
      AeroNative?: { hasScreenCapture?: () => boolean | Promise<boolean> };
    }).AeroNative;
    if (nativeObj && typeof nativeObj.hasScreenCapture === "function") {
      return Boolean(await nativeObj.hasScreenCapture());
    }
    return false;
  } catch {
    return false;
  }
}

export async function captureNativeScreenFrame(): Promise<string | null> {
  try {
    const nativeObj = (window as unknown as {
      AeroNative?: { captureScreen?: () => string | null | Promise<string | null> };
    }).AeroNative;
    if (nativeObj && typeof nativeObj.captureScreen === "function") {
      const res = await nativeObj.captureScreen();
      return typeof res === "string" ? res : null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function stopNativeScreenCapture(): Promise<void> {
  try {
    const nativeObj = (window as unknown as {
      AeroNative?: { stopScreenCapture?: () => void | Promise<void> };
    }).AeroNative;
    if (nativeObj && typeof nativeObj.stopScreenCapture === "function") {
      await nativeObj.stopScreenCapture();
    }
  } catch {
    // Ignore errors when stopping capture
  }
}

export function onNativeGrabTriggered(cb: NativeGrabCallback): () => void {
  const handleCustom = () => cb();
  const handleMessage = (event: MessageEvent) => {
    const data = event?.data as { type?: string } | undefined;
    if (data && data.type === "AEROSNAP_NATIVE_GRAB") {
      cb();
    }
  };

  window.addEventListener("aerosnap:native-grab", handleCustom);
  window.addEventListener("message", handleMessage);

  return () => {
    window.removeEventListener("aerosnap:native-grab", handleCustom);
    window.removeEventListener("message", handleMessage);
  };
}

export function registerAeroNativeBridge(onGrab?: NativeGrabCallback): () => void {
  const unsub = onGrab ? onNativeGrabTriggered(onGrab) : () => {};
  const w = window as unknown as {
    AeroSnapBridgeReady?: boolean;
    dispatchAeroGrab?: () => void;
  };
  w.AeroSnapBridgeReady = true;
  w.dispatchAeroGrab = () => {
    window.dispatchEvent(new CustomEvent("aerosnap:native-grab"));
  };
  return unsub;
}

export async function requestNativeOverlayPermission(): Promise<boolean> {
  try {
    const nativeObj = (window as unknown as {
      AeroNative?: { requestOverlayPermission?: () => boolean | Promise<boolean> };
    }).AeroNative;
    if (nativeObj && typeof nativeObj.requestOverlayPermission === "function") {
      return Boolean(await nativeObj.requestOverlayPermission());
    }
    return checkOverlaySupport();
  } catch {
    return false;
  }
}

export async function startNativeScreenCapture(): Promise<boolean> {
  try {
    const nativeObj = (window as unknown as {
      AeroNative?: { startScreenCapture?: () => boolean | Promise<boolean> };
    }).AeroNative;
    if (nativeObj && typeof nativeObj.startScreenCapture === "function") {
      return Boolean(await nativeObj.startScreenCapture());
    }
    return isCapacitorNative();
  } catch {
    return false;
  }
}

export function getBridges() {
  const w = window as unknown as {
    Capacitor?: unknown;
    AeroNative?: unknown;
  };
  return {
    capacitor: w.Capacitor ?? null,
    aeroNative: w.AeroNative ?? null,
  };
}
