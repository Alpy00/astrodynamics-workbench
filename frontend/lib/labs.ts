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
    { title: "Earth–Moon transfers", href: "/tools/lunar-transfer", summary: "Compare a 4-day direct flight with a months-long low-energy route to the same lunar orbit." },
    { title: "Earth–Moon orbits", href: "/tools/cislunar", summary: "Find halo, NRHO and Lyapunov orbits, then see how fast a small error grows." },
  ] },
] as const;
