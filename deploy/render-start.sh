set -euo pipefail
[[ "${RENDER:-}" == true && "${RENDER_SERVICE_TYPE:-}" == worker ]] || exit 1
unset YOU_MIGRATION_URL
umask 077
state=/var/data/tailscale
sock=/tmp/you-tailscaled.sock
mkdir -p "$state"
ts() { .ts-bin/tailscale --socket="$sock" "$@"; }
enroll=0
if [[ ! -s "$state/tailscaled.state" ]]; then
  [[ -s /etc/secrets/you-ts-key ]] || { echo 'Missing Tailscale enrollment key'; exit 1; }
  enroll=1
fi
.ts-bin/tailscaled --tun=userspace-networking --statedir="$state" --socket="$sock" &
daemon=$!
app=
cleanup() {
  if [[ -n "$app" ]]; then kill "$app" 2>/dev/null || true; fi
  kill "$daemon" 2>/dev/null || true
  wait || true
}
trap cleanup EXIT
trap 'exit 0' TERM INT
for i in {1..30}; do
  if [[ -S "$sock" ]] && ts status --json >/dev/null 2>&1; then break; fi
  sleep 1
done
if [[ "$enroll" == 1 ]]; then
  ts up --auth-key=file:/etc/secrets/you-ts-key --hostname=you-tracker --accept-dns=false --timeout=60s
fi
for i in {1..60}; do
  if ts status --json | node -e 'process.exit(JSON.parse(require("fs").readFileSync(0)).BackendState==="Running"?0:1)'; then break; fi
  sleep 1
done
actual=$(ts status --json | node -e '
  const s=JSON.parse(require("fs").readFileSync(0))
  if(s.BackendState!=="Running" || !s.Self.DNSName) process.exit(1)
  console.log("https://"+s.Self.DNSName.replace(/\.$/,""))')
[[ "$actual" == "$YOU_ORIGIN" ]] || { echo 'Check the assigned DNS name in Tailscale'; exit 1; }
node deploy/render-app.mjs &
app=$!
ts serve --bg --https=443 http://127.0.0.1:3000
ts serve status
wait -n "$daemon" "$app"
exit 1
