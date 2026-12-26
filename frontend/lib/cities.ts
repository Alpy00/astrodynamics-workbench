/** City centres to 0.01°, with the IANA time zone used to show local times. */
export interface City { name: string; latitude: number; longitude: number; zone: string }

const ROWS: [string, number, number, string][] = [
  ["Amsterdam", 52.37, 4.9, "Europe/Amsterdam"], ["Ankara", 39.93, 32.86, "Europe/Istanbul"], ["Athens", 37.98, 23.73, "Europe/Athens"],
  ["Auckland", -36.85, 174.76, "Pacific/Auckland"], ["Bangkok", 13.76, 100.5, "Asia/Bangkok"], ["Beijing", 39.9, 116.41, "Asia/Shanghai"],
  ["Berlin", 52.52, 13.41, "Europe/Berlin"], ["Bogotá", 4.71, -74.07, "America/Bogota"], ["Buenos Aires", -34.6, -58.38, "America/Argentina/Buenos_Aires"],
  ["Cairo", 30.04, 31.24, "Africa/Cairo"], ["Cape Town", -33.92, 18.42, "Africa/Johannesburg"], ["Chicago", 41.88, -87.63, "America/Chicago"],
  ["Delhi", 28.61, 77.21, "Asia/Kolkata"], ["Denver", 39.74, -104.99, "America/Denver"], ["Dubai", 25.2, 55.27, "Asia/Dubai"],
  ["Helsinki", 60.17, 24.94, "Europe/Helsinki"], ["Honolulu", 21.31, -157.86, "Pacific/Honolulu"], ["Istanbul", 41.01, 28.98, "Europe/Istanbul"],
  ["Izmir", 38.42, 27.14, "Europe/Istanbul"], ["Jakarta", -6.21, 106.85, "Asia/Jakarta"], ["Lagos", 6.52, 3.38, "Africa/Lagos"],
  ["Lima", -12.05, -77.04, "America/Lima"], ["Lisbon", 38.72, -9.14, "Europe/Lisbon"], ["London", 51.51, -0.13, "Europe/London"],
  ["Los Angeles", 34.05, -118.24, "America/Los_Angeles"], ["Madrid", 40.42, -3.7, "Europe/Madrid"], ["Mexico City", 19.43, -99.13, "America/Mexico_City"],
  ["Mumbai", 19.08, 72.88, "Asia/Kolkata"], ["Nairobi", -1.29, 36.82, "Africa/Nairobi"], ["New York", 40.71, -74.01, "America/New_York"],
  ["Oslo", 59.91, 10.75, "Europe/Oslo"], ["Paris", 48.86, 2.35, "Europe/Paris"], ["Reykjavik", 64.15, -21.94, "Atlantic/Reykjavik"],
  ["Rome", 41.9, 12.5, "Europe/Rome"], ["Santiago", -33.45, -70.67, "America/Santiago"], ["São Paulo", -23.55, -46.63, "America/Sao_Paulo"], ["Seoul", 37.57, 126.98, "Asia/Seoul"],
  ["Singapore", 1.35, 103.82, "Asia/Singapore"], ["Stockholm", 59.33, 18.07, "Europe/Stockholm"], ["Sydney", -33.87, 151.21, "Australia/Sydney"],
  ["Tokyo", 35.68, 139.69, "Asia/Tokyo"], ["Toronto", 43.65, -79.38, "America/Toronto"], ["Vienna", 48.21, 16.37, "Europe/Vienna"], ["Warsaw", 52.23, 21.01, "Europe/Warsaw"],
];
export const CITIES: City[] = ROWS.map(([name, latitude, longitude, zone]) => ({ name, latitude, longitude, zone }));

/** Towns and bases near the poles and far south. Real satellite operators keep antennas at or near most of them. */
export const REMOTE_PLACES: City[] = ([
  ["Fairbanks, Alaska", 64.84, -147.72, "America/Anchorage"], ["Inuvik, Canada", 68.36, -133.72, "America/Inuvik"], ["Kiruna, Sweden", 67.86, 20.23, "Europe/Stockholm"],
  ["McMurdo, Antarctica", -77.85, 166.67, "Antarctica/McMurdo"], ["Punta Arenas, Chile", -53.16, -70.91, "America/Punta_Arenas"], ["Svalbard, Norway", 78.22, 15.65, "Arctic/Longyearbyen"], ["Troll, Antarctica", -72.01, 2.53, "Antarctica/Troll"],
] as [string, number, number, string][]).map(([name, latitude, longitude, zone]) => ({ name, latitude, longitude, zone }));

/** Towns between high mountains, to see what hills do to a ground station. */
export const MOUNTAIN_PLACES: City[] = ([
  ["Chamonix, France", 45.92, 6.87, "Europe/Paris"], ["Hakkari, Turkey", 37.57, 43.74, "Europe/Istanbul"], ["Innsbruck, Austria", 47.27, 11.39, "Europe/Vienna"],
  ["Namche Bazaar, Nepal", 27.8, 86.71, "Asia/Kathmandu"], ["Queenstown, New Zealand", -45.03, 168.66, "Pacific/Auckland"], ["Zermatt, Switzerland", 46.02, 7.75, "Europe/Zurich"],
] as [string, number, number, string][]).map(([name, latitude, longitude, zone]) => ({ name, latitude, longitude, zone }));

/** First guess from the computer's own time zone. Nothing is looked up or sent. */
export function likelyCity(zone: string): City {
  const known = zone === "Asia/Istanbul" || zone === "Turkey" ? "Europe/Istanbul" : zone;
  return CITIES.find((city) => city.name === "Istanbul" && city.zone === known) ?? CITIES.find((city) => city.zone === known) ?? CITIES.find((city) => city.name === "London")!;
}
