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
env_name="$(node -e 'const m=require(process.argv[1]);process.stdout.write(String(m.environment&&m.environment.name||""))' "$manifest")"
[ "$env_name" = "SANDBOX" ] || { echo "This script is for sandbox credentials only (found: ${env_name:-unknown})." >&2; exit 1; }
file_of() { node -e 'const m=require(process.argv[1]);const a=m.artifacts.find(x=>x.credential&&x.credential.type===process.argv[2]);process.stdout.write(a?a.path:"")' "$manifest" "$1"; }
signing="$(file_of SIGNING)"; mc_enc="$(file_of MASTERCARD_ENCRYPTION)"; client_enc="$(file_of CLIENT_ENCRYPTION)"
to_pem() { # $1 p12 file, $2 output, $3 label
  echo "Password for the $3 keystore ($1):"
  openssl pkcs12 -in "$work/$1" -nocerts -nodes -out "$2.tmp" 2>/dev/null || openssl pkcs12 -legacy -in "$work/$1" -nocerts -nodes -out "$2.tmp"
  openssl pkey -in "$2.tmp" -out "$2"; rm -f "$2.tmp"; chmod 600 "$2"
}
to_pem "$signing" "$out/signing-key.pem" "request signing"
[ -n "$mc_enc" ] && to_pem "$mc_enc" "$out/decryption-key.pem" "Mastercard encryption"
cp "$work/$client_enc" "$out/client-encryption.pem"; chmod 600 "$out/client-encryption.pem"
consumer_key="$(node -e 'const m=require(process.argv[1]);const a=m.artifacts.find(x=>x.credential&&x.credential.type==="SIGNING");process.stdout.write(a.credential.consumerKey||"")' "$manifest")"
{
  echo "MASTERCARD_PROCESSING=sandbox"
  echo "MASTERCARD_CONSUMER_KEY=$consumer_key"
  echo "MASTERCARD_SIGNING_KEY_FILE=$out/signing-key.pem"
  echo "MASTERCARD_ENCRYPTION_CERT_FILE=$out/client-encryption.pem"
  [ -n "$mc_enc" ] && echo "MASTERCARD_DECRYPTION_KEY_FILE=$out/decryption-key.pem"
} > "$root/.env.mastercard.local"
chmod 600 "$root/.env.mastercard.local"
echo "Done: .mastercard/ and .env.mastercard.local are ready (both git-ignored)."
echo "Check the sandbox: node --import ./tests/helpers/ts-resolve.mjs --env-file=.env.mastercard.local scripts/mastercard-sandbox-check.ts"
