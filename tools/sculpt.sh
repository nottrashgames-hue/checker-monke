#!/bin/sh
# the ape and the gun share nothing, so sculpt them at the same time (tools/flesh.py paints assets/fibre*)
node tools/sculpt.mjs ape & h=$!
node tools/sculpt.mjs gun & g=$!
node tools/sculpt.mjs gob || exit 1
wait $h && wait $g
# then what is inside it, for the wounds
node tools/anatomy.mjs
