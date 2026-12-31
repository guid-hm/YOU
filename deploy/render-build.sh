set -euo pipefail
[[ "${RENDER:-}" == true ]] || exit 1
unset YOU_MIGRATION_URL YOU_DATABASE_URL
npm ci --include=dev --ignore-scripts
npm test
npm run build
npm run test:production
case "$(uname -m)" in
  x86_64) arch=amd64 ;;
  aarch64) arch=arm64 ;;
  *) echo "Unsupported CPU" >&2; exit 1 ;;
esac
[[ "$YOU_TS_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
url="https://pkgs.tailscale.com/stable/tailscale_${YOU_TS_VERSION}_${arch}.tgz"
mkdir -p .ts-bin
curl -fsSL "$url" -o .ts-bin/tailscale.tgz
sum=$(curl -fsSL "$url.sha256" | awk 'NR == 1 {print $1}')
[[ "$sum" =~ ^[0-9a-fA-F]{64}$ ]]
printf '%s  %s\n' "$sum" .ts-bin/tailscale.tgz | sha256sum -c -
tar -xzf .ts-bin/tailscale.tgz --strip-components=1 -C .ts-bin
.ts-bin/tailscale version
