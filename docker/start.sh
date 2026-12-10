#!/bin/sh
# Seed, then replace this shell with the server so SIGTERM reaches Node.
# Mongo may still be opening its port. A wrong password fails the same way every time;
# the attempt cap stops that from looping.
attempt=0
while [ "$attempt" -lt 15 ]; do
  if node dist/scripts/seed.js; then
    exec node dist/server.js
  fi
  attempt=$((attempt + 1))
  echo "Seed attempt ${attempt} failed; retrying in 2 seconds."
  sleep 2
done
echo "Unable to seed CampusHub after 15 attempts."
exit 1
