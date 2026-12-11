# Air Strings

Play music in mid-air. Pinch with **both hands** to stretch a glowing string between your fingers, let go, and it stays on screen. Swipe a fingertip across it to pluck it. **Longer strings sound lower.** Make as many strings as you like and play them together.

Everything runs in your browser: webcam hand tracking with MediaPipe and sound from the Web Audio API. No backend, no build step, nothing is uploaded.

**Live demo:** https://itsaligadimi.github.io/air-strings/

Made by [Ali Ghadimi](https://instagram.com/alighadimi.log) - follow along on Instagram: **[@alighadimi.log](https://instagram.com/alighadimi.log)**

## Screenshot / GIF

![Air Strings screenshot](docs/screenshot.png)

<!-- TODO: add a screen-recording GIF here, e.g. docs/demo.gif -->

## How to play

| Gesture | What happens |
| --- | --- |
| Pinch thumb + index on **both** hands, pull apart | A string is drawn between your two pinch points |
| Release the pinch | The string stays |
| Swipe an open-hand fingertip across a string | Plucks it: it plays a note and visibly vibrates |
| Pinch with **one** hand on a string and hold ~1 second | Deletes that string (a red ring fills up) |
| `Z` / **Undo** | Remove the last string |
| `C` / **Clear** | Remove all strings |

No camera? You can still play with a mouse: drag to draw a string, move across it to pluck, double-click a string to delete it.

## Run locally

The webcam only works on `https://` pages or `localhost`, so serve the folder:

```bash
npx serve .
# or
python3 -m http.server 8080
```

Then open http://localhost:8080 (or whatever port is printed) and allow camera access.

## How it works

- `src/hands.js` - loads MediaPipe Tasks Vision `HandLandmarker` from a CDN (GPU delegate, CPU fallback), tracks two hands, and turns landmarks into a pinch state (thumb tip to index tip distance divided by hand size, with hysteresis) and a smoothed pinch point.
- `src/strings.js` - stores strings, detects plucks by testing whether the fingertip's path between two frames **crosses** the string segment (so fast swipes are never missed, with a short per-string cooldown), and draws the strings. A plucked string vibrates as a standing wave perpendicular to the string; long strings swing slower and ring longer, and each pluck gets a brief pink glow.
- `src/music.js` - maps string length (as a fraction of the screen diagonal) onto a scale across 3 octaves. Scales: minor pentatonic, major pentatonic, Hirajoshi, Dorian.
- `src/audio.js` - Karplus-Strong plucked-string synthesis rendered to buffers, played through a little echo and a generated reverb with a limited number of simultaneous voices.
- `src/geometry.js` - small pure helpers (segment intersection, pinch logic).
- `src/main.js` - camera, render loop, controls and the mouse fallback.
- `src/analytics.js` - guarded Umami usage events (start, camera, hands, string and pluck milestones, engaged time).

## Tests

```bash
npm run check   # syntax check
npm test        # unit tests: note mapping, crossing detection, synthesis, ...
python3 tests/smoke.py   # headless Chromium load + mouse-fallback test (needs playwright)
```

## Known limitations

- Needs a recent Chromium, Firefox or Safari with webcam and WebAudio; hand tracking runs best with a GPU.
- Hand tracking can lose a hand in poor light or when hands overlap; strings you already made are unaffected.
- The model and MediaPipe runtime are downloaded from a CDN on first start, so an internet connection is needed.

## Analytics

This site uses [Umami](https://umami.is), self-hosted at analytics.creplory.com, to collect anonymous, cookieless page and event stats: visits, visit duration, and a few usage milestones (start clicked, camera allowed or not, first hands detected, strings made, plucks, time spent playing). No camera data ever leaves the browser; video and hand tracking stay on your device. Local runs on `localhost` are not counted.

## License

MIT - see [LICENSE](LICENSE).
