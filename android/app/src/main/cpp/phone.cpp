#include <jni.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <string>
#include <vector>
#include "llama.h"

namespace {
std::atomic<jlong> stopped{0};
bool interrupted(void *id) { return stopped.load() == *static_cast<jlong *>(id); }
struct Backend {
    Backend() { llama_backend_init(); }
    ~Backend() { llama_backend_free(); }
};
}

extern "C" JNIEXPORT void JNICALL
Java_app_companiondesk_assistant_PhoneAI_interrupt(JNIEnv *, jclass, jlong turn) {
    stopped.store(turn);
}

// One bounded CPU session per turn. No model, prompt or KV cache stays resident at idle.
extern "C" JNIEXPORT jint JNICALL
Java_app_companiondesk_assistant_PhoneAI_generate(JNIEnv *env, jobject self, jlong turn,
                                                   jstring file, jbyteArray input) try {
    static Backend backend;
    if (interrupted(&turn)) return 1;
    auto path = env->GetStringUTFChars(file, nullptr);
    if (!path) return -1;
    auto params = llama_model_default_params();
    params.n_gpu_layers = 0;
    std::unique_ptr<llama_model, decltype(&llama_model_free)> model(
        llama_model_load_from_file(path, params), llama_model_free);
    env->ReleaseStringUTFChars(file, path);
    if (!model) return -1;
    const auto vocab = llama_model_get_vocab(model.get());
    std::string text(env->GetArrayLength(input), '\0');
    env->GetByteArrayRegion(input, 0, text.size(), reinterpret_cast<jbyte *>(text.data()));
    std::vector<llama_token> tokens(1728);
    int count = llama_tokenize(vocab, text.data(), text.size(), tokens.data(), tokens.size(), false, true);
    if (count < 1) return -2;
    auto settings = llama_context_default_params();
    settings.n_ctx = 2048;
    settings.n_batch = 256;
    settings.n_ubatch = 128;
    settings.n_threads = settings.n_threads_batch = 3;
    std::unique_ptr<llama_context, decltype(&llama_free)> ctx(
        llama_init_from_model(model.get(), settings), llama_free);
    if (!ctx) return -1;
    llama_set_abort_callback(ctx.get(), interrupted, &turn);
    for (int start = 0; start < count; start += 256) {
        auto batch = llama_batch_get_one(tokens.data() + start, std::min(256, count-start));
        if (interrupted(&turn) || llama_decode(ctx.get(), batch)) return interrupted(&turn) ? 1 : -1;
    }
    std::unique_ptr<llama_sampler, decltype(&llama_sampler_free)> sampler(
        llama_sampler_init_greedy(), llama_sampler_free);
    auto emit = env->GetMethodID(env->GetObjectClass(self), "piece", "([B)V");
    if (!emit || !sampler) return -1;
    for (int n = 0; n < 320; ++n) {
        if (interrupted(&turn)) return 1;
        auto token = llama_sampler_sample(sampler.get(), ctx.get(), -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        char buf[512];
        int len = llama_token_to_piece(vocab, token, buf, sizeof(buf), 0, false);
        if (len < 0) return -1;
        auto bytes = env->NewByteArray(len);
        if (!bytes) return -1;
        env->SetByteArrayRegion(bytes, 0, len, reinterpret_cast<jbyte *>(buf));
        env->CallVoidMethod(self, emit, bytes);
        env->DeleteLocalRef(bytes);
        if (env->ExceptionCheck()) return -1;
        if (llama_decode(ctx.get(), llama_batch_get_one(&token, 1))) return interrupted(&turn) ? 1 : -1;
    }
    return 0;
} catch (...) { return -1; }
