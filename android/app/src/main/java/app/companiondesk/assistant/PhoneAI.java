package app.companiondesk.assistant;

import android.os.Build;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "PhoneAI")
public final class PhoneAI extends Plugin {
    private static final String SOURCE = "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf";
    private static final String SHA = "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db";
    private static final AtomicLong sequence = new AtomicLong();
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile long active, cancelled;
    private volatile String request = "";
    private volatile boolean closed;
    private boolean supported;
    private File model;
    private ByteArrayOutputStream output;
    private int sent;

    private native int generate(long id, String path, byte[] prompt);
    private static native void interrupt(long id);

    @Override public void load() {
        model = new File(getContext().getNoBackupFilesDir(), "qwen-" + SHA + ".gguf");
        if (Build.VERSION.SDK_INT >= 23) {
            try { System.loadLibrary("phone"); supported = true; }
            catch (UnsatisfiedLinkError unavailable) { supported = false; }
        }
    }

    @PluginMethod public void status(PluginCall call) {
        JSObject state = new JSObject();
        state.put("supported", supported);
        state.put("ready", supported && model.isFile());
        state.put("busy", active != 0);
        state.put("installing", "install".equals(request));
        call.resolve(state);
    }

    private synchronized long begin(PluginCall call, String name) {
        if (!supported || closed || active != 0) {
            call.reject(active != 0 ? "Phone AI is busy" : "Unsupported CPU");
            return 0;
        }
        request = name;
        active = sequence.incrementAndGet();
        return active;
    }
    private synchronized void finish() { active = 0; request = ""; }
    private boolean stopped(long id) { return cancelled == id || closed; }
    private synchronized void stop() {
        if (active != 0) { cancelled = active; interrupt(active); }
    }
    @PluginMethod public synchronized void cancel(PluginCall call) {
        if (request.equals(call.getString("id", ""))) stop();
        call.resolve();
    }
    @PluginMethod public synchronized void remove(PluginCall call) {
        if (active != 0 || (model.exists() && !model.delete())) call.reject("Cannot remove the active model");
        else call.resolve();
    }

    @PluginMethod public void install(PluginCall call) {
        if (model.exists()) { status(call); return; }
        if (model.getParentFile().getUsableSpace() < 580000000) { call.reject("Free at least 580 MB first"); return; }
        long id = begin(call, "install");
        if (id == 0) return;
        worker.execute(() -> {
            File tmp = new File(model.getParentFile(), "weights-" + id + ".part");
            HttpsURLConnection remote = null;
            String error = null;
            try {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                remote = (HttpsURLConnection) new URL(SOURCE).openConnection();
                remote.setConnectTimeout(20000);
                remote.setReadTimeout(30000);
                remote.setRequestProperty("Accept-Encoding", "identity");
                if (remote.getResponseCode() != 200 || !"https".equals(remote.getURL().getProtocol()))
                    throw new java.io.IOException("download failed");
                long size = 0, last = 0;
                try (InputStream in = remote.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while (!stopped(id) && (n = in.read(buf)) != -1) {
                        size += n;
                        if (size > 530000000) throw new java.io.IOException();
                        digest.update(buf, 0, n);
                        out.write(buf, 0, n);
                        if (SystemClock.elapsedRealtime() - last > 350) {
                            JSObject event = new JSObject();
                            event.put("mb", size / 1000000);
                            notifyListeners("progress", event);
                            last = SystemClock.elapsedRealtime();
                        }
                    }
                    out.getFD().sync();
                }
                String actual = new java.math.BigInteger(1, digest.digest()).toString(16);
                synchronized (this) {
                    if (stopped(id) || !SHA.equals(actual) || !tmp.renameTo(model)) throw new java.io.IOException();
                }
            } catch (Exception e) {
                error = stopped(id) ? "Download cancelled" : "Download failed or did not pass verification. Try again on Wi-Fi.";
            } finally {
                if (remote != null) remote.disconnect();
                tmp.delete();
                finish();
            }
            if (error == null) status(call); else call.reject(error);
        });
    }

    // JNI tokens may split a UTF-8 character. Hold incomplete suffixes until the next piece.
    @SuppressWarnings("unused") private void piece(byte[] bytes) {
        if (stopped(active)) return;
        output.write(bytes, 0, bytes.length);
        String text = new String(output.toByteArray(), StandardCharsets.UTF_8);
        if (text.endsWith("\uFFFD") || text.length() <= sent) return;
        JSObject event = new JSObject();
        event.put("request_id", request);
        event.put("piece", text.substring(sent));
        sent = text.length();
        notifyListeners("token", event);
    }
    @PluginMethod public void ask(PluginCall call) {
        String prompt = call.getString("prompt", "");
        String requestId = call.getString("id", "");
        if (!model.isFile()) { call.reject("Download the phone model in About me first"); return; }
        if (prompt.isEmpty() || prompt.length() > 18000 || requestId.isEmpty() || requestId.equals("install")) {
            call.reject("Invalid local request"); return;
        }
        long id = begin(call, requestId);
        if (id == 0) return;
        worker.execute(() -> {
            output = new ByteArrayOutputStream();
            sent = 0;
            String answer = "", error = null;
            try {
                int result = generate(id, model.getAbsolutePath(), prompt.getBytes(StandardCharsets.UTF_8));
                answer = new String(output.toByteArray(), StandardCharsets.UTF_8).trim();
                if (stopped(id)) error = "Cancelled";
                else if (result == -2) error = "Context too long. Shorten your question or start a new chat.";
                else if (result != 0 || answer.isEmpty()) error = "Local model could not answer. Try a shorter question.";
            } catch (RuntimeException | LinkageError e) {
                error = "Phone AI could not start";
            } finally { output = null; finish(); }
            if (error == null) {
                JSObject result = new JSObject();
                result.put("answer", answer);
                call.resolve(result);
            } else call.reject(error);
        });
    }
    @Override protected void handleOnDestroy() { closed = true; stop(); worker.shutdown(); }
}
