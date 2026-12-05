export type DeviceRole = 'sender' | 'receiver';

export type GestureType = 'NONE' | 'GRAB' | 'RELEASE';

export type CameraPermissionState =
  | 'idle'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'error';

export type PeerConnectionState =
  | 'disconnected'
  | 'creating'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'error';

export interface CapturedScreenshot {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  timestamp: number;
}

export type OverlayMode = 'off' | 'in-app' | 'pip' | 'native';

export type ScreenCaptureSource = 'none' | 'display-media' | 'native-bridge';

export type BubbleStatus = 'Ready' | 'Active' | 'Capturing' | 'Sent' | 'Paused';

export type PeerSignalMessage =
  | {
      type: 'ROLE_SYNC';
      role: DeviceRole;
    }
  | {
      type: 'SCREENSHOT_READY';
      id: string;
      width: number;
      height: number;
      timestamp: number;
    }
  | {
      type: 'TRANSFER_ALLOW';
      id: string;
    }
  | {
      type: 'TRANSFER_DENY';
      id: string;
    }
  | {
      type: 'SCREENSHOT_DATA';
      id: string;
      dataUrl: string;
      width: number;
      height: number;
      timestamp: number;
    };
