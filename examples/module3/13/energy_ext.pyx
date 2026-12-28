from libc.math cimport fabs, isfinite
cimport cython

@cython.boundscheck(False)
@cython.wraparound(False)
cdef double reduce_energy(const double[::1] x, double cap) noexcept nogil:
    cdef Py_ssize_t i
    cdef double v, total = 0.0
    for i in range(x.shape[0]):
        v = fabs(x[i])
        if not isfinite(v):
            return -1.0
        if v > cap:
            v = cap
        total += v * v
    return total

def energy(const double[::1] x not None, double cap):
    cdef double result
    if not isfinite(cap) or cap <= 0:
        raise ValueError("invalid cap")
    with nogil:
        result = reduce_energy(x, cap)
    if result < 0:
        raise ValueError("invalid sample")
    return result
