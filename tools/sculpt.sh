#!/bin/sh
# head and body share nothing, so sculpt them at the same time
node tools/sculpt.mjs head & h=$!
node tools/sculpt.mjs body & b=$!
node tools/sculpt.mjs gun & g=$!
wait $h && wait $b && wait $g
