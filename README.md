# Checker Monke

A WebXR ape game with arm-swing locomotion in a large misty forest. Open the page in a headset browser and press **Enter VR**.
| VR | Action |
| --- | --- |
| Push hands off the ground | Move, run, jump |
| Right stick left/right | Snap turn |
| Poke the computer's keys with your index finger | Pick a ready-made colour, or mix one from red, green and blue (0-9) |
| Grip | Pick things up; let go to drop or throw. |
| Hit a ragdoll | Bruises it |
| Hold a gun | It weighs nothing and goes exactly where your hand goes. Only the ground, rocks and trees stop it: push it into the ground and it lifts you |
| Spawn gun: trigger | Spawn what is selected |
| Spawn gun: B (right hand) or Y (left hand) | Open or close the menu; pick with the stick or poke it with your other hand |
| Shotgun: trigger | Fires one shell. It never runs out |
| Shotgun: other hand on the fore-end, pull back and push forward | Loads the next shot. It will not fire until you do |
| Pistol: trigger | Fires one bullet a pull, and loads itself |
| Rope: grip it with both hands and wind it round someone's held-out wrists | Once round and pulled tight, it is a knot and their hands are stuck together. The loose ends still swing |
| Pull hard at the knot, or shoot it | Undoes it. You cannot undo your own |
| Hold a hand on a wound | Slows the bleeding, on you or on someone else |
| Hit, push or grip another player | Punches (which bruise, and kill in the end), shoves, or takes hold of them so you can drag them about |
| Trigger / grip / thumb | Curl fingers |

Desktop: WASD, Shift to run, Space to jump, V for view, E to grab, G for the spawn gun (B menu, 1-5 pick), click to punch, shoot, spawn or throw, R to pump the shotgun, H to hold your hands out, F to press on your worst wound. With a rope in hand, click ties up someone close by. Click the computer's keys to use it.

The mirror and the computer stay in one spot, to the right of where you start.

## Play together
Press **Play together** on the menu page, or **PLAY** on the computer in the game (poke it, no need to take the headset off).
- **Host private** gives you a six-number code to share. **Host public** also puts your lobby on the list everyone sees. Up to 8 players.
- Everyone sees the same guns and ragdolls. You can hand things over, or take them out of someone's hands; one player holds a thing at a time.
- Players are solid. You can punch, shove, grab and drag each other, and thrown things hurt. A good punch makes someone let go.
- Shots leave wounds and blood on players and ragdolls, and punches leave bruises that darken. There is no health number. What counts is what was hit: blood runs out of each wound until it clots, a shot lung leaves you short of breath, the heart or the brain is the end, and hard punches knock you out for a few seconds. As you lose blood it gets dark, your heart races and your arms get weak. A shotgun ruins an arm with the first shot and takes it off with the second or so. If you die your body stays behind and you start again four seconds later, whole. Otherwise you mend in a minute or two.
- Voice chat: turn your mic on from the lobby panel, with **MIC** on the computer, or with M on desktop. It is off every time you join a lobby. Voices come from the ape that is talking, get louder the closer you are and are gone at 30 metres. A name turns green while its owner talks.
- Mute anyone from the lobby panel, or press their number on the computer's **PLAY** page. They are not told.
- If the host leaves, the longest-standing player takes over and the code stays the same.
- Names are picked from a list, so there is no free text. Players connect directly to the host, which means the host and guest can see each other's IP address.

How it works: `src/signal.js` finds players over free public MQTT brokers (inside a lobby everything is encrypted with the code), `src/net.js` connects them with WebRTC, and `src/sync.js` keeps their worlds the same. What players do to each other is in `src/fight.js`: whoever is hit works out their own damage. Voices (`src/voice.js`) travel through the host like everything else, so guests never connect to each other. There is no game server and no TURN relay, so a few strict networks cannot connect.

The forest is the same for everyone because it grows from a fixed seed: `src/forest.js` decides the land and where everything stands, `src/forest-models.js` shapes the trees, shrubs and rocks, and `src/forest-view.js` draws them.

## Develop
- `python -m http.server 8123`, then open http://localhost:8123. There is no build step.
- `node tests/locomotion.test.mjs` tests the movement, and `node tests/physics.test.mjs` lifting, throwing and the ragdoll, and `node tests/multiplayer.test.mjs` several players over a bad connection, and `node tests/fight.test.mjs` the guns and what players do to each other, and `node tests/voice.test.mjs` the voice chat, and `node tests/bodies.test.mjs` ragdolls: that nothing comes off by pulling, arms that are shot off, and tied hands, and `node tests/health.test.mjs` what each wound does to you, and `node tests/rope.test.mjs` the rope and its knots, and `node tests/teeth.test.mjs` the teeth and the blood on the ground (run `npm install` first).
- `python3 tools/sounds.py <folder>` re-cuts the sounds from the packs listed in THIRD_PARTY.md.
- `python tools/guns.py <shotgun|pistol>` models, textures and bakes a gun into `assets/` with Blender (`pip install bpy numpy pillow scikit-image` first; some minutes each).
- `node tests/forest.test.mjs` tests the forest: that what you see is what is solid, and that nobody sinks or gets stuck.
- `python tools/forest_tex.py` paints the ground, bark, rock and moss pictures in `assets/forest/` (`pip install numpy pillow` first; some minutes).
- `npm run sculpt` re-bakes the ape and the spawn gun in `assets/` from `tools/sculpt.mjs`, and what is inside the ape (`src/anatomy.js`) with `tools/anatomy.mjs`. Wounds are holes that `src/wounds.js` cuts through that in the skin's shader, so a shot shows whatever it really went through. The teeth are solid little models of their own (`src/teeth.js`), and blood on the ground is a map of how deep it lies (`src/blood.js`).

Credits and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
