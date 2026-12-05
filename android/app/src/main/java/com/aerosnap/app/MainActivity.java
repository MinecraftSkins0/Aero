package com.aerosnap.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private BroadcastReceiver grabReceiver;

    private void notifyWebGrab() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() -> {
                String js = "window.dispatchEvent(new CustomEvent('aerosnap:native-grab'));"
                          + "window.postMessage({ type: 'AEROSNAP_NATIVE_GRAB' }, '*');";
                getBridge().getWebView().evaluateJavascript(js, null);
            });
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        grabReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (OverlayService.ACTION_GRAB.equals(intent.getAction())) {
                    notifyWebGrab();
                }
            }
        };
        IntentFilter filter = new IntentFilter(OverlayService.ACTION_GRAB);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(grabReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(grabReceiver, filter);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)) {
            Intent intent = new Intent(this, OverlayService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        }
    }

    @Override
    public void onDestroy() {
        if (grabReceiver != null) {
            try {
                unregisterReceiver(grabReceiver);
            } catch (Exception ignored) {}
            grabReceiver = null;
        }
        super.onDestroy();
    }
}
