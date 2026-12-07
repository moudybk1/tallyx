# 04 — User flows and state machine (V4)

## Invoice states

```text
CREATED ──accept(sha256)──► ACCEPTED ──requestAdvance (circuit 011)──► FUNDED ──settle──► SETTLED
   │                           │  └──settle (never factored, 100 % to supplier)──────────► SETTLED
   └──dispute──► DISPUTED ◄────┘
FUNDED ──(late) flagOverdue: principal out of share price, still FUNDED
FUNDED ──(due + 30 days) writeOffDefault──► DEFAULTED ──settle (recovery, all to LPs)──► SETTLED
```

## Client record (feeds the circuit)
* on-time settlement of a **factored** invoice → `onTimeCount + 1`, `lastWasLate = false`
* late settlement of a factored invoice → `lateCount + 1`, `lastWasLate = true`
* invoices paid without an advance do not count (no history from cycling money the vault never risked)
* write-off → `defaultCount + 1` (circuit bit K = 1 for every later invoice of this client)
* recovery → `lateCount + 1`, `lastWasLate = true`

## Flows
1. **LP deposit** → shares at the current price.
2. **Supplier registers an invoice** → browser encrypts the PDF, downloads `<ref>.tally.json`, calls
   `createInvoice(client, face, due, keccak256(sha256(pdf)), ref)`, shows the payment link with `#inv=&k=`.
3. **Client accepts** → opens the link, loads the `.tally.json`, decrypts locally, checks the commitment, calls
   `acceptInvoice(id, sha256(pdf))`.
4. **Supplier draws** → `requestAdvance(id)`: 11 bits → circuit → verdict + tier → advance of face × 70/80/90 %, within
   the client's credit line. Any other verdict reverts with its code.
5. **Client pays** → `settleInvoice(id)`: waterfall, client record updated, share price rises.
6. **Keeper actions** (anyone) → `flagOverdue(id)` after the due date; `writeOffDefault(id)` after 30 more days.
