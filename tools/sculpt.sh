#!/bin/sh
# head and body share nothing, so sculpt them at the same time
node tools/sculpt.mjs head & h=$!
node tools/sculpt.mjs body & b=$!
wait $h && wait $b
