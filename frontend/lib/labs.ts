/** One catalogue feeds the navigation and the laboratory index. */
export const LAB_GROUPS = [
  { name: "Orbits", labs: [
    { title: "Orbital elements", href: "/tools/orbital-elements", summary: "Turn a position and velocity into an orbit, or build the state from its elements." },
    { title: "Maneuvers", href: "/tools/maneuver-analysis", summary: "Compare Hohmann, bi-elliptic and plane-change burns, then replay each one." },
    { title: "Propagation", href: "/tools/orbit-propagation", summary: "Follow an Earth orbit through time and measure the numerical error." },
    { title: "Perturbations", href: "/tools/perturbations", summary: "Switch on oblateness, drag, the Moon or the Sun and watch the orbit drift." },
  ] },
  { name: "Earth operations", labs: [
    { title: "Ground tracks", href: "/tools/ground-tracks", summary: "See where a satellite passes and when a ground station can contact it." },
    { title: "Eclipse & power", href: "/tools/eclipse-power", summary: "Find every eclipse and check that the battery survives the dark." },
    { title: "Rendezvous", href: "/tools/rendezvous", summary: "Plan a two-burn approach to another spacecraft and test its passive safety." },
    { title: "Orbit determination", href: "/tools/orbit-determination", summary: "Fit an orbit to simulated station tracking and watch its uncertainty grow." },
    { title: "Collision avoidance", href: "/tools/conjunction", summary: "Compute the probability of a collision and size the smallest burn that avoids it." },
    { title: "Lifetime & disposal", href: "/tools/orbit-lifetime", summary: "Predict when drag brings a satellite down and plan the burn that meets the 5-year rule." },
  ] },
  { name: "Interplanetary", labs: [
    { title: "Earth–Mars transfers", href: "/tools/earth-mars", summary: "Search launch windows with a porkchop plot and inspect any transfer." },
    { title: "Venus gravity assist", href: "/tools/gravity-assist", summary: "Route through Venus and compare the cost with flying direct." },
    { title: "Low-thrust transfer", href: "/tools/low-thrust", summary: "Optimize an ion-engine flight: when to thrust, when to coast, how much xenon." },
    { title: "Mars arrival", href: "/tools/mars-arrival", summary: "Aim on the B-plane, then trade a large capture burn for months of aerobraking." },
    { title: "Delivery accuracy", href: "/tools/dispersion", summary: "Launch a thousand imperfect spacecraft and see where they reach Mars." },
  ] },
  { name: "Cislunar", labs: [
    { title: "Sun, Earth and Moon", href: "/tools/sun-earth-moon", summary: "See where the Earth and Moon are right now, or on any date, lit by the Sun." },
    { title: "Earth–Moon transfers", href: "/tools/lunar-transfer", summary: "Compare a 4-day direct flight with a months-long low-energy route, and scan the month for the cheapest day." },
    { title: "Earth–Moon orbits", href: "/tools/cislunar", summary: "Find halo, NRHO and Lyapunov orbits, see how fast errors grow and what holding them costs." },
    { title: "Lunar landing", href: "/tools/lunar-landing", summary: "Fly a guided powered descent and see what an altitude error does to the landing." },
    { title: "Moon mission budget", href: "/tools/moon-mission", summary: "Join transfer, orbit insertion and landing into one Δv and mass budget." },
  ] },
] as const;
