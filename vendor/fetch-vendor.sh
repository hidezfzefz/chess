#!/usr/bin/env bash
# Downloads the two chess engines into vendor/ and checks every SHA-256.
#
#   vendor/lc0/       Lc0 (Maia 1900 network, browser PUCT engine, ONNX Runtime Web
#                     CPU and GPU/WebGPU builds)
#   vendor/stockfish/ Stockfish 19 lite single (npm package stockfish@19.0.2)
#
# Run from any folder:  bash vendor/fetch-vendor.sh
# Files that are already there with the right hash are left alone.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LC0_BASE="https://raw.githubusercontent.com/BD-Chess/mdlxdcc-ai8-lab/lab/bootstrap-r1/public/chess/engines/lc0/v0.32.1-maia1900-r8"
SF_BASE="https://unpkg.com/stockfish@19.0.2"
LC0_MANIFEST_SHA="06541e788b67c41fea807b23068a73f309bcc5e20811a1d7b4bcb58867e8920a"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "1/3 Lc0 (Maia 1900, about 19 MB)"
curl -fsSL --retry 3 "$LC0_BASE/manifest.json" -o "$TMP/manifest.json"
echo "$LC0_MANIFEST_SHA  $TMP/manifest.json" | sha256sum -c -
mkdir -p "$ROOT/vendor/lc0" "$ROOT/vendor/stockfish"
cp "$TMP/manifest.json" "$ROOT/vendor/lc0/manifest.json"
python3 - "$TMP/manifest.json" "$ROOT/vendor/lc0" "$LC0_BASE" <<'PY'
import hashlib, json, os, subprocess, sys

manifest, dest, base = sys.argv[1:4]
hashes = {f["path"]: f["sha256"] for f in json.load(open(manifest))["files"]}
# adapter.mjs, search.mjs and worker.mjs are not downloaded: this repository
# keeps its own copies (GPU support in worker.mjs, provider in adapter.mjs and
# search.mjs). They are already in vendor/lc0/ after a git clone.
want = [
    "CHESS-LICENSE.txt", "GPL-3.0.txt", "MAIA-LICENSE.txt", "README.md",
    "chess.mjs", "encoder.mjs", "maia-1900.onnx",
    "neural.mjs", "policy-map.mjs",
    "runtime/ORT-LICENSE.txt", "runtime/ort-wasm-simd-threaded.mjs",
    "runtime/ort-wasm-simd-threaded.wasm", "runtime/ort.wasm.min.mjs",
    "source/maia-1900.pb.gz", "source/native-raw-output.patch",
    "source/native-reference.py", "source/verify.mjs",
    "source/0x88/chess/board.ts", "source/0x88/chess/drawRules.ts",
    "source/0x88/lc0/encoder112.ts", "source/0x88/lc0/generatedPolicyMap.ts",
]

def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()

for rel in want:
    out = os.path.join(dest, rel)
    if os.path.exists(out) and sha(out) == hashes[rel]:
        continue
    os.makedirs(os.path.dirname(out), exist_ok=True)
    print("  get", rel)
    subprocess.check_call(["curl", "-fsSL", "--retry", "3", base + "/" + rel, "-o", out])
    if sha(out) != hashes[rel]:
        sys.exit("SHA-256 mismatch: " + rel)
print("  all Lc0 files match the manifest")
PY

fetch() {
  local url="$1" out="$2" sum="$3"
  if [ ! -f "$out" ] || ! echo "$sum  $out" | sha256sum -c - > /dev/null 2>&1; then
    echo "  get $(basename "$out")"
    curl -fsSL --retry 3 "$url" -o "$out"
  fi
  echo "$sum  $out" | sha256sum -c -
}

# GPU (WebGPU) runtime for Lc0. These ONNX Runtime Web 1.31.1 files are not in
# the Lc0 manifest above (1.24.1); their SHA-256 hashes are pinned here.
echo "2/3 ONNX Runtime Web GPU runtime (about 27 MB, used when a phone GPU is found)"
ORT_GPU_BASE="https://unpkg.com/onnxruntime-web@1.31.1/dist"
fetch "$ORT_GPU_BASE/ort.webgpu.min.mjs" \
  "$ROOT/vendor/lc0/runtime/ort.webgpu.min.mjs" \
  "329cd956772397a1aedd668e911195d39afefb182f6fc14aafa4f08ac8d8f379"
fetch "$ORT_GPU_BASE/ort-wasm-simd-threaded.asyncify.mjs" \
  "$ROOT/vendor/lc0/runtime/ort-wasm-simd-threaded.asyncify.mjs" \
  "59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302"
fetch "$ORT_GPU_BASE/ort-wasm-simd-threaded.asyncify.wasm" \
  "$ROOT/vendor/lc0/runtime/ort-wasm-simd-threaded.asyncify.wasm" \
  "ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec"

echo "3/3 Stockfish 19 lite single"
fetch "$SF_BASE/bin/stockfish-19-lite-single.js" \
  "$ROOT/vendor/stockfish/stockfish-19-lite-single.js" \
  "2ecba87750dc4dbd47085c1975610980f0cedba87ebab2e47a91f43ba5c3404c"
fetch "$SF_BASE/bin/stockfish-19-lite-single.wasm" \
  "$ROOT/vendor/stockfish/stockfish-19-lite-single.wasm" \
  "ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de"
fetch "$SF_BASE/Copying.txt" \
  "$ROOT/vendor/stockfish/COPYING.txt" \
  "0b383d5a63da644f628d99c33976ea6487ed89aaa59f0b3257992deac1171e6b"

echo "Done: engines are in vendor/"
