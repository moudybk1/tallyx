// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockUSDT
/// @notice Minimal 6-decimal ERC-20 test stablecoin with faucet for local tests & judge demos.
contract MockUSDT {
    string public constant name = "Tally Demo USDT";
    string public constant symbol = "tUSDT-DEMO";
    uint8 public constant decimals = 6;

    /// Only the deployer mints directly (seeding a demo). Everyone else uses the capped faucet: an open mint of 2**250
    /// into the vault would overflow its share math and brick it for good.
    address public immutable minter = msg.sender;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function faucet(uint256 amount) external {
        require(amount <= 100_000 * 1e6, "FAUCET_CAP_EXCEEDED");
        _mint(msg.sender, amount);
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == minter, "MOCK_ONLY_MINTER");
        _mint(to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            require(allowed >= amount, "ERC20_ALLOWANCE");
            allowance[from][msg.sender] = allowed - amount;
        }
        _transfer(from, to, amount);
        return true;
    }

    function _mint(address to, uint256 amount) internal {
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "ERC20_ZERO_TO");
        require(balanceOf[from] >= amount, "ERC20_BALANCE");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}
