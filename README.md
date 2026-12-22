# Checker Monke

A WebXR ape game with arm-swing locomotion on an endless light/dark green checkered plane. Open the page in a headset browser and press **Enter VR**.

| VR | Action |
| --- | --- |
| Push hands off the ground | Move, run, jump |
| Right stick left/right | Snap turn |
| A / X | Change fur colour |
| B / Y | Bring the mirror to you |
| Trigger / grip / thumb | Curl fingers |

Desktop: WASD, Shift to run, Space to jump, V for view, M for mirror, C for colour.

## Develop
- `python -m http.server 8123`, then open http://localhost:8123. There is no build step.
- `node tests/locomotion.test.mjs` tests the physics (run `npm install` first).
- `npm run sculpt` re-bakes the ape in `assets/` from `tools/sculpt.mjs`.

Credits and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
