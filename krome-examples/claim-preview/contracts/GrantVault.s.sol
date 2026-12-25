// SPDX-License-Identifier: MIT
pragma solidity ^0.8.4;

/// Holds one contributor's ETH grant. It unlocks in equal monthly steps, and
/// nothing can be claimed before the cliff.
contract GrantVault {
    uint256 public constant MONTH = 30 days;

    address payable public immutable contributor;
    uint256 public immutable monthly;
    uint256 public immutable start;
    uint256 public immutable months;
    uint256 public immutable cliffMonths;

    uint256 public claimedMonths;

    event Claimed(uint256 amount);

    error NotContributor(address caller);
    error CliffNotReached(uint256 cliffEndsAt);
    error NothingToClaim(uint256 nextUnlockAt);
    error FullyClaimed();
    error PaymentFailed();

    constructor(address payable contributor_, uint256 start_, uint256 months_, uint256 cliffMonths_) payable {
        contributor = contributor_;
        start = start_;
        months = months_;
        cliffMonths = cliffMonths_;
        monthly = msg.value / months_;
    }

    /// Pays every unlocked month that has not been claimed yet.
    function claim() external returns (uint256 amount) {
        if (msg.sender != contributor) revert NotContributor(msg.sender);
        if (claimedMonths == months) revert FullyClaimed();

        uint256 cliffEndsAt = start + cliffMonths * MONTH;
        if (block.timestamp < cliffEndsAt) revert CliffNotReached(cliffEndsAt);

        uint256 unlocked = (block.timestamp - start) / MONTH;
        if (unlocked > months) unlocked = months;
        if (unlocked == claimedMonths) revert NothingToClaim(start + (unlocked + 1) * MONTH);

        amount = (unlocked - claimedMonths) * monthly;
        claimedMonths = unlocked;
        emit Claimed(amount);

        (bool paid,) = contributor.call{value: amount}("");
        if (!paid) revert PaymentFailed();
    }
}
