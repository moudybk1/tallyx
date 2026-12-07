// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";

interface ILaunchpadV2 {
    function sessions(bytes32 folderKey)
        external
        view
        returns (address owner, bytes32 root, uint256 totalBytes, uint256 written, uint256 expires, uint256 id);
    function appendChunk(string calldata folder, string calldata path, uint256 expectIndex, bytes calldata data) external;
    function finish(string calldata folder) external;
}

interface ISiteRegistryRead {
    function fileInfo(address container, string calldata path)
        external
        view
        returns (uint32 size, string memory contentType, bytes32 sha256Hash, uint40 updatedAt, uint256 chunkCount);
}

/// @notice Finishes a DeWEB Launchpad upload that stopped part way (its relayer ran out of gas): appends the chunks of
///         app/dist/index.html that are still missing and calls finish. LaunchpadV2 lets any wallet do this while the
///         signed session is live (one hour after the submit); this script pays the gas from the deployer.
///         It refuses unless the local file is exactly the one the session and the registry expect.
contract ResumeLaunchpad is Script {
    ILaunchpadV2 constant LAUNCHPAD = ILaunchpadV2(0x8385eA7f8040636Df7A112365b95C38D1880e903);
    ISiteRegistryRead constant REGISTRY = ISiteRegistryRead(0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6);
    address constant CONTAINER = 0x985221C6757805a67DA97b727D3d62de02fBDD79; // circuit #10's DeWEB container
    uint256 constant CHUNK = 24_000;

    function run() external {
        string memory folder = vm.envOr("FOLDER", string("tally"));
        bytes memory site = vm.readFileBinary("../app/dist/index.html");
        (,, uint256 total, uint256 written, uint256 expires,) = LAUNCHPAD.sessions(keccak256(bytes(folder)));
        (,, bytes32 hash,,) = REGISTRY.fileInfo(CONTAINER, string.concat(folder, "/index.html"));
        require(block.timestamp < expires, "The upload session has expired: launch again from the Launchpad page");
        require(total == site.length && hash == sha256(site), "app/dist/index.html is not the file that was signed");
        // every chunk but the last is full, so a stop between chunks leaves `written` on a chunk boundary, unless all of
        // them are in and only finish is missing
        require(written == total || written % CHUNK == 0, "The upload stopped inside a chunk");
        console2.log("Bytes written / total:", written, total);

        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast();
        if (written < total) {
            for (uint256 i = written / CHUNK; i * CHUNK < site.length; i++) {
                LAUNCHPAD.appendChunk(folder, "index.html", i, slice(site, i));
            }
        }
        LAUNCHPAD.finish(folder);
        vm.stopBroadcast();
        console2.log(string.concat("Done: https://10-2-101.tapekit.org/", folder, "/"));
    }

    function slice(bytes memory data, uint256 i) internal pure returns (bytes memory out) {
        uint256 start = i * CHUNK;
        uint256 end = start + CHUNK > data.length ? data.length : start + CHUNK;
        out = new bytes(end - start);
        for (uint256 j = 0; j < out.length; j++) out[j] = data[start + j];
    }
}
