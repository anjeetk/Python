import numpy as np

matrix = np.arange(12, dtype=np.float64).reshape(3, 4)
for name, view in (("base", matrix), ("transpose", matrix.T),
                   ("step", matrix[:, ::2]), ("gather", matrix[:, [0, 2]])):
    print(name, view.shape, view.strides, np.shares_memory(matrix, view))
assert np.shares_memory(matrix, matrix.T)
assert not np.shares_memory(matrix, matrix[:, [0, 2]])
