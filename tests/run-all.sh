#!/bin/sh
# Chay tat ca test: sh tests/run-all.sh
# Khong pipe thang tu node: se mat ma thoat va in OK du test hong
cd "$(dirname "$0")" || exit 1
for t in engine.test.js codegen.test.js web.test.js security.test.js; do
  if ! out=$(node "$t" 2>&1); then
    printf '%s\n' "$out"
    echo "FAIL: $t"
    exit 1
  fi
  printf '%s\n' "$out" | tail -1
done
echo OK
