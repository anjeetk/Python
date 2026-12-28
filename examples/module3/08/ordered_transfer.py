from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from threading import Lock
import faulthandler

@dataclass(slots=True)
class Account:
    key: int
    balance: int
    lock: Lock = field(default_factory=Lock, repr=False, compare=False)

def transfer(source: Account, target: Account, amount: int) -> None:
    if amount <= 0 or source.key == target.key:
        raise ValueError("invalid transfer")
    low, high = sorted((source, target), key=lambda acc: acc.key)
    with low.lock, high.lock:
        if source.balance < amount:
            raise ValueError("insufficient funds")
        source.balance -= amount
        target.balance += amount

def repeat(source: Account, target: Account) -> None:
    for _ in range(500):
        transfer(source, target, 1)

a, b = Account(1, 1000), Account(2, 1000)
faulthandler.dump_traceback_later(5, repeat=True)
try:
    with ThreadPoolExecutor(2) as pool:
        jobs = [pool.submit(repeat, a, b), pool.submit(repeat, b, a)]
        for job in jobs:
            job.result(timeout=10)
finally:
    faulthandler.cancel_dump_traceback_later()
assert (a.balance, b.balance) == (1000, 1000)
print(a.balance + b.balance)
