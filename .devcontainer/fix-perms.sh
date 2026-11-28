#!/bin/bash
# Gives the node user ownership of the container's cache and volume paths.
# Root-owned and run through sudo; it takes no arguments, so it cannot be pointed at other paths.
set -euo pipefail

for dir in \
  /workspace/app/node_modules \
  /home/node/.cache \
  /home/node/.audit-tools \
  /home/node/.claude; do
  mkdir -p "$dir"
  chown -R node:node "$dir"
done
