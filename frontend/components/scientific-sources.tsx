import { Sources } from "@/components/lab-page";

export function ScientificSources() {
  return <Sources items={[
    ["JPL gravitational parameters", "https://ssd.jpl.nasa.gov/astro_par.html"],
    ["JPL body dimensions", "https://ssd.jpl.nasa.gov/planets/phys_par.html"],
    ["NAIF orbital conventions", "https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/cspice/oscelt_c.html"],
    ["Astropy time scales", "https://docs.astropy.org/en/stable/time/index.html#time-deltas"],
    ["NASA transfer metrics", "https://trajbrowser.arc.nasa.gov/user_guide.php"],
  ]} />;
}
