"""Domain-specific errors raised by the scientific core."""


class AstrodynamicsError(Exception):
    """Base class for a calculation that cannot produce a valid physical result."""


class EphemerisError(AstrodynamicsError):
    """Raised when a requested ephemeris state cannot be evaluated."""


class LambertSolutionError(AstrodynamicsError):
    """Raised when the selected Lambert branch has no usable numerical solution."""


class PropagationError(AstrodynamicsError):
    """Raised when numerical two-body propagation fails."""


class ValidationError(AstrodynamicsError):
    """Raised when scientific inputs violate a domain constraint."""


class TransferNotFoundError(AstrodynamicsError):
    """Raised when no trajectory in a search can be corrected onto every target condition."""
