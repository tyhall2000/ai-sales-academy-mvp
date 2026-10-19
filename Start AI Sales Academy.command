#!/bin/zsh
set -e
cd "${0:A:h}"
ACADEMY_NODE="/Users/tyhall/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
if [[ ! -x "$ACADEMY_NODE" ]]; then
  ACADEMY_NODE="$(command -v node || true)"
fi
if [[ -z "$ACADEMY_NODE" || ! -x "$ACADEMY_NODE" ]]; then
  print "Node.js is needed to start this prototype. Return to the Codex chat for help."
  read "?Press Return to close."
  exit 1
fi
ACADEMY_URL="http://127.0.0.1:4317"
if /usr/bin/curl --fail --silent --max-time 2 "$ACADEMY_URL/api/health" >/dev/null 2>&1; then
  print "AI Sales Academy is already running. Opening your practice studio."
  /usr/bin/open "$ACADEMY_URL"
  exit 0
fi
print "AI Sales Academy is starting. Keep this window open while using the app."
"$ACADEMY_NODE" server.mjs &
ACADEMY_SERVER_PID=$!
trap 'kill "$ACADEMY_SERVER_PID" 2>/dev/null || true' EXIT INT TERM
for ACADEMY_ATTEMPT in {1..20}; do
  if /usr/bin/curl --fail --silent --max-time 1 "$ACADEMY_URL/api/health" >/dev/null 2>&1; then
    /usr/bin/open "$ACADEMY_URL"
    break
  fi
  /bin/sleep 0.25
done
wait "$ACADEMY_SERVER_PID"

