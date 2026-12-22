# Checker Monke

A WebXR ape game with arm-swing locomotion on an endless light/dark green checkered plane. Open the page in a headset browser and press **Enter VR**.

| VR | Action |
| --- | --- |
| Push hands off the ground | Move, run, jump |
| Right stick left/right | Snap turn |
| Poke the computer's keys with your index finger | Pick a ready-made colour, or mix one from red, green and blue (0-9) |
| Grip | Pick things up; let go to drop or throw. Heavy things need two hands |
| Hold a ragdoll in two places and pull | Rips it apart (skin, flesh, then bone) |
| Hold both sides of a ragdoll's or NPC's chest and pull | Tears it slowly in half, up through the head |
| Hit a ragdoll or NPC | Bruises; a very hard hit breaks an arm, a hard one on the chin breaks the jaw |
| Grip the chin and pull | Breaks the jaw, splits the cheeks, pops each hinge, then rips it off (the tongue stays behind) |
| Hold one arm bone with both hands and bend | Snaps it |
| Grip right on an eye and pull | Pulls the eye out |
| Push a held thing into the ground | Lifts you up |
| Spawn gun: trigger | Spawn what is selected |
| Spawn gun: B (right hand) or Y (left hand) | Open or close the menu; pick with the stick or poke it with your other hand |
| Trigger / grip / thumb | Curl fingers |

Desktop: WASD, Shift to run, Space to jump, V for view, E to grab, G for the spawn gun (B menu, 1-7 pick), click to spawn or throw. Click the computer's keys to use it.

The mirror and the computer stay in one spot, right in front of where you start.

## Develop
- `python -m http.server 8123`, then open http://localhost:8123. There is no build step.
- `node tests/locomotion.test.mjs` tests the movement, and `node tests/physics.test.mjs` the props, and `node tests/bodies.test.mjs` the NPCs, broken bones, eyes, the jaw, tearing in half and steady hands (run `npm install` first).
- `python3 tools/sounds.py <folder>` re-cuts the sounds from the packs listed in THIRD_PARTY.md.
- `npm run sculpt` re-bakes the ape and the spawn gun in `assets/` from `tools/sculpt.mjs`.

Credits and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
