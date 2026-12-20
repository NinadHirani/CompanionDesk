package app.companiondesk.assistant;

import android.app.ActivityManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "CompanionNative")
public class CompanionNativePlugin extends Plugin {
    private static final String CHANNEL_ID = "companiondesk_briefings";

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("model", Build.MODEL);
        ret.put("manufacturer", Build.MANUFACTURER);
        ret.put("sdkInt", Build.VERSION.SDK_INT);

        ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        if (am != null) {
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            ret.put("totalRamMb", Math.round(mi.totalMem / (1024.0 * 1024.0)));
        }

        boolean bioReady = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            BiometricManager bm = getContext().getSystemService(BiometricManager.class);
            if (bm != null) {
                bioReady = bm.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
            }
        }
        ret.put("biometricReady", bioReady);

        boolean notifGranted = true;
        if (Build.VERSION.SDK_INT >= 33) {
            notifGranted = ContextCompat.checkSelfPermission(
                getContext(),
                "android.permission.POST_NOTIFICATIONS"
            ) == PackageManager.PERMISSION_GRANTED;
        }
        ret.put("notificationsGranted", notifGranted);
        call.resolve(ret);
    }

    @PluginMethod
    public void promptBiometric(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("reason", "biometric_requires_api_28");
            call.resolve(fail);
            return;
        }

        String title = call.getString("title", "Unlock CompanionDesk");
        String subtitle = call.getString("reason", "Confirm your identity");

        getActivity().runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt.Builder(getContext())
                .setTitle(title)
                .setSubtitle(subtitle)
                .setNegativeButton("Cancel", getContext().getMainExecutor(), (dialog, which) -> {
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("reason", "biometric_cancelled");
                    call.resolve(res);
                })
                .build();

            prompt.authenticate(
                new CancellationSignal(),
                getContext().getMainExecutor(),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        JSObject res = new JSObject();
                        res.put("ok", true);
                        res.put("method", "android_biometric");
                        call.resolve(res);
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        JSObject res = new JSObject();
                        res.put("ok", false);
                        res.put("reason", "biometric_error");
                        call.resolve(res);
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        // Framework handles retry UI; wait for error/cancel or success.
                    }
                }
            );
        });
    }

    @PluginMethod
    public void notify(PluginCall call) {
        String title = call.getString("title", "CompanionDesk");
        String body = call.getString("body", "");
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(getContext(), "android.permission.POST_NOTIFICATIONS")
                != PackageManager.PERMISSION_GRANTED) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("reason", "notification_permission_denied");
            call.resolve(res);
            return;
        }

        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("reason", "notification_manager_unavailable");
            call.resolve(res);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "CompanionDesk Briefings",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            nm.createNotificationChannel(ch);
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(getContext(), CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true);

        int id = (int) (System.currentTimeMillis() & 0x7fffffff);
        nm.notify(id, builder.build());

        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("id", id);
        call.resolve(res);
    }
}
