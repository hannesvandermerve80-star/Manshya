#!/usr/bin/env bash
# Turns a Mastercard Developers SANDBOX credentials download (.zip) into the PEM files the app reads, under .mastercard/
# (git-ignored, readable only by you), plus .env.mastercard.local for local runs.
#
#   scripts/mastercard-sandbox-keys.sh path/to/credentials.zip
#
# OpenSSL asks for each keystore password itself: type it there. Never paste a password or key into a chat, an issue
# or a commit. Nothing secret is printed. For a deployed staging service, set the same variables in its environment.
set -euo pipefail
zip="${1:?usage: scripts/mastercard-sandbox-keys.sh credentials.zip}"
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/.mastercard"
umask 077
mkdir -p "$out"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
unzip -q "$zip" -d "$work"
manifest="$work/manifest.json"
[ -f "$manifest" ] || { echo "No manifest.json in the download." >&2; exit 1; }
q() { node -e "const m=require(process.argv[1]);$1" "$manifest" "${@:2}"; }
[ "$(q 'process.stdout.write(String(m.environment&&m.environment.name||""))')" = "SANDBOX" ] || { echo "This script is for sandbox credentials only." >&2; exit 1; }
# path of the artifact of a credential type for a service (empty service = any)
file_of() { q 'const a=m.artifacts.find(x=>x.credential&&x.credential.type===process.argv[2]&&(!process.argv[3]||(x.services||[]).some(s=>s.catalogId===process.argv[3])));process.stdout.write(a?a.path:"")' "$1" "${2:-}"; }
to_pem() { # $1 p12 file, $2 output, $3 label
  echo "Password for the $3 keystore ($1):"
  openssl pkcs12 -in "$work/$1" -nocerts -nodes -out "$2.tmp" 2>/dev/null || openssl pkcs12 -legacy -in "$work/$1" -nocerts -nodes -out "$2.tmp"
  openssl pkey -in "$2.tmp" -out "$2"; rm -f "$2.tmp"; chmod 600 "$2"
}
env_file="$root/.env.mastercard.local"
{
  echo "MASTERCARD_PROCESSING=sandbox"
  echo "MASTERCARD_CONSUMER_KEY=$(q 'const a=m.artifacts.find(x=>x.credential&&x.credential.type==="SIGNING");process.stdout.write(a.credential.consumerKey||"")')"
} > "$env_file"
to_pem "$(file_of SIGNING)" "$out/signing-key.pem" "request signing"
echo "MASTERCARD_SIGNING_KEY_FILE=$out/signing-key.pem" >> "$env_file"
for svc in core debit; do
  cert="$(file_of CLIENT_ENCRYPTION "mastercard-processing-$svc")"; dec="$(file_of MASTERCARD_ENCRYPTION "mastercard-processing-$svc")"
  [ -n "$cert" ] || { echo "No $svc client encryption certificate in this download: $svc is not configured."; continue; }
  up="$(echo "$svc" | tr a-z A-Z)"
  cp "$work/$cert" "$out/$svc-client-encryption.pem"; chmod 600 "$out/$svc-client-encryption.pem"
  echo "MASTERCARD_${up}_ENCRYPTION_CERT_FILE=$out/$svc-client-encryption.pem" >> "$env_file"
  if [ -n "$dec" ]; then to_pem "$dec" "$out/$svc-decryption-key.pem" "$svc Mastercard encryption"; echo "MASTERCARD_${up}_DECRYPTION_KEY_FILE=$out/$svc-decryption-key.pem" >> "$env_file"; fi
done
# Sandbox product codes (the sandbox accepts the documented examples). Live codes come from onboarding.
{ echo "MASTERCARD_ACCOUNT_PRODUCT_CODE=STD-DEBCH-EUR"; echo "MASTERCARD_CARD_PRODUCT_CODE=STD-MCDEBVF-EUR"; echo "CARD_PROCESSOR=mastercard-processing-sandbox"; } >> "$env_file"
chmod 600 "$env_file"
echo "Done: .mastercard/ and .env.mastercard.local are ready (both git-ignored)."
echo "Check the sandbox: node --import ./tests/helpers/ts-resolve.mjs --env-file=.env.mastercard.local scripts/mastercard-sandbox-check.ts"
