#!/usr/bin/env bash
# One command for the X Layer mainnet deploy: tape out the credit-policy circuit, deploy Tally, put the addresses into
# contracts/.env and app/.env.production, and build the page (app/dist/index.html, ready to upload to DeWEB).
#
#   ./deploy-mainnet.sh
#
# It asks for the deployer's private key once: hidden as you paste it, kept only in this run's memory, never written.
# A step already done (its id or address is in contracts/.env) is skipped, so after an error just run it again.
set -euo pipefail
cd "$(dirname "$0")/contracts"
LOG=$(mktemp -d)

get_env() { grep -E "^$2=" "$1" 2>/dev/null | head -1 | cut -d= -f2- || true; }
# sets KEY=value in an env file: replaces the line, or adds it (and the file) when missing
set_env() {
  python3 -c 'import os,re,sys; f,k,v=sys.argv[1:]; s=open(f).read() if os.path.exists(f) else ""
s,n=re.subn(rf"(?m)^{k}=.*$", lambda m: f"{k}={v}", s)
open(f,"w").write(s if n else s + ("" if s.endswith("\n") or not s else "\n") + f"{k}={v}\n")' "$@"
}

read -rsp "Deployer private key (hidden, not saved): " DEPLOYER_PRIVATE_KEY; echo
export DEPLOYER_PRIVATE_KEY
ME=$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")
echo "Deployer $ME holds $(cast balance "$ME" --rpc-url xlayer --ether) OKB"

if [ -z "$(get_env .env CREDIT_POLICY_CIRCUIT_ID)" ]; then
  echo "== 1/3 Tape out the credit-policy circuit (about 0.002 OKB)"
  forge script script/TapeOutCreditPolicy.s.sol:TapeOutCreditPolicy --rpc-url xlayer --broadcast --slow | tee "$LOG/tapeout.log"
  set_env .env CREDIT_POLICY_CIRCUIT_ID "$(grep 'Circuit id:' "$LOG/tapeout.log" | tail -1 | awk '{print $NF}')"
fi
echo "Circuit id: $(get_env .env CREDIT_POLICY_CIRCUIT_ID)"

if [ -z "$(get_env .env TALLY_PROTOCOL)" ]; then
  # The adapter re-reads the circuit's netlist and refuses a wrong id, so a bad id stops here with nothing sent.
  echo "== 2/3 Deploy Tally (about 0.0002 OKB)"
  forge script script/DeployXLayer.s.sol:DeployXLayer --rpc-url xlayer --broadcast --slow | tee "$LOG/deploy.log"
  set_env .env TALLY_PROTOCOL "$(grep 'TallyProtocol:' "$LOG/deploy.log" | tail -1 | awk '{print $NF}')"
fi
T=$(get_env .env TALLY_PROTOCOL)
[ "$(cast call "$T" 'owner()(address)' --rpc-url xlayer)" = "$ME" ] || { echo "TallyProtocol $T is not owned by $ME"; exit 1; }
U=$(cast call "$T" 'usdt()(address)' --rpc-url xlayer)
echo "TallyProtocol $T, USDT token $U"

echo "== 3/3 Build the page"
set_env ../app/.env.production VITE_XLAYER_CHAIN_ID 196
set_env ../app/.env.production VITE_TALLY_PROTOCOL "$T"
set_env ../app/.env.production VITE_USDT_ADDRESS "$U"
# MockUSDT (the judging demo) has a public faucet; real USD₮0 does not
if cast call "$U" 'faucet(uint256)' 0 --rpc-url xlayer >/dev/null 2>&1; then FAUCET=true; else FAUCET=false; fi
set_env ../app/.env.production VITE_ENABLE_MOCK_FAUCET "$FAUCET"
(cd ../app && npm run build)
grep -qi "$T" ../app/dist/index.html || { echo "The build does not contain $T"; exit 1; }
echo
echo "Done. Upload app/dist/index.html to your DeWEB container."
