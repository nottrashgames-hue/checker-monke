#!/bin/sh
# head and body share nothing, so sculpt them at the same time
node tools/sculpt.mjs head & h=$!
node tools/sculpt.mjs body & b=$!
node tools/sculpt.mjs gun & g=$!
for p in ball shaft hole vertebra; do node tools/sculpt.mjs $p || exit 1; done
wait $h && wait $b && wait $g
