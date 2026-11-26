#!/bin/sh
# Chay tat ca test: sh tests/run-all.sh
set -e
cd "$(dirname "$0")"
node engine.test.js | tail -1
node codegen.test.js | tail -1
echo OK
