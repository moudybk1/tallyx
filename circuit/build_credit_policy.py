#!/usr/bin/env python3
"""
Tally CreditPolicyGate — generator and exhaustive checker (Python 3 stdlib only).

Run:  python3 circuit/build_credit_policy.py

It rebuilds, from the single reference function `reference()` below:
  circuit/credit_policy_gate.blif           NAND-only BLIF for the tapeout.net canvas import
  circuit/credit_policy_gate.netlist.json   TAP-02 netlist bytes for a direct tapeout(bytes,uint32,uint32) call
  circuit/test_vectors.json                 all 2048 input -> output rows
  contracts/src/CreditPolicyNetlist.sol     the same netlist bytes as a Solidity constant (tests + tape-out script)

and checks that the NAND netlist gives exactly the reference output for every one of the 2^11 inputs.

TapeOut conventions used (verified against live X Layer contracts by other builders, see docs/09):
  * NAND-only, each cell = 0x00 + a:u24 big-endian + b:u24 big-endian (7 bytes)
  * signal 0 = const0, signal 1 = const1, inputs are signals 2 .. 2+nIn-1, gate i drives signal 2+nIn+i
  * eval() returns the LAST nOut gate signals, in order, as output bits 0..nOut-1
  * input/output bits are packed LSB-first: bit i lives in byte i>>3 at position i&7
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---------------------------------------------------------------- pin map
INPUTS = [
    ("E", "invoiceExists"),
    ("D", "notDisputedNotOverdue"),
    ("F", "notYetFunded"),
    ("A", "clientAcceptedWithDocProof"),
    ("T", "tenorWithin60d"),
    ("L", "liquidityAndUtilCapOk_at90pctCeiling"),
    ("H0", "clientHistoryBucket_bit0"),
    ("H1", "clientHistoryBucket_bit1"),
    ("K", "clientHasDefaulted"),
    ("Lt", "clientLastSettlementWasLate"),
    ("C", "clientConcentrationOver25pctOfVault"),
]
OUTPUTS = [
    ("y0", "verdict bit 0"),
    ("y1", "verdict bit 1"),
    ("y2", "verdict bit 2"),
    ("t0", "advance tier bit 0"),
    ("t1", "advance tier bit 1"),
]
N_IN, N_OUT = len(INPUTS), len(OUTPUTS)

VERDICTS = {
    0: "INVALID_UNKNOWN",
    1: "WAIT_CLIENT_ACCEPTANCE",
    2: "REJECT_CREDIT_POLICY",
    3: "APPROVE_ADVANCE",
    4: "REJECT_ALREADY_FUNDED",
    5: "REJECT_INSUFFICIENT_LIQ",
    6: "REJECT_TENOR_RISK",
    7: "HOLD_DISPUTED_OR_OVERDUE",
}
TIERS = {0: "NONE (0%)", 1: "70%", 2: "80%", 3: "90%"}


def bits_of(x):
    return {name: (x >> i) & 1 for i, (name, _) in enumerate(INPUTS)}


# ---------------------------------------------------------------- the policy (single source of truth)
def credit_score(H1, H0, K, Lt, C):
    """0..3. Base by on-time history, minus one step per risk flag; any past default zeroes it."""
    if K:
        return 0
    bucket = (H1 << 1) | H0            # 0: none, 1: 1-2 on time, 2: 3-9 on time, 3: 10+ on time
    base = {0: 1, 1: 2, 2: 3, 3: 3}[bucket]
    penalty = Lt + (C if bucket != 3 else 0)   # seasoned clients (10+ on time) skip the concentration step
    return max(0, base - penalty)


def reference(x):
    """Returns (verdict 0..7, tier 0..3) for an 11-bit input word."""
    b = bits_of(x)
    E, D, F, A, T, L = b["E"], b["D"], b["F"], b["A"], b["T"], b["L"]
    nD, nF, nA, nT, nL = 1 - D, 1 - F, 1 - A, 1 - T, 1 - L
    # Safety verdict (unchanged from V3 UnderwriteGate)
    y0 = E & (nD | (F & (nA | T)))
    y1 = E & (nD | (F & A & (nT | L)))
    y2 = E & (nD | nF | (A & (nT | nL)))
    safety = (y2 << 2) | (y1 << 1) | y0
    approve = E & D & F & A & T & L
    assert (safety == 3) == bool(approve)
    if not approve:
        return safety, 0
    score = credit_score(b["H1"], b["H0"], b["K"], b["Lt"], b["C"])
    if score == 0:
        return 2, 0                     # 010 REJECT_CREDIT_POLICY (code reserved in V3, now used)
    return 3, score


def pack_out(verdict, tier):
    return verdict | (tier << 3)


# ---------------------------------------------------------------- NAND builder
class Net:
    def __init__(self, n_in):
        self.n_in = n_in
        self.gates = []          # (a, b)
        self.cache = {}          # (min,max) -> signal
        self.inv_of = {}         # signal -> signal it inverts

    def sig_of_gate(self, i):
        return 2 + self.n_in + i

    def inp(self, i):
        return 2 + i

    def _new(self, a, b):
        self.gates.append((a, b))
        return self.sig_of_gate(len(self.gates) - 1)

    def nand(self, a, b):
        if a == 0 or b == 0:
            return 1
        if a == 1:
            return self.NOT(b)
        if b == 1:
            return self.NOT(a)
        key = (min(a, b), max(a, b))
        if key in self.cache:
            return self.cache[key]
        s = self._new(a, b)
        self.cache[key] = s
        if a == b:
            self.inv_of[s] = a
        return s

    def NOT(self, a):
        if a == 0:
            return 1
        if a == 1:
            return 0
        for s, src in self.inv_of.items():
            if src == a:
                return s
        if a in self.inv_of:
            return self.inv_of[a]
        return self.nand(a, a)

    def AND(self, *xs):
        acc = xs[0]
        for x in xs[1:]:
            acc = self.NOT(self.nand(acc, x))
        return acc

    def OR(self, *xs):
        acc = xs[0]
        for x in xs[1:]:
            acc = self.nand(self.NOT(acc), self.NOT(x))
        return acc

    def XOR(self, a, b):
        n = self.nand(a, b)
        return self.nand(self.nand(a, n), self.nand(b, n))

    def hook_outputs(self, outs):
        """Make the last len(outs) gates equal outs, in order (one fresh inverter on each complement)."""
        comps = [self.NOT(o) for o in outs]
        for c in comps:
            self._new(c, c)          # forced fresh gate, never cached

    def encode(self):
        buf = bytearray()
        for a, b in self.gates:
            buf += b"\x00" + a.to_bytes(3, "big") + b.to_bytes(3, "big")
        return bytes(buf)

    def simulate(self, x):
        v = [0, 1] + [(x >> i) & 1 for i in range(self.n_in)]
        for a, b in self.gates:
            v.append(0 if (v[a] & v[b]) else 1)
        return v

    def eval_outputs(self, x, n_out):
        v = self.simulate(x)
        outs = v[len(v) - n_out:]
        return sum(bit << i for i, bit in enumerate(outs))


def build():
    n = Net(N_IN)
    E, D, F, A, T, L, H0, H1, K, Lt, C = (n.inp(i) for i in range(N_IN))
    nD, nF, nA, nT, nL = n.NOT(D), n.NOT(F), n.NOT(A), n.NOT(T), n.NOT(L)

    y0 = n.AND(E, n.OR(nD, n.AND(F, n.OR(nA, T))))
    y1 = n.AND(E, n.OR(nD, n.AND(F, A, n.OR(nT, L))))
    y2 = n.AND(E, n.OR(nD, nF, n.AND(A, n.OR(nT, nL))))
    approve = n.AND(E, D, F, A, T, L)

    # credit score bits, written from the truth table of credit_score() (checked exhaustively below)
    nK, nH1, nH0, nLt, nC = n.NOT(K), n.NOT(H1), n.NOT(H0), n.NOT(Lt), n.NOT(C)
    seasoned = n.AND(H1, H0)
    c_eff = n.AND(C, n.NOT(seasoned))          # concentration counts unless 10+ on time
    p_any = n.OR(Lt, c_eff)                     # penalty >= 1
    p_two = n.AND(Lt, c_eff)                    # penalty == 2
    p_one = n.AND(p_any, n.NOT(p_two))          # penalty == 1
    p_zero = n.NOT(p_any)
    # base: bucket 0 -> 1, bucket 1 -> 2, bucket 2/3 -> 3
    b_is1 = n.AND(nH1, nH0)
    b_is2 = n.AND(nH1, H0)
    b_is3 = H1
    # score = base - penalty (clamped)
    s_3 = n.AND(b_is3, p_zero)
    s_2 = n.OR(n.AND(b_is3, p_one), n.AND(b_is2, p_zero))
    s_1 = n.OR(n.AND(b_is3, p_two), n.AND(b_is2, p_one), n.AND(b_is1, p_zero))
    s1 = n.AND(nK, n.OR(s_3, s_2))
    s0 = n.AND(nK, n.OR(s_3, s_1))
    credit_ok = n.OR(s1, s0)

    Y0 = n.AND(y0, n.nand(approve, n.NOT(credit_ok)))
    Y1, Y2 = y1, y2
    T0 = n.AND(approve, s0)
    T1 = n.AND(approve, s1)
    n.hook_outputs([Y0, Y1, Y2, T0, T1])
    return n


def blif(n):
    names = {0: "const0", 1: "const1"}
    for i, (nm, _) in enumerate(INPUTS):
        names[2 + i] = nm
    for i in range(len(n.gates)):
        names[n.sig_of_gate(i)] = f"n{n.sig_of_gate(i)}"
    lines = [
        "# Tally CreditPolicyGate - NAND-only netlist (generated by circuit/build_credit_policy.py; do not edit)",
        f"# {N_IN} inputs -> {N_OUT} outputs, {len(n.gates)} NAND gates, combinational (no LATCH).",
        "# Inputs (bit 0 first): " + " ".join(nm for nm, _ in INPUTS),
        "# Outputs (bit 0 first): y0 y1 y2 (verdict) t0 t1 (advance tier). The last 5 gates are the outputs.",
        "# Import this BLIF into the tapeout.net canvas, or tape out credit_policy_gate.netlist.json directly.",
        ".model credit_policy_gate",
        ".inputs " + " ".join(nm for nm, _ in INPUTS),
        ".outputs " + " ".join(nm for nm, _ in OUTPUTS),
        ".names const0",
        ".names const1",
        "1",
    ]
    for i, (a, b) in enumerate(n.gates):
        lines += [f".names {names[a]} {names[b]} {names[n.sig_of_gate(i)]}", "0- 1", "-0 1"]
    first_out = n.sig_of_gate(len(n.gates) - N_OUT)
    for k, (nm, _) in enumerate(OUTPUTS):
        lines += [f".names {names[first_out + k]} {nm}", "1 1"]
    lines.append(".end")
    return "\n".join(lines) + "\n"


def main():
    n = build()
    gates = len(n.gates)
    # exhaustive check
    rows = []
    tally = {}
    for x in range(1 << N_IN):
        v, t = reference(x)
        want = pack_out(v, t)
        got = n.eval_outputs(x, N_OUT)
        if got != want:
            raise SystemExit(f"MISMATCH at input {x}: netlist {got:05b} reference {want:05b}")
        tally[(v, t)] = tally.get((v, t), 0) + 1
        rows.append({
            "input": x,
            "inputHex": "0x" + x.to_bytes(2, "little").hex(),
            "outputHex": "0x" + want.to_bytes(1, "little").hex(),
            "verdict": v,
            "verdictName": VERDICTS[v],
            "tier": t,
        })
    netlist = n.encode()
    os.makedirs(os.path.join(ROOT, "circuit"), exist_ok=True)

    with open(os.path.join(ROOT, "circuit", "credit_policy_gate.blif"), "w") as f:
        f.write(blif(n))

    meta = {
        "name": "Tally CreditPolicyGate",
        "version": "v4",
        "nIn": N_IN, "nOut": N_OUT, "nState": 0, "gates": gates,
        "inputs": [{"bit": i, "name": nm, "meaning": m} for i, (nm, m) in enumerate(INPUTS)],
        "outputs": [{"bit": i, "name": nm, "meaning": m} for i, (nm, m) in enumerate(OUTPUTS)],
        "verdicts": VERDICTS, "tiers": TIERS,
        "packing": "LSB-first per byte: bit i is (byte[i>>3] >> (i&7)) & 1",
        "netlistEncoding": "NAND 0x00 + a:u24be + b:u24be; signal 0=const0, 1=const1, inputs start at 2; eval() returns the last nOut gate signals",
        "netlistBytes": len(netlist),
        "netlistHex": "0x" + netlist.hex(),
    }
    with open(os.path.join(ROOT, "circuit", "credit_policy_gate.netlist.json"), "w") as f:
        json.dump(meta, f, indent=2)

    with open(os.path.join(ROOT, "circuit", "test_vectors.json"), "w") as f:
        json.dump({
            "circuit": "Tally CreditPolicyGate v4",
            "nIn": N_IN, "nOut": N_OUT, "gates": gates,
            "inputOrder": [nm for nm, _ in INPUTS],
            "outputOrder": [nm for nm, _ in OUTPUTS],
            "count": len(rows),
            "summary": {f"{VERDICTS[v]} / tier {TIERS[t]}": c for (v, t), c in sorted(tally.items())},
            "vectors": rows,
        }, f, indent=1)

    sol = [
        "// SPDX-License-Identifier: MIT",
        "pragma solidity ^0.8.24;",
        "",
        "/// @notice Generated by circuit/build_credit_policy.py - do not edit by hand.",
        f"/// @dev Tally CreditPolicyGate: {N_IN} inputs, {N_OUT} outputs, {gates} NAND gates, TAP-02 NAND cell encoding.",
        "library CreditPolicyNetlist {",
        f"    uint32 internal constant N_IN = {N_IN};",
        f"    uint32 internal constant N_OUT = {N_OUT};",
        f"    uint32 internal constant GATES = {gates};",
        f"    bytes internal constant NETLIST = hex\"{netlist.hex()}\";",
        "}",
        "",
    ]
    with open(os.path.join(ROOT, "contracts", "src", "CreditPolicyNetlist.sol"), "w") as f:
        f.write("\n".join(sol))

    print(f"OK: {gates} NAND gates, {len(netlist)} netlist bytes, {len(rows)}/{len(rows)} inputs match the reference.")
    for (v, t), c in sorted(tally.items()):
        print(f"  {VERDICTS[v]:<26} tier {TIERS[t]:<10} {c:5d} inputs")


if __name__ == "__main__":
    main()
