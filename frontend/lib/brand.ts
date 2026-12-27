/** The product name lives here only, so that it can change in one place. */
export const BRAND = "Trajectarium";
export const TAGLINE = "A spaceflight workbench";
export const DOWNLOADS = "https://github.com/Alpy00/astrodynamics-workbench/releases/latest";
/** Address of the calculation server. Empty on your own computer, where the page and the server share one. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
/** The web version calls a server elsewhere, which sleeps while nobody uses it. */
export const HOSTED = API_URL !== "";
