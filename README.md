# Chess

A chess game for the browser and for Android phones.

- Play against **Stockfish 19**, **Lc0** (Maia 1900 network), or two players on one board.
- Pick your colour and the strength.
- Review a Chess.com game: paste the PGN, pick the engine (Stockfish 19 or Lc0) and your colour. You get an accuracy score, an evaluation graph, a mistake list and best-move arrows.
- The look follows the Convio style: black ground, warm white type, glass cards and pill buttons.

## Play on a phone

1. Open the [Releases](../../releases) page and download `chess-phone.apk` from the latest release (the build workflow attaches it on every push).
2. On the phone, allow the browser to install unknown apps.
3. Open the downloaded file and install it. The app is called **Chess**. It needs Android 8 or newer.

The Android app is a small Kotlin shell. It serves the bundled game files on `127.0.0.1` and shows them in a full-screen WebView. The chess rules and both engines are the same JavaScript and WASM code as the web version.

### GPU use

Lc0 runs on the phone GPU (WebGPU) when the phone and its Android System WebView support it (Android 12 or newer, current WebView, Vulkan GPU). On load it checks the GPU answer against two fixed CPU answers. If they differ, or when there is no GPU, Lc0 uses the CPU instead. The note under the board shows `Lc0 is ready (GPU)` or `Lc0 is ready (CPU)`. Stockfish 19 has no GPU version and always runs on the CPU.

## Play in a browser

The game is plain HTML, CSS and JavaScript with no build step:

```sh
python3 -m http.server 3000
```

Then open <http://localhost:3000/>.

## Build the APK yourself

You need JDK 17, the Kotlin compiler (2.0.21 is known to work) and the Android SDK (platform 34 and build-tools 34.0.0, or newer). The engines are not stored in this repository; get them first (the script checks every SHA-256):

```sh
bash vendor/fetch-vendor.sh
JAVA_HOME=/path/to/jdk KOTLIN_HOME=/path/to/kotlinc ANDROID_HOME=/path/to/sdk bash android/build.sh
```

The signed debug APK is written to `files/chess-phone.apk`. The build needs no Gradle.

## Tests

```sh
node test-engine.js   # rules, FEN, SAN, game status
node test-review.js   # PGN parsing, accuracy score, Lc0 scores to centipawns
```

## Layout

| Path | What it is |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The page, the style and the game logic |
| `engine.js`, `review.js` | Chess rules and review helpers (no DOM) |
| `engine-client.js` | Wrapper around the Stockfish worker |
| `vendor/fetch-vendor.sh` | Downloads Stockfish 19 and Lc0 into `vendor/` |
| `android/` | Kotlin app shell, manifest, resources and `build.sh` |
| `.github/workflows/android.yml` | GitHub Actions: fetch engines, test, build APK, attach to release |

## Engines and licences

- Stockfish 19 lite single from npm `stockfish@19.0.2` (GPL-3.0). Licence text in `vendor/stockfish/COPYING.txt` after the fetch.
- Lc0 browser engine (Maia 1900 network, browser PUCT search, ONNX Runtime Web 1.24.1 for the CPU path) from [BD-Chess/mdlxdcc-ai8-lab](https://github.com/BD-Chess/mdlxdcc-ai8-lab), branch `lab/bootstrap-r1`. GPL-3.0-or-later; see the licence files in `vendor/lc0/` after the fetch.
- Lc0 GPU path: ONNX Runtime Web 1.31.1 from npm `onnxruntime-web@1.31.1` (MIT). Its WebGPU backend gives the same answers as the CPU path.
