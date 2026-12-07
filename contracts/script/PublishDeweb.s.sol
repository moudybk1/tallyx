// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";

interface IContainerOpener {
    function FEE() external view returns (uint256);
    function open(address circuits, uint256 tokenId) external payable;
    function accountOf(address circuits, uint256 tokenId) external view returns (address);
    function isOpened(address circuits, uint256 tokenId) external view returns (bool);
}

interface ISiteRegistry {
    function fileInfo(address container, string calldata path)
        external
        view
        returns (uint32 size, string memory contentType, bytes32 sha256Hash, uint40 updatedAt, uint256 chunkCount);
    function putFile(address container, string calldata path, string calldata contentType, bytes32 sha256Hash, bytes calldata data)
        external;
    function appendChunk(address container, string calldata path, uint256 expectIndex, bytes calldata data) external;
}

interface IDomainBinding {
    function monthlyFee() external view returns (uint256);
    function isLive(string calldata name, address container) external view returns (bool);
    function bind(string calldata name, address container, uint256 months) external payable;
}

/// @notice Serves the app from X Layer DeWEB, out of the container of the credit-policy circuit itself: opens the
///         circuit's container (a one-time 0.08 OKB), writes app/dist/index.html into it in 24,000-byte chunks
///         (gas only), and binds the name <circuit>.2.<processor number>.tape (free while monthlyFee is 0).
///         Every step already done is skipped, so a rerun after an error, or after a new build, does only what is
///         left. Contract addresses and calls follow the DeWEB SiteRegistry as other X Layer projects use it.
///
/// Env: TAPEOUT_CIRCUITS, CREDIT_POLICY_CIRCUIT_ID (contracts/.env), PROCESSOR_NUMBER (the processor's index in the
///      TapeOut factory), DEPLOYER_PRIVATE_KEY (the circuit's owner) or a forge wallet option.
contract PublishDeweb is Script {
    IContainerOpener constant OPENER = IContainerOpener(0x536adD8F30f03b69f6fbF29d425A816A0dC50106);
    ISiteRegistry constant REGISTRY = ISiteRegistry(0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6);
    IDomainBinding constant BINDING = IDomainBinding(0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9);
    uint256 constant CHUNK = 24_000;
    string constant PATH = "index.html";

    function run() external {
        address processor = vm.envAddress("TAPEOUT_CIRCUITS");
        uint256 circuitId = vm.envUint("CREDIT_POLICY_CIRCUIT_ID");
        uint256 processorNumber = vm.envUint("PROCESSOR_NUMBER");
        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        require(block.chainid == 196, "PublishDeweb is for X Layer mainnet (chain 196)");

        bytes memory site = vm.readFileBinary("../app/dist/index.html");
        bytes32 hash = sha256(site);
        uint256 chunks = (site.length + CHUNK - 1) / CHUNK;
        string memory name =
            string.concat(vm.toString(circuitId), ".2.", vm.toString(processorNumber), ".tape");
        console2.log("Site bytes / chunks:", site.length, chunks);

        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast();

        if (!OPENER.isOpened(processor, circuitId)) {
            OPENER.open{value: OPENER.FEE()}(processor, circuitId);
            console2.log("Opened the circuit's container");
        }
        address container = OPENER.accountOf(processor, circuitId);

        (,, bytes32 have,, uint256 haveChunks) = REGISTRY.fileInfo(container, PATH);
        if (have == hash && haveChunks == chunks) {
            console2.log("index.html is already this build");
        } else {
            REGISTRY.putFile(container, PATH, "text/html; charset=utf-8", hash, slice(site, 0));
            for (uint256 i = 1; i < chunks; i++) REGISTRY.appendChunk(container, PATH, i, slice(site, i));
            console2.log("Wrote index.html");
        }

        if (!BINDING.isLive(name, container)) {
            uint256 fee = BINDING.monthlyFee();
            uint256 months = fee == 0 ? 120 : 1;
            BINDING.bind{value: months * fee}(name, container, months);
            console2.log("Bound", name);
        }
        vm.stopBroadcast();

        console2.log("Container:", container);
        console2.log(
            string.concat("Site: https://", vm.toString(circuitId), "-2-", vm.toString(processorNumber), ".tapekit.org")
        );
    }

    function slice(bytes memory data, uint256 i) internal pure returns (bytes memory out) {
        uint256 start = i * CHUNK;
        uint256 end = start + CHUNK > data.length ? data.length : start + CHUNK;
        out = new bytes(end - start);
        for (uint256 j = 0; j < out.length; j++) out[j] = data[start + j];
    }
}
