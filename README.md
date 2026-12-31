# Checker Monke

A WebXR ape game with arm-swing locomotion in a large misty forest. Open the page in a headset browser and press **Enter VR**.
| VR | Action |
| --- | --- |
| Push hands off the ground | Move, run, jump |
| Right stick left/right | Snap turn |
| Poke the computer's keys with your index finger | Pick a ready-made colour, or mix one from red, green and blue (0-9) |
| Grip | Pick things up; let go to drop or throw. |
| Hit a ragdoll | Bruises; a very hard hit breaks an arm, a hard one on the chin breaks the jaw |
| Hold one arm bone with both hands and bend | Snaps it |
| Push a held shotgun into the ground | Lifts you up |
| Spawn gun: trigger | Spawn what is selected |
| Spawn gun: B (right hand) or Y (left hand) | Open or close the menu; pick with the stick or poke it with your other hand |
| Shotgun: trigger | Fires one shell. It never runs out |
| Shotgun: other hand on the fore-end, pull back and push forward | Loads the next shot. It will not fire until you do |
| Pistol: trigger | Fires one bullet a pull, and loads itself |
| Hit, push or grip another player | Punches (which bruise, and kill in the end), shoves, or takes hold of them so you can drag them about |
| Trigger / grip / thumb | Curl fingers |

Desktop: WASD, Shift to run, Space to jump, V for view, E to grab, G for the spawn gun (B menu, 1-4 pick), click to punch, shoot, spawn or throw, R to pump the shotgun. Click the computer's keys to use it.

The mirror and the computer stay in one spot, to the right of where you start.

## Play together
Press **Play together** on the menu page, or **PLAY** on the computer in the game (poke it, no need to take the headset off).
- **Host private** gives you a six-number code to share. **Host public** also puts your lobby on the list everyone sees. Up to 8 players.
- Everyone sees the same guns and ragdolls. You can hand things over, or take them out of someone's hands; one player holds a thing at a time.
- Players are solid. You can punch, shove, grab and drag each other, and thrown things hurt. A good punch makes someone let go.
- Shots leave wounds and blood on players and ragdolls, and punches leave bruises that darken. Enough damage puts a player down for three seconds and leaves their body behind; then they start again, whole. You mend by yourself when nobody has hurt you for a while.
- Voice chat: turn your mic on from the lobby panel, with **MIC** on the computer, or with M on desktop. It is off every time you join a lobby. Voices come from the ape that is talking, get louder the closer you are and are gone at 30 metres. A name turns green while its owner talks.
- Mute anyone from the lobby panel, or press their number on the computer's **PLAY** page. They are not told.
- If the host leaves, the longest-standing player takes over and the code stays the same.
- Names are picked from a list, so there is no free text. Players connect directly to the host, which means the host and guest can see each other's IP address.

How it works: `src/signal.js` finds players over free public MQTT brokers (inside a lobby everything is encrypted with the code), `src/net.js` connects them with WebRTC, and `src/sync.js` keeps their worlds the same. What players do to each other is in `src/fight.js`: whoever is hit works out their own damage. Voices (`src/voice.js`) travel through the host like everything else, so guests never connect to each other. There is no game server and no TURN relay, so a few strict networks cannot connect.

The forest is the same for everyone because it grows from a fixed seed: `src/forest.js` decides the land and where everything stands, `src/forest-models.js` shapes the trees, shrubs and rocks, and `src/forest-view.js` draws them.

## Develop
- `python -m http.server 8123`, then open http://localhost:8123. There is no build step.
- `node tests/locomotion.test.mjs` tests the movement, and `node tests/physics.test.mjs` lifting, throwing and the ragdoll, and `node tests/multiplayer.test.mjs` several players over a bad connection, and `node tests/fight.test.mjs` the guns and what players do to each other, and `node tests/voice.test.mjs` the voice chat, and `node tests/bodies.test.mjs` broken bones, the jaw, and that nothing ever comes off (run `npm install` first).
- `python3 tools/sounds.py <folder>` re-cuts the sounds from the packs listed in THIRD_PARTY.md.
- `python tools/guns.py <shotgun|pistol>` models, textures and bakes a gun into `assets/` with Blender (`pip install bpy numpy pillow scikit-image` first; some minutes each).
- `node tests/forest.test.mjs` tests the forest: that what you see is what is solid, and that nobody sinks or gets stuck.
- `python tools/forest_tex.py` paints the ground, bark, rock and moss pictures in `assets/forest/` (`pip install numpy pillow` first; some minutes).
- `npm run sculpt` re-bakes the ape and the spawn gun in `assets/` from `tools/sculpt.mjs`.

Credits and licences: [THIRD_PARTY.md](THIRD_PARTY.md).
