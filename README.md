# Checker Monke

A WebXR ape game with arm-swing locomotion on an endless light/dark green checkered plane. Open the page in a headset browser and press **Enter VR**.

| VR | Action |
| --- | --- |
| Push hands off the ground | Move, run, jump |
| Right stick left/right | Snap turn |
| A / X | Change fur colour |
| Poke the computer's keys with your index finger | Pick a ready-made colour, or mix one from red, green and blue (0-9) |
| Trigger / grip / thumb | Curl fingers |

Desktop: WASD, Shift to run, Space to jump, V for view, C for colour. Click the computer's keys to use it.

The mirror and the computer stay in one spot, right in front of where you start.

## Develop
- `python -m http.server 8123`, then open http://localhost:8123. There is no build step.
- `node tests/locomotion.test.mjs` tests the physics (run `npm install` first).
- `npm run sculpt` re-bakes the ape in `assets/` from `tools/sculpt.mjs`.

Credits and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
