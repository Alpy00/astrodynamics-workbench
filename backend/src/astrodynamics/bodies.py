"""Immutable metadata for supported solar-system bodies."""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Body:
    """A celestial body's stable identifiers and display properties."""

    key: str
    name: str
    plot_color: str
    mean_radius_km: float


# Volumetric mean radii in km, rounded to the precision used by NASA fact sheets.
SUN = Body("sun", "Sun", "#f3b74c", 695_700.0)
MERCURY = Body("mercury", "Mercury", "#9b938b", 2_439.4)
VENUS = Body("venus", "Venus", "#d6a552", 6_051.8)
EARTH = Body("earth", "Earth", "#5ba7d9", 6_371.0084)
MOON = Body("moon", "Moon", "#aaa9a5", 1_737.4)
MARS = Body("mars", "Mars", "#cf6a4c", 3_389.5)
JUPITER = Body("jupiter", "Jupiter", "#d0a276", 69_911.0)
SATURN = Body("saturn", "Saturn", "#d8c28e", 58_232.0)
URANUS = Body("uranus", "Uranus", "#83cbd1", 25_362.0)
NEPTUNE = Body("neptune", "Neptune", "#397bd2", 24_622.0)

SUPPORTED_BODIES = {
    body.key: body
    for body in (
        SUN,
        MERCURY,
        VENUS,
        EARTH,
        MOON,
        MARS,
        JUPITER,
        SATURN,
        URANUS,
        NEPTUNE,
    )
}

# Radius sources: https://ssd.jpl.nasa.gov/planets/phys_par.html and
# https://ssd.jpl.nasa.gov/sats/phys_par/ . Solar radius is IAU 2015 nominal.
