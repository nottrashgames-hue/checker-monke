#!/bin/sh
# the ape and the gun share nothing, so sculpt them at the same time
node tools/sculpt.mjs ape & h=$!
node tools/sculpt.mjs gun & g=$!
for p in ball shaft socket vertebra gob lower tongue upper lung heart liver stomach brain; do node tools/sculpt.mjs $p || exit 1; done
wait $h && wait $g
# then cut the ape apart for the ragdolls (tools/flesh.py paints assets/wound* and assets/fibre*)
node tools/cut.mjs
