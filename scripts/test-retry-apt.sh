#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/aiur-retry-apt-test.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

script="$root/scripts/retry-apt.sh"
calls="$tmp/calls"

grep -Fq "bash scripts/retry-apt.sh sh -c 'apt-get update" "$root/.github/actions/setup-browser/action.yml"
grep -Fq 'bash ../../scripts/retry-apt.sh npx playwright install --with-deps chromium' "$root/.github/actions/setup-browser/action.yml"
grep -Fq 'bash ../../scripts/retry-apt.sh npx playwright install --with-deps chromium' "$root/.github/actions/layout-release/action.yml"

printf '#!/usr/bin/env bash\nexit 0\n' >"$tmp/sleep"
chmod +x "$tmp/sleep"

# fake_apt <failures-before-success> <message>
fake_apt() {
  cat >"$tmp/apt" <<SH2
#!/usr/bin/env bash
count=\$(( \$(cat "\$CALLS" 2>/dev/null || echo 0) + 1 ))
printf '%s' "\$count" >"\$CALLS"
if (( count <= $1 )); then echo '$2' >&2; exit 100; fi
echo installed
SH2
  chmod +x "$tmp/apt"
  rm -f "$calls"
}

run() { CALLS="$calls" PATH="$tmp:$PATH" "$script" apt >"$tmp/out" 2>&1; }

# Each failure seen in merge-queue browser smoke recovers on retry (#8418, #8128, #8131).
for message in \
  'E: Failed to fetch http://archive.ubuntu.com/ubuntu/pool/main/x/xz-utils/xz-utils_5.4.5-0.3_amd64.deb  Connection timed out' \
  "E: Package 'build-essential' has no installation candidate" \
  'E: Failed to fetch store:/var/lib/apt/lists/partial/security.ubuntu.com_dists_noble-security_InRelease  File has unexpected size (1563110 != 1563114). Mirror sync in progress?' \
  'E: Failed to fetch http://archive.ubuntu.com/ubuntu/pool/main/a/alsa-lib/libasound2t64_1.2.11-1ubuntu0.5_amd64.deb  404  Not Found'; do
  fake_apt 1 "$message"
  run || { cat "$tmp/out" >&2; exit 1; }
  [[ "$(cat "$calls")" == 2 ]]
  grep -Fq 'attempt 1/3' "$tmp/out"
  grep -Fq installed "$tmp/out"
done

# A persistent stall gives up after three attempts with apt's exit code.
fake_apt 9 'E: Failed to fetch http://archive.ubuntu.com/ubuntu/dists/noble/InRelease  Could not connect'
status=0; run || status=$?
[[ "$status" == 100 && "$(cat "$calls")" == 3 ]]
grep -Fq 'failed after 3 attempts' "$tmp/out"

# A non-download failure is not retried.
fake_apt 9 'E: Sub-process /usr/bin/dpkg returned an error code (1)'
status=0; run || status=$?
[[ "$status" == 100 && "$(cat "$calls")" == 1 ]]

echo "apt retry tests passed"
