// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/**
 * @title RegistryAnchor
 * @notice Tamper-evidence notary for Carbon-Trust. Each call commits the Merkle root
 *         of a batch of registry observations (project versions + credit events).
 *         The contract never stores registry data itself — only roots — so it is cheap,
 *         privacy-preserving, and chain-agnostic. Anyone can later prove a single
 *         observation was committed at a point in time via verify().
 *
 * @dev Leaves and the tree use keccak256 with sorted pairs, matching
 *      OpenZeppelin's MerkleProof and the off-chain MerkleTree in @carbon-trust/shared.
 */
contract RegistryAnchor is Ownable {
    struct Batch {
        bytes32 root;
        uint64 leafCount;
        uint64 timestamp;
        string meta; // e.g. "verra:projects:2026-06-13T00:00Z"
    }

    uint256 public batchCount;
    mapping(uint256 => Batch) public batches;
    mapping(address => bool) public anchorers;

    event Anchored(uint256 indexed batchId, bytes32 indexed root, uint64 leafCount, string meta);
    event AnchorerSet(address indexed account, bool allowed);

    error NotAnchorer();
    error EmptyRoot();

    constructor(address initialOwner) Ownable(initialOwner) {
        anchorers[initialOwner] = true;
    }

    modifier onlyAnchorer() {
        if (!anchorers[msg.sender]) revert NotAnchorer();
        _;
    }

    /// @notice Allow/deny an address to anchor batches (e.g. your ingestion worker's key).
    function setAnchorer(address account, bool allowed) external onlyOwner {
        anchorers[account] = allowed;
        emit AnchorerSet(account, allowed);
    }

    /// @notice Commit a batch root. Returns the new batchId.
    function anchor(bytes32 root, uint64 leafCount, string calldata meta)
        external
        onlyAnchorer
        returns (uint256 batchId)
    {
        if (root == bytes32(0)) revert EmptyRoot();
        batchId = batchCount++;
        batches[batchId] = Batch({
            root: root,
            leafCount: leafCount,
            timestamp: uint64(block.timestamp),
            meta: meta
        });
        emit Anchored(batchId, root, leafCount, meta);
    }

    /// @notice Verify a single observation (leaf) was part of an anchored batch.
    function verify(uint256 batchId, bytes32 leaf, bytes32[] calldata proof)
        external
        view
        returns (bool)
    {
        return MerkleProof.verify(proof, batches[batchId].root, leaf);
    }

    function rootOf(uint256 batchId) external view returns (bytes32) {
        return batches[batchId].root;
    }
}
