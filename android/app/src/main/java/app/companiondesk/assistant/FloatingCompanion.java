package app.companiondesk.assistant;

import android.app.*;
import android.content.*;
import android.content.res.Configuration;
import android.graphics.*;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.ImageView;
import androidx.core.app.NotificationCompat;
import java.io.InputStream;

/** A single user-started, non-focusable window. Never reads the apps below it. */
public final class FloatingCompanion extends Service {
    private static final String CHANNEL = "floating_companion";
    private static final int ID = 4201;
    static boolean foreground, running;
    private static FloatingCompanion instance;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WindowManager windows;
    private WindowManager.LayoutParams layout;
    private ImageView view;
    private Bitmap open, blink;
    private boolean attached, dragging, pressed;
    private int maxX, maxY;
    private long nextBlink;
    private final Runnable hold = () -> { if (pressed && !dragging) stopSelf(); };
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!Settings.canDrawOverlays(FloatingCompanion.this)) { stopSelf(); return; }
            if (!visible()) { detach(); return; }
            if (!attached) return;
            long now = SystemClock.uptimeMillis();
            boolean reduced = Settings.Global.getFloat(getContentResolver(),
                    Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0;
            if (!reduced && now >= nextBlink) {
                view.setImageBitmap(blink);
                nextBlink = now + 3500 + now % 2100;
                ui.postDelayed(this, 130);
            } else {
                view.setImageBitmap(open);
                ui.postDelayed(this, reduced ? 4000 : Math.max(200, nextBlink - now));
            }
        }
    };
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) detach(); else sync();
        }
    };
    static void foreground(boolean value) {
        foreground = value;
        if (instance != null) instance.sync();
    }
    private boolean visible() {
        return !foreground && getSystemService(KeyguardManager.class) != null
            && !getSystemService(KeyguardManager.class).isKeyguardLocked()
            && getSystemService(PowerManager.class).isInteractive();
    }
    @Override public void onCreate() {
        super.onCreate();
        instance = this;
        windows = (WindowManager)getSystemService(WINDOW_SERVICE);
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(screen, filter);
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || "stop".equals(intent.getAction()) || Build.VERSION.SDK_INT < 26
                || !Settings.canDrawOverlays(this)) { stopSelf(); return START_NOT_STICKY; }
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Floating companion", NotificationManager.IMPORTANCE_LOW));
            PendingIntent stop = PendingIntent.getService(this, ID, new Intent(this, FloatingCompanion.class)
                .setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
            PendingIntent launch = PendingIntent.getActivity(this, ID, openApp(), PendingIntent.FLAG_IMMUTABLE);
            Notification note = new NotificationCompat.Builder(this, CHANNEL)
                .setContentTitle("CompanionDesk is floating")
                .setContentText("Tap to chat. Hold the character to stop.")
                .setOngoing(true).setSilent(true).setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(launch).addAction(0, "Stop", stop).build();
            startForeground(ID, note);
            detach();
            String pack = intent.getStringExtra("pack");
            boolean kai = "kai".equals(pack);
            int h = dp(94);
            if (kai || "rin".equals(pack)) {
                try (InputStream stream = getAssets().open("public/cast/" + (kai ? "kai" : "rin") + ".webp")) {
                    Bitmap sheet = BitmapFactory.decodeStream(stream);
                    open = crop(sheet, kai ? 52 : 40, kai ? 3 : 12, kai ? 206 : 257, h);
                    blink = crop(sheet, kai ? 365 : 347, kai ? 3 : 12, kai ? 211 : 256, h);
                    sheet.recycle();
                }
            } else {
                try (InputStream stream = getAssets().open("public/vendor/companion-icon.png")) {
                    open = blink = Bitmap.createScaledBitmap(BitmapFactory.decodeStream(stream), dp(58), dp(58), true);
                }
            }
            view = new ImageView(this);
            view.setContentDescription("Open CompanionDesk");
            view.setImageBitmap(open);
            view.setOnClickListener(v -> startActivity(openApp()));
            view.setOnTouchListener(this::touch);
            layout = new WindowManager.LayoutParams(open.getWidth(), open.getHeight(),
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
            layout.gravity = Gravity.TOP | Gravity.LEFT;
            layout.setTitle("CompanionDesk character");
            nextBlink = SystemClock.uptimeMillis() + 3200;
            running = true;
            sync();
        } catch (Exception failed) { stopSelf(); }
        return START_NOT_STICKY;
    }
    private Intent openApp() {
        return new Intent(this, MainActivity.class).setAction("app.companiondesk.ASK")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }
    private Bitmap crop(Bitmap sheet, int x, int y, int w, int height) {
        return Bitmap.createScaledBitmap(Bitmap.createBitmap(sheet, x, y, w, 390), w * height / 390, height, true);
    }
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    private void bounds() {
        Point size = new Point();
        windows.getDefaultDisplay().getSize(size);
        maxX = Math.max(0, size.x - layout.width);
        maxY = Math.max(0, size.y - layout.height - dp(40));
        SharedPreferences prefs = getSharedPreferences("floating", MODE_PRIVATE);
        layout.x = prefs.getBoolean("right", true) ? maxX : 0;
        layout.y = Math.round(maxY * prefs.getFloat("y", .68f));
    }
    private float downX, downY;
    private int x, y;
    private boolean touch(View v, MotionEvent event) {
        float dx = event.getRawX() - downX, dy = event.getRawY() - downY;
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                x = layout.x; y = layout.y;
                downX = event.getRawX(); downY = event.getRawY();
                dragging = false; pressed = true;
                ui.postDelayed(hold, 800);
                break;
            case MotionEvent.ACTION_MOVE:
                if (Math.hypot(dx, dy) > dp(6)) dragging = true;
                if (dragging && attached) {
                    layout.x = Math.max(0, Math.min(maxX, Math.round(x + dx)));
                    layout.y = Math.max(0, Math.min(maxY, Math.round(y + dy)));
                    move();
                }
                break;
            case MotionEvent.ACTION_CANCEL:
            case MotionEvent.ACTION_UP:
                pressed = false;
                ui.removeCallbacks(hold);
                if (dragging) {
                    layout.x = layout.x > maxX / 2 ? maxX : 0;
                    getSharedPreferences("floating", MODE_PRIVATE).edit()
                        .putBoolean("right", layout.x == maxX).putFloat("y", layout.y / (float)Math.max(1, maxY)).apply();
                    move();
                } else if (event.getActionMasked() == MotionEvent.ACTION_UP) v.performClick();
                break;
        }
        return true;
    }
    private void move() {
        try { if (attached) windows.updateViewLayout(view, layout); }
        catch (RuntimeException denied) { stopSelf(); }
    }
    private void sync() {
        if (view == null || !running) return;
        if (!Settings.canDrawOverlays(this)) { stopSelf(); return; }
        if (!visible()) { detach(); return; }
        if (attached) return;
        bounds();
        try { windows.addView(view, layout); attached = true; ui.post(tick); }
        catch (RuntimeException denied) { stopSelf(); }
    }
    private void detach() {
        ui.removeCallbacksAndMessages(null);
        pressed = dragging = false;
        if (attached) {
            try { windows.removeViewImmediate(view); } catch (IllegalArgumentException ignored) {}
            attached = false;
        }
    }
    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        if (attached) { bounds(); move(); }
    }
    @Override public void onDestroy() {
        running = false;
        instance = null;
        detach();
        unregisterReceiver(screen);
        stopForeground(true);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
