#!/bin/sh
# Gets the two engines and the speech model at fixed versions, and refuses any file whose checksum differs.
set -eu
cd "$(dirname "$0")"
mkdir -p Vendor/cactus/ios-arm64 Vendor/cactus/ios-sim-arm64
get() { # url, file, sha256
  [ -f "$2" ] || curl -fsSL --retry 3 -o "$2" "$1"
  echo "$3  $2" | shasum -a 256 -c -
}
CACTUS=https://huggingface.co/Cactus-Compute/cactus/resolve/4e822c9036be2eb0e47ef556df32a818bb1572ef/releases/4.1.0
SHRUTI=https://huggingface.co/udgamlabs/shruti-telugu/resolve/a048972e06043f1f569c00e01f54481a88580436
get https://github.com/ggml-org/llama.cpp/releases/download/b13709/llama-b13709-xcframework.zip Vendor/llama.zip da62fb528d0291d7093b69b4e0a25684f53cc67ed810b09143d4af049c0c84aa
get "$CACTUS/ios-arm64/libcactus.a" Vendor/cactus/ios-arm64/libcactus.a c811cb28906088491b1af2d1ec8593dc2c00a225603c97f190ac31137ec5e47a
get "$CACTUS/ios-sim-arm64/libcactus.a" Vendor/cactus/ios-sim-arm64/libcactus.a 33877e12d6ea1a9eb909eb76cef0c3c7103abbc6a5e4caaace024c70e901980b
get "$CACTUS/ios-arm64/cactus.h" Vendor/cactus/cactus.h 9be7eb25b1d89180495d04a0d2c27053f282dac85add50cacc48d73302819d9d
get "$SHRUTI/shruti-telugu.cact" Vendor/shruti-telugu.cact 197166720f32163bc2102ebf9dc0374d51ec9928175649071da92d943cca0d9e
if [ ! -d Vendor/llama.xcframework ]; then
  rm -rf Vendor/unzipped && unzip -q Vendor/llama.zip -d Vendor/unzipped
  mv "$(find Vendor/unzipped -type d -name llama.xcframework | head -1)" Vendor/llama.xcframework
fi
{
  echo "Prasamsa uses: llama.cpp (MIT), Cactus engine and Shruti Telugu by Udgam Labs (Apache-2.0), Qwen3.5 2B (Apache-2.0)."
  echo; curl -fsSL --retry 3 "$SHRUTI/NOTICE"
  echo; curl -fsSL --retry 3 "$SHRUTI/LICENSE"
  echo; curl -fsSL --retry 3 https://raw.githubusercontent.com/ggml-org/llama.cpp/b13709/LICENSE
} > Vendor/NOTICES.txt
