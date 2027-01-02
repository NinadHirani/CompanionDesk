#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../android/app"
ndk="$ANDROID_HOME/ndk/28.2.13676358"
cmake="$ANDROID_HOME/cmake/3.22.1/bin/cmake"
export PATH="$(dirname "$cmake"):$PATH"
rev=74d4f5b041ad837153b0e90fc864b8290e01d8d5
src="$PWD/build/llama-$rev"
if [[ ! -d "$src" ]]; then
  git clone --quiet --branch b5046 --depth 1 https://github.com/ggml-org/llama.cpp.git "$src"
fi
test "$(git -C "$src" rev-parse HEAD)" = "$rev"
for abi in arm64-v8a x86_64; do
  out="$PWD/build/phone-libs/$abi"
  dir="$PWD/build/native-$abi"
  "$cmake" -G Ninja -S src/main/cpp -B "$dir" \
    -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-23 -DANDROID_STL=c++_static \
    -DCMAKE_BUILD_TYPE=Release -DLLAMA_SOURCE="$src"
  "$cmake" --build "$dir" --target phone --parallel 3
  mkdir -p "$out"
  cp "$dir/libphone.so" "$out/"
done
