#!/bin/sh
# Runs a local D1 server, and ends it when the tests that started it are gone. When they are killed,
# as Vitest does to tests that hang, nothing in them can end the server any more.
tests=$PPID
server=$$
(
  while kill -0 "$tests" && kill -0 "$server"; do sleep 1; done
  kill -9 "$server"
) </dev/null >/dev/null 2>&1 3>&- &
exec "$WORKERD" "$@"
