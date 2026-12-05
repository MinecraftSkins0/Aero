package com.aerosnap.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public class OverlayService extends Service {
    public static final String ACTION_GRAB = "com.aerosnap.ACTION_GRAB";
    private static final String CHANNEL_ID = "aerosnap_overlay_channel";
    private static final int NOTIF_ID = 1042;

    private WindowManager windowManager;
    private LinearLayout bubbleContainer;
    private WindowManager.LayoutParams params;

    private void startForegroundBubbleNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "AeroSnap Floating Bubble",
                    NotificationManager.IMPORTANCE_LOW
            );
            nm.createNotificationChannel(channel);
        }

        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = launchIntent != null
                ? PendingIntent.getActivity(this, 0, launchIntent, flags)
                : null;

        Notification.Builder builder = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        builder.setContentTitle("AeroSnap Active")
                .setContentText("Floating Aero & GRAB bubble active across apps")
                .setSmallIcon(android.R.drawable.ic_menu_camera)
                .setOngoing(true);

        if (pendingIntent != null) {
            builder.setContentIntent(pendingIntent);
        }

        startForeground(NOTIF_ID, builder.build());
    }

    @Override
    public void onCreate() {
        super.onCreate();
        startForegroundBubbleNotification();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }
        if (bubbleContainer != null) {
            return;
        }

        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        float density = getResources().getDisplayMetrics().density;

        bubbleContainer = new LinearLayout(this);
        bubbleContainer.setOrientation(LinearLayout.HORIZONTAL);
        bubbleContainer.setGravity(Gravity.CENTER_VERTICAL);
        bubbleContainer.setPadding(
                (int) (12 * density),
                (int) (8 * density),
                (int) (12 * density),
                (int) (8 * density)
        );

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(28 * density);
        bg.setColor(Color.parseColor("#E6111827"));
        bg.setStroke((int) (2 * density), Color.parseColor("#10B981"));
        bubbleContainer.setBackground(bg);

        TextView appBtn = new TextView(this);
        appBtn.setText("Aero");
        appBtn.setTextColor(Color.parseColor("#E5E7EB"));
        appBtn.setTextSize(12f);
        appBtn.setPadding(0, 0, (int) (10 * density), 0);

        TextView grabBtn = new TextView(this);
        grabBtn.setText("GRAB");
        grabBtn.setTextColor(Color.parseColor("#052E16"));
        grabBtn.setTextSize(12f);
        grabBtn.setPadding(
                (int) (10 * density),
                (int) (4 * density),
                (int) (10 * density),
                (int) (4 * density)
        );
        GradientDrawable grabBg = new GradientDrawable();
        grabBg.setCornerRadius(16 * density);
        grabBg.setColor(Color.parseColor("#10B981"));
        grabBtn.setBackground(grabBg);

        bubbleContainer.addView(appBtn);
        bubbleContainer.addView(grabBtn);

        int layoutFlag = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                layoutFlag,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = 24;
        params.y = 260;

        View.OnTouchListener dragOrTap = new View.OnTouchListener() {
            private int initialX, initialY;
            private float initialTouchX, initialTouchY;
            private boolean moved = false;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initialX = params.x;
                        initialY = params.y;
                        initialTouchX = event.getRawX();
                        initialTouchY = event.getRawY();
                        moved = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int dx = (int) (event.getRawX() - initialTouchX);
                        int dy = (int) (event.getRawY() - initialTouchY);
                        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
                        params.x = initialX + dx;
                        params.y = initialY + dy;
                        if (windowManager != null && bubbleContainer != null) {
                            windowManager.updateViewLayout(bubbleContainer, params);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!moved) {
                            if (v == grabBtn) {
                                Toast.makeText(OverlayService.this, "AeroSnap: Grabbing...", Toast.LENGTH_SHORT).show();
                                Intent grabIntent = new Intent(ACTION_GRAB);
                                grabIntent.setPackage(getPackageName());
                                sendBroadcast(grabIntent);
                            } else {
                                Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
                                if (launchIntent != null) {
                                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                                    startActivity(launchIntent);
                                }
                            }
                        }
                        return true;
                }
                return false;
            }
        };

        appBtn.setOnTouchListener(dragOrTap);
        grabBtn.setOnTouchListener(dragOrTap);
        bubbleContainer.setOnTouchListener(dragOrTap);

        windowManager.addView(bubbleContainer, params);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForegroundBubbleNotification();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        Intent restartIntent = new Intent(getApplicationContext(), OverlayService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(restartIntent);
        } else {
            startService(restartIntent);
        }
    }

    @Override
    public void onDestroy() {
        if (bubbleContainer != null && windowManager != null) {
            try {
                windowManager.removeView(bubbleContainer);
            } catch (Exception ignored) {}
            bubbleContainer = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
