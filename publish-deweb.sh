#!/usr/bin/env bash
# One command to serve the app from X Layer DeWEB, out of the credit-policy circuit's own container:
# opens the container (once, 0.08 OKB), writes app/dist/index.html into it (gas only, about 0.0025 OKB),
# and binds <circuit>.2.<processor>.tape, served at https://<circuit>-2-<processor>.tapekit.org
#
#   ./publish-deweb.sh
#
# Run ./deploy-mainnet.sh first (it builds the page). It asks for the deployer's private key once: hidden as you paste
# it, kept only in this run's memory, never written. A rerun, or a rerun after a new build, only redoes what changed.
set -euo pipefail
cd "$(dirname "$0")/contracts"
[ -f ../app/dist/index.html ] || { echo "No app/dist/index.html: run ./deploy-mainnet.sh first"; exit 1; }

read -rsp "Deployer private key (hidden, not saved): " DEPLOYER_PRIVATE_KEY; echo
export DEPLOYER_PRIVATE_KEY
ME=$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")
echo "Deployer $ME holds $(cast balance "$ME" --rpc-url xlayer --ether) OKB"

# The DeWEB SiteRegistry uses Cancun opcodes, which the project's default EVM (shanghai) cannot run.
forge script script/PublishDeweb.s.sol:PublishDeweb --rpc-url xlayer --broadcast --slow --evm-version cancun
echo
echo "Done. Open the site above in a browser with OKX Wallet."
