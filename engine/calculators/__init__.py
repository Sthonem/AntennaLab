"""Importing this package registers every calculator via its ``@register``.

To add an antenna: drop a new module here and import it below.
"""
from . import (wavelength, dipole, monopole, microstrip_patch,  # noqa: F401
               yagi, helical, horn, array)
