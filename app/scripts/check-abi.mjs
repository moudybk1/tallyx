// Fails if any function or event in src/lib/abi.ts is missing from, or shaped differently than, the compiled
// contracts. Run after `forge build`:  npm run check:abi
import { readFileSync } from 'node:fs';
import { parseAbi, toFunctionSelector, toEventSelector } from 'viem';

const out = (name, file = name) =>
  JSON.parse(readFileSync(new URL(`../../contracts/out/${file}.sol/${name}.json`, import.meta.url))).abi;

// Pull the three parseAbi([...]) literals out of the TypeScript source without a TS toolchain.
const src = readFileSync(new URL('../src/lib/abi.ts', import.meta.url), 'utf8');
const literal = (name) => {
  const body = src.split(`export const ${name} = parseAbi([`)[1].split(']);')[0];
  return parseAbi([...body.matchAll(/'([^']+)'/g)].map((m) => m[1]));
};

const sig = (item) => {
  const outputs = item.type === 'function' ? `->${JSON.stringify(item.outputs, (k, v) => (k === 'name' || k === 'internalType' ? undefined : v))}` : '';
  const id = item.type === 'event' ? toEventSelector(item) : toFunctionSelector(item);
  return `${id}${item.stateMutability ?? ''}${outputs}`;
};

let failed = 0;
for (const [abiName, compiled] of [
  ['ERC20_ABI', out('MockUSDT')],
  ['ADAPTER_ABI', out('TapeOutCircuitAdapter')],
  ['TALLY_ABI', out('TallyProtocol')],
]) {
  const have = new Set(compiled.filter((i) => i.type === 'function' || i.type === 'event').map(sig));
  for (const item of literal(abiName)) {
    if (item.type !== 'function' && item.type !== 'event') continue;
    if (!have.has(sig(item))) {
      failed++;
      console.error(`MISMATCH ${abiName}: ${item.name}`);
    }
  }
}
if (failed) process.exit(1);
console.log('OK: every app ABI entry matches the compiled contracts (selector, mutability, output types).');
