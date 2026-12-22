#!/bin/sh
# head and body share nothing, so sculpt them at the same time
node tools/sculpt.mjs head & h=$!
node tools/sculpt.mjs body & b=$!
node tools/sculpt.mjs gun & g=$!
for p in ball shaft socket vertebra gob; do node tools/sculpt.mjs $p || exit 1; done
wait $h && wait $b && wait $g
# then cut the ape apart for the ragdolls (tools/flesh.py paints assets/wound* and assets/fibre*)
node tools/cut.mjs
