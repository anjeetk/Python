import numpy as np
from numpy.typing import NDArray

type Matrix = NDArray[np.float64]

def nearest(rows: Matrix, centers: Matrix, block: int = 128) -> NDArray[np.intp]:
    if rows.ndim != 2 or centers.ndim != 2:
        raise ValueError("expected matrices")
    if rows.shape[1] != centers.shape[1] or not len(centers) or block < 1:
        raise ValueError("invalid shape or block")
    if rows.dtype != np.float64 or centers.dtype != np.float64:
        raise TypeError("expected float64")
    if not np.isfinite(centers).all():
        raise ValueError("nonfinite centroid")
    labels = np.empty(len(rows), dtype=np.intp)
    scratch = np.empty((min(block, len(rows)), *centers.shape), dtype=np.float64)
    with np.errstate(over="raise", invalid="raise"):
        for start in range(0, len(rows), block):
            batch = rows[start:start + block]
            if not np.isfinite(batch).all():
                raise ValueError("nonfinite sample")
            delta = scratch[:len(batch)]
            np.subtract(batch[:, None, :], centers[None, :, :], out=delta)
            np.square(delta, out=delta)
            distances = delta.sum(axis=2)
            labels[start:start + len(batch)] = distances.argmin(axis=1)
    return labels

rng = np.random.default_rng(42)
samples = rng.normal(size=(513, 8))[:, ::2]
centers = rng.normal(size=(12, 4))
labels = nearest(samples, centers, block=32)
expected = np.array([min(range(len(centers)),
                         key=lambda j: sum((float(x)-float(y))**2
                                           for x, y in zip(row, centers[j])))
                     for row in samples])
np.testing.assert_array_equal(labels, expected)
assert nearest(samples[:0], centers).size == 0
print(samples.shape, samples.strides, labels.shape)
