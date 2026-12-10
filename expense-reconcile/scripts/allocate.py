#!/usr/bin/env python3
"""Allocate a signed amount in integer minor units using confirmed integer weights."""

import argparse


def allocate(amount, weights):
    if not weights or any(w < 0 for w in weights) or not sum(weights):
        raise ValueError("weights must be nonnegative and at least one must be positive")

    denominator = sum(weights)
    quotients = [divmod(abs(amount) * weight, denominator) for weight in weights]
    shares = [whole for whole, remainder in quotients]
    # Stable ordering assigns equal remainders to earlier participants.
    order = sorted(range(len(weights)), key=lambda i: -quotients[i][1])
    for i in order[:abs(amount) - sum(shares)]:
        shares[i] += 1
    return [-share for share in shares] if amount < 0 else shares


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("amount", type=int, help="integer cents, or the currency's minor units")
    parser.add_argument("weights", type=int, nargs="+", help="one weight per participant in agreed order")
    args = parser.parse_args()
    try:
        shares = allocate(args.amount, args.weights)
    except ValueError as error:
        parser.error(str(error))
    print(*shares)


if __name__ == "__main__":
    main()
