// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";

struct FileMeta {
    string path;
    string contentType;
    bytes32 sha256Hash;
    uint32 size;
}

interface ILaunchpadV2 {
    function sessions(bytes32 folderKey)
        external
        view
        returns (address owner, bytes32 root, uint256 totalBytes, uint256 written, uint256 expires, uint256 id);
    function writeFile(string calldata folder, FileMeta calldata f, bytes32[] calldata proof, bytes calldata data)
        external;
    function appendChunk(string calldata folder, string calldata path, uint256 expectIndex, bytes calldata data) external;
    function finish(string calldata folder) external;
}

/// @notice Finishes a DeWEB Launchpad upload of app/dist/index.html that its relayer could not pay for: writes the
///         first chunk if it is missing, appends the rest and calls finish. LaunchpadV2 lets any wallet do this while
///         the signed session is live (one hour after the submit); this script pays the gas from the deployer.
///         For a one-file site the signed manifest root is the file's own leaf, so the script checks that the local
///         file is exactly the one that was signed before it sends anything.
contract ResumeLaunchpad is Script {
    ILaunchpadV2 constant LAUNCHPAD = ILaunchpadV2(0x8385eA7f8040636Df7A112365b95C38D1880e903);
    uint256 constant CHUNK = 24_000;

    function run() external {
        string memory folder = vm.envOr("FOLDER", string("tally"));
        bytes memory site = vm.readFileBinary("../app/dist/index.html");
        FileMeta memory f = FileMeta("index.html", "text/html; charset=utf-8", sha256(site), uint32(site.length));
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(f.path, f.contentType, f.sha256Hash, f.size))));

        (, bytes32 root, uint256 total, uint256 written, uint256 expires,) = LAUNCHPAD.sessions(keccak256(bytes(folder)));
        require(block.timestamp < expires, "No live upload session: sign the update on the Launchpad page first");
        require(root == leaf && total == site.length, "app/dist/index.html is not the file that was signed");
        // every chunk but the last is full, so a stop between chunks leaves `written` on a chunk boundary, unless all of
        // them are in and only finish is missing
        require(written == total || written % CHUNK == 0, "The upload stopped inside a chunk");
        console2.log("Bytes written / total:", written, total);

        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast();
        if (written == 0) {
            LAUNCHPAD.writeFile(folder, f, new bytes32[](0), slice(site, 0));
            written = site.length < CHUNK ? site.length : CHUNK;
        }
        for (uint256 i = written / CHUNK; written < total && i * CHUNK < site.length; i++) {
            LAUNCHPAD.appendChunk(folder, "index.html", i, slice(site, i));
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
