#!/usr/bin/env bash
# Start the Home Assistant app from a built image the way Home Assistant does, on a network with
# the same addresses, and check that it answers Home Assistant's proxy and nobody else.
# Usage: scripts/check-home-assistant.sh <image>
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <image>" >&2
  exit 2
fi

image=$1
name="waymark-app-check-$$"
app_address=172.30.33.5
base=ghcr.io/mikejhill/waymark:check

cleanup() {
  docker rm --force --volumes "$name" > /dev/null 2>&1 || true
  docker volume rm "$name" > /dev/null 2>&1 || true
  docker network rm "$name" > /dev/null 2>&1 || true
  docker rmi "$name" "$base" > /dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "$1" >&2
  docker logs "$name" >&2 || true
  exit 1
}

# Ask the app for its session from an address on the network; prints the status and the answer.
ask_from() {
  docker run --rm --network "$name" --ip "$1" --entrypoint node "$image" --eval '
    fetch(process.argv[1], { headers: { "x-remote-user-id": "a1", "x-remote-user-display-name": "Mika" } })
      .then(async (answer) => { console.log(answer.status, await answer.text()); });
  ' "http://$app_address:8099/api/session"
}

# Ask the port for programs, which has the API alone, from another app; prints the status and the answer.
ask_api() {
  docker run --rm --network "$name" --ip 172.30.33.9 --env NODE_TLS_REJECT_UNAUTHORIZED=0 --entrypoint node "$image" --eval '
    fetch(process.argv[1], { headers: { "x-remote-user-id": "a1" } })
      .then(async (answer) => { console.log(answer.status, await answer.text()); });
  ' "https://$app_address:29296$1" 2> /dev/null
}

docker tag "$image" "$base"
docker build --quiet --tag "$name" --build-arg BUILD_VERSION=check home-assistant > /dev/null
docker network create --subnet 172.30.32.0/23 "$name" > /dev/null

# The data folder belongs to root, and holds the options and a file from a restored backup.
docker volume create "$name" > /dev/null
docker run --rm --user root --volume "$name:/data" --entrypoint sh "$image" -c '
  chown root:root /data && mkdir -p /data/files && echo kept > /data/files/old && ln -s /etc /data/files/link
  echo "{\"smtp_url\": \"\", \"mail_in\": null}" > /data/options.json && chmod 600 /data/options.json'

docker run --detach --name "$name" --network "$name" --ip "$app_address" --volume "$name:/data" "$name" > /dev/null
for _ in $(seq 1 30); do
  docker exec "$name" node dist/health.js && break
  sleep 1
done
docker exec "$name" node dist/health.js || fail "The app does not answer its health check"

proxy=$(ask_from 172.30.32.2)
[[ "$proxy" == 200*'"name":"Mika"'* ]] || fail "The proxy is not let in: $proxy"
other=$(ask_from 172.30.33.9)
[[ "$other" == 403* ]] || fail "Another app is let in: $other"

contract=$(ask_api /api/v1/openapi.json)
[[ "$contract" == 200*'"openapi"'* ]] || fail "The API does not answer at its port: $contract"
api=$(ask_api /api/v1/user)
[[ "$api" == 401* ]] || fail "The API answers without a token: $api"
app=$(ask_api /api/session)
[[ "$app" == 404* ]] || fail "The port for programs has more than the API: $app"

owner=$(docker exec "$name" stat --format %U /proc/1 /data/waymark.db /data/files/old | sort --unique)
[[ "$owner" == node ]] || fail "The app runs, or keeps its files, as: $owner"
outside=$(docker exec "$name" stat --format %U /etc/passwd)
[[ "$outside" == root ]] || fail "A link in the data gave away a file outside it, to: $outside"
echo "The Home Assistant app works"
