package app.companiondesk.assistant;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.speech.*;
import android.speech.tts.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.util.*;

@CapacitorPlugin(name = "PhoneControls", permissions = {
    @Permission(alias = "mic", strings = {android.Manifest.permission.RECORD_AUDIO}),
    @Permission(alias = "notifications", strings = {android.Manifest.permission.POST_NOTIFICATIONS})
})
public final class PhoneControls extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private PluginCall listening, reading;
    private TextToSpeech tts;
    private boolean resumed;
    private final Runnable timeout = () -> finishListening(null);

    @PluginMethod public void state(PluginCall call) {
        main.post(() -> {
            JSObject s = new JSObject();
            s.put("overlay", Build.VERSION.SDK_INT >= 26 && Settings.canDrawOverlays(getContext()));
            s.put("floating", FloatingCompanion.running);
            s.put("supported", Build.VERSION.SDK_INT >= 26);
            s.put("recognition", Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext()));
            s.put("reminder", DailyReminder.time(getContext()));
            call.resolve(s);
        });
    }
    @PluginMethod public void permission(PluginCall call) {
        main.post(() -> {
            if (!resumed || Build.VERSION.SDK_INT < 26) { call.reject("Open CompanionDesk first"); return; }
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName())));
                call.resolve();
            } catch (RuntimeException e) { call.reject("Open Android Settings and allow display over other apps"); }
        });
    }
    @PluginMethod public void floating(PluginCall call) {
        main.post(() -> {
            Context ctx = getContext();
            Intent service = new Intent(ctx, FloatingCompanion.class);
            if (!call.getBoolean("enabled", false)) {
                ctx.stopService(service);
                call.resolve();
                return;
            }
            if (!resumed || Build.VERSION.SDK_INT < 26 || !Settings.canDrawOverlays(ctx)) {
                call.reject("Allow display over other apps first"); return;
            }
            if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "afterNotifications"); return;
            }
            try {
                ctx.startForegroundService(service.putExtra("pack", call.getString("pack", "pip")));
                call.resolve();
            } catch (RuntimeException denied) { call.reject("Android could not start the floating character"); }
        });
    }
    @PermissionCallback private void afterNotifications(PluginCall call) {
        if (getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("Notifications were declined. The feature remains off."); return;
        }
        if (call.hasOption("time")) reminder(call); else floating(call);
    }
    @PluginMethod public void reminder(PluginCall call) {
        String time = call.getString("time", "");
        if (!time.isEmpty() && !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) { call.reject("Pick a time"); return; }
        if (!time.isEmpty() && Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "afterNotifications"); return;
        }
        DailyReminder.set(getContext(), time);
        call.resolve();
    }
    @PluginMethod public void listen(PluginCall call) {
        main.post(() -> {
            if (!resumed || Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) {
                call.reject("On-device dictation is unavailable"); return;
            }
            if (getPermissionState("mic") != PermissionState.GRANTED) {
                requestPermissionForAlias("mic", call, "afterMic"); return;
            }
            stopVoice();
            listening = call;
            try {
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new RecognitionListener() {
                    public void onResults(Bundle results) {
                        ArrayList<String> text = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (listening == call) finishListening(text == null || text.isEmpty() ? null : text.get(0));
                    }
                    public void onError(int error) { if (listening == call) finishListening(null); }
                    public void onReadyForSpeech(Bundle b) {}
                    public void onBeginningOfSpeech() {}
                    public void onEndOfSpeech() {}
                    public void onRmsChanged(float rms) {}
                    public void onBufferReceived(byte[] bytes) {}
                    public void onPartialResults(Bundle b) {}
                    public void onEvent(int event, Bundle b) {}
                });
                main.postDelayed(timeout, 20000);
                recognizer.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true));
            } catch (RuntimeException error) { finishListening(null); }
        });
    }
    @PermissionCallback private void afterMic(PluginCall call) {
        if (getPermissionState("mic") == PermissionState.GRANTED) listen(call);
        else call.reject("Microphone access was declined");
    }
    private void finishListening(String text) {
        main.removeCallbacks(timeout);
        PluginCall call = listening;
        listening = null;
        if (recognizer != null) { recognizer.cancel(); recognizer.destroy(); recognizer = null; }
        if (call == null) return;
        if (text == null) call.reject("No offline transcript. Check your installed speech language.");
        else { JSObject r = new JSObject(); r.put("text", text); call.resolve(r); }
    }
    @PluginMethod public void speak(PluginCall call) {
        main.post(() -> {
            if (!resumed) { call.reject("App paused"); return; }
            stopVoice();
            reading = call;
            main.postAtTime(() -> finishReading(call, false), call, SystemClock.uptimeMillis() + 180000);
            try {
                tts = new TextToSpeech(getContext(), status -> main.post(() -> {
                    if (reading != call) return;
                    if (status != TextToSpeech.SUCCESS) { finishReading(call, false); return; }
                    try {
                        String lang = Locale.getDefault().getLanguage();
                        List<Voice> choices = new ArrayList<>();
                        for (Voice voice : tts.getVoices()) {
                            if (!voice.isNetworkConnectionRequired() && voice.getLocale().getLanguage().equals(lang)
                                && !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) choices.add(voice);
                        }
                        Collections.sort(choices, (a,b) -> a.getName().compareTo(b.getName()));
                        boolean kai = "kai".equals(call.getString("pack"));
                        if (choices.isEmpty() || tts.setVoice(choices.get(kai && choices.size()>1 ? 1 : 0)) != TextToSpeech.SUCCESS) {
                            finishReading(call, false); return;
                        }
                        tts.setPitch(kai ? .88f : 1.13f);
                        tts.setSpeechRate(kai ? .95f : 1.04f);
                        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            public void onStart(String id) { notifyListeners("speaking", new JSObject()); }
                            public void onDone(String id) { main.post(() -> finishReading(call, true)); }
                            public void onError(String id) { main.post(() -> finishReading(call, false)); }
                        });
                        if (tts.speak(call.getString("text",""), TextToSpeech.QUEUE_FLUSH, null, "reply") != TextToSpeech.SUCCESS)
                            finishReading(call, false);
                    } catch (RuntimeException e) { finishReading(call, false); }
                }));
            } catch (RuntimeException e) { finishReading(call, false); }
        });
    }
    private void finishReading(PluginCall call, boolean success) {
        if (reading != call) return;
        reading = null;
        main.removeCallbacksAndMessages(call);
        if (tts != null) { tts.stop(); tts.shutdown(); tts = null; }
        if (success) call.resolve(); else call.reject("Install an offline voice for the phone language");
    }
    private void stopVoice() {
        finishListening(null);
        if (reading != null) finishReading(reading, true);
    }
    @PluginMethod public void stop(PluginCall call) { main.post(() -> { stopVoice(); call.resolve(); }); }
    @Override protected void handleOnNewIntent(Intent i) {
        if ("app.companiondesk.ASK".equals(i.getAction())) notifyListeners("openAsk", new JSObject());
    }
    @Override protected void handleOnResume() { resumed = true; FloatingCompanion.foreground(true); }
    @Override protected void handleOnPause() { resumed = false; stopVoice(); }
    @Override protected void handleOnStop() { FloatingCompanion.foreground(false); }
    @Override protected void handleOnDestroy() { stopVoice(); main.removeCallbacksAndMessages(null); }
}
