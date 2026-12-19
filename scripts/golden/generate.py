#!/usr/bin/env python3
"""
Independent expected results for Manshya's money calculations.

Written separately from the TypeScript code, in Python with exact decimal and integer arithmetic, from the rules as
stated (not from the TypeScript). tests/golden.test.mjs checks the application's functions against the file this
writes. Regenerate only when a rule changes on purpose:

    python3 scripts/golden/generate.py > tests/golden/financial-vectors.json

Fixed seed, so the file is reproducible.
"""
import json
import random
from fractions import Fraction
from decimal import Decimal, getcontext, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP

getcontext().prec = 60
rng = random.Random(20261219)
SCALE = Decimal(10) ** 8


def ceil_div(a, b):
    return -((-a) // b)


def fmt_rate(d):
    """A rate with at most 8 decimals, trailing zeros removed (as treasury writes it)."""
    q = d.quantize(Decimal('0.00000001'))
    s = format(q, 'f')
    if '.' in s:
        s = s.rstrip('0').rstrip('.')
    return s


def rand_rate():
    kind = rng.random()
    if kind < 0.3:   # ZMW per ZAR style, around 1.3 to 1.6
        d = Decimal(rng.randint(100000000, 200000000)) / SCALE
    elif kind < 0.6:  # ZAR per ZMW, around 0.6 to 0.8
        d = Decimal(rng.randint(50000000, 90000000)) / SCALE
    elif kind < 0.9:  # foreign cash per kwacha, small
        d = Decimal(rng.randint(1000000, 6000000)) / SCALE
    else:             # edge: short rates
        d = Decimal(rng.choice(['1', '0.5', '2', '0.1', '0.03650000', '27.4', '0.00000001', '999999.99999999']))
    return fmt_rate(d)


def fx_quote(rate, bps, minimum, send):
    r = Decimal(rate)
    fee = max(minimum, ceil_div(send * bps, 10000))
    receive = int((Decimal(send) * r).to_integral_value(rounding=ROUND_FLOOR))
    return {'fee': fee, 'debitAmount': send + fee, 'receiveAmount': receive}


def cash_quote(rate, bps, minimum, cash, atm_fee):
    r = Decimal(rate)
    cost = int((Decimal(cash) / r).to_integral_value(rounding=ROUND_CEILING))
    fx_fee = max(minimum, ceil_div(cost * bps, 10000))
    return {'cost': cost, 'fxFee': fx_fee, 'atmFee': atm_fee, 'debitAmount': cost + fx_fee + atm_fee}


def inverse_rate(rate):
    """1 / rate, rounded half up to 8 decimals."""
    return fmt_rate((Decimal(1) / Decimal(rate)).quantize(Decimal('0.00000001'), rounding=ROUND_HALF_UP))


def loan_instalment(principal, months, yearly_pct):
    """Exact rational arithmetic (a decimal approximation of (1 + r)^-n can push an exact integer over a ngwee)."""
    r = Fraction(str(yearly_pct)) / 1200
    if r == 0:
        return ceil_div(principal, months)
    x = principal * r / (1 - (1 + r) ** (-months))
    return -((-x.numerator) // x.denominator)


def monthly_interest(opening, rows, days, rate_pct):
    """Daily closing balances added up, times the yearly rate / 365, rounded down (rows: (day_index, balance_after))."""
    bal, total, i = opening, 0, 0
    rows = sorted(rows)
    for d in range(days):
        while i < len(rows) and rows[i][0] <= d:
            bal = rows[i][1]
            i += 1
        total += bal
    return int((Decimal(total) * Decimal(str(rate_pct)) / 100 / 365).to_integral_value(rounding=ROUND_FLOOR))


out = {'generatedBy': 'scripts/golden/generate.py', 'fxQuote': [], 'cashQuote': [], 'inverseRate': [], 'atmFee': [], 'loanInstalment': [], 'monthlyInterest': []}

for _ in range(400):
    rate = rand_rate()
    bps = rng.choice([0, 0, 25, 50, 75, 100, 150, 250, 999, 1000, rng.randint(0, 1000)])
    minimum = rng.choice([0, 0, 100, 500, 1000, rng.randint(0, 1000000)])
    send = rng.choice([1, 99, 100, 101, 9999, 10000, 12345, 100000, rng.randint(1, 10**9), rng.randint(1, 10**12)])
    if Decimal(send) * Decimal(rate) > Decimal(2 ** 53 - 1) or send + max(minimum, ceil_div(send * bps, 10000)) > 2 ** 53 - 1:
        continue
    out['fxQuote'].append({'rate': rate, 'feeBps': bps, 'feeMinimum': minimum, 'sendAmount': send, 'expected': fx_quote(rate, bps, minimum, send)})

for _ in range(400):
    rate = rand_rate()
    if Decimal(rate) < Decimal('0.0001'):
        continue
    bps = rng.choice([0, 50, 100, 250, rng.randint(0, 1000)])
    minimum = rng.choice([0, 500, rng.randint(0, 100000)])
    cash = rng.choice([1000, 2000, 5000, 10000, 50000, rng.randint(1, 10**7)]) * rng.choice([1, 100])
    atm = rng.choice([0, 500, 1500, rng.randint(0, 5000)])
    exp = cash_quote(rate, bps, minimum, cash, atm)
    if exp['debitAmount'] > 2 ** 53 - 1:
        continue
    out['cashQuote'].append({'rate': rate, 'feeBps': bps, 'feeMinimum': minimum, 'cashAmount': cash, 'atmFee': atm, 'expected': exp})

for _ in range(200):
    rate = rand_rate()
    out['inverseRate'].append({'rate': rate, 'expected': inverse_rate(rate)})

for _ in range(200):
    fixed = rng.choice([0, 500, rng.randint(0, 10000)])
    bps = rng.choice([0, 1, 50, 100, rng.randint(0, 1000)])
    base = rng.choice([1, 100, 9999, rng.randint(1, 10**9)])
    out['atmFee'].append({'fixed': fixed, 'bps': bps, 'base': base, 'expected': fixed + ceil_div(base * bps, 10000)})

cases = [(120000, 12, 24), (100000, 6, 0), (5000, 1, 60), (1, 60, 60), (12965400, 36, 18.5), (50000, 3, 0.01), (999999999, 60, 59.99)]
# Exact whole-ngwee instalments, where floating point rounded up one ngwee too many.
cases += [(120000, 1, 1.25), (120000, 1, 2.5), (120000, 1, 3.5), (120000, 1, 4.25), (120000, 1, 4.5), (5000, 1, 60), (1234567, 1, 12)]
for _ in range(400):
    cases.append((rng.randint(1000, 10**9), rng.randint(1, 60), rng.choice([0, 0.5, 1, 7.25, 12, 18, 24, 29.9, 36, 48, 60, round(rng.uniform(0, 60), 2)])))
for p, n, pct in cases:
    out['loanInstalment'].append({'principal': p, 'termMonths': n, 'yearlyRatePct': pct, 'expected': loan_instalment(p, n, pct)})

for _ in range(200):
    days = rng.choice([28, 29, 30, 31])
    opening = rng.randint(0, 10**9)
    rows = sorted({(rng.randint(0, days - 1), rng.randint(0, 10**9)) for _ in range(rng.randint(0, 12))})
    pct = rng.choice([0.5, 1, 2.25, 3.5, 4.75, 7, 10, 12.5, 30, round(rng.uniform(0, 30), 2)])
    out['monthlyInterest'].append({'opening': opening, 'rows': [{'day': d, 'balanceAfter': b} for d, b in rows], 'days': days, 'ratePct': pct, 'expected': monthly_interest(opening, rows, days, pct)})

print(json.dumps(out, indent=1))
