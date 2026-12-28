import argparse
from collections.abc import Sequence

from batchmeter import total


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="batchmeter")
    parser.add_argument("counts", type=int, nargs="+")
    args = parser.parse_args(argv)
    try:
        print(total(args.counts))
    except ValueError as error:
        parser.error(str(error))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
