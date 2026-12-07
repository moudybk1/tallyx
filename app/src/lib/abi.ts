import { parseAbi } from 'viem';

// Human-readable ABIs. scripts/check-abi.mjs compares every selector with the compiled contracts.
export const ERC20_ABI = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function faucet(uint256 amount)',
]);

export const ADAPTER_ABI = parseAbi([
  'function evaluate(uint256 inputBits) view returns (uint8 verdict, uint8 tier)',
  'function processorAddress() view returns (address)',
  'function circuitId() view returns (uint256)',
  'function isLiveTapeOut() pure returns (bool)',
  'function verifyPinnedNetlist() view returns (bool)',
]);

export const TALLY_ABI = parseAbi([
  'struct Invoice { uint256 id; address supplier; address client; uint256 faceValue; uint256 advanceAmount; uint256 lpYieldFee; uint256 protocolFee; uint64 createdAt; uint64 dueDate; uint64 fundedAt; uint64 settledAt; bytes32 docCommitment; string storageRef; uint8 pricingTier; uint8 advanceTier; bool overdueMarked; uint8 status; }',
  'struct VaultMetrics { uint256 tvl; uint256 availLiq; uint256 deployed; uint256 utilBps; uint256 sharePrice; uint256 yieldDist; uint256 latePenalties; uint256 protoFees; uint256 badDebt; uint256 invoiceCount; uint256 overdue; uint256 recovered; }',

  'function getVaultMetrics() view returns (VaultMetrics m)',
  'function getInvoicesRange(uint256 _startId, uint256 _limit) view returns (Invoice[] list)',
  'function getInvoice(uint256 _id) view returns (Invoice)',
  'function disputeReason(uint256 id) view returns (string)',
  'function getClientProfile(address client) view returns (uint256 creditLimit, uint256 activeExposure, uint32 onTimeCount, uint32 lateCount, uint32 defaultCount, bool lastWasLate, uint256 onTimeVolume)',
  'function evaluateInvoiceDetailed(uint256 _id) view returns (uint8 verdict, uint8 tier, uint256 inputBits, uint256 advanceIfApproved, address processorAddr, uint256 circuitId, bool liveTapeOut)',
  'function previewSettlement(uint256 _id) view returns (uint256 daysLate, uint256 baseLpYield, uint256 latePenaltyToLp, uint256 protocolFee, uint256 finalSupplierRebate)',
  'function shareBalance(address lp) view returns (uint256)',
  'function totalShares() view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function convertToShares(uint256 assets) view returns (uint256)',
  'function owner() view returns (address)',
  'function usdt() view returns (address)',
  'function circuitAdapter() view returns (address)',
  'function circuitFrozen() view returns (bool)',
  'function pendingAdapter() view returns (address)',
  'function pendingAdapterEta() view returns (uint64)',

  'function deposit(uint256 assets) returns (uint256 shares)',
  'function withdraw(uint256 shares) returns (uint256 assets)',
  'function createInvoice(address _client, uint256 _faceValue, uint64 _dueDate, bytes32 _docCommitment, string _storageRef) returns (uint256 invoiceId)',
  'function acceptInvoice(uint256 _id, bytes32 _docSha256)',
  'function disputeInvoice(uint256 _id, string _reason)',
  'function cancelInvoice(uint256 _id)',
  'function requestAdvance(uint256 _id) returns (uint8 verdict, uint8 tier)',
  'function settleInvoice(uint256 _id)',
  'function flagOverdue(uint256 _id)',
  'function writeOffDefault(uint256 _id)',
  'function setClientCreditLimit(address _client, uint256 _creditLimit)',

  'event InvoiceCreated(uint256 indexed id, address indexed supplier, address indexed client, uint256 faceValue, uint64 dueDate, uint8 pricingTier, bytes32 docCommitment, string storageRef)',
  'event AdvanceFunded(uint256 indexed id, address indexed supplier, uint256 advanceAmount, uint8 tier)',
  'event InvoiceSettled(uint256 indexed id, address indexed payer, bool wasFactored, uint256 baseLpYield, uint256 latePenaltyToLp, uint256 protocolFee, uint256 supplierPayout)',
  'event InvoiceRecovered(uint256 indexed id, address indexed payer, uint256 amount)',
]);
