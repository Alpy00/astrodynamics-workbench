/**
 * One catalogue feeds the navigation, the home page, the module index and every page header.
 * `question`, `what`, `how` and `tryIt` are written for someone who has never studied orbits.
 * Technical detail belongs in the "Go deeper" part of each page, not here.
 */
import { MISSIONS } from "@/lib/missions";

export interface Module { title: string; href: string; question: string; what: string; how: string; tryIt: string }
export interface ModuleGroup { id: GroupId; name: string; short: string; tagline: string; range: string; labs: Module[] }
export type GroupId = "basics" | "earth" | "moon" | "planets" | "missions";

const REPLAY = "/tools/mission-replay";

export const GROUPS: ModuleGroup[] = [
  { id: "basics", name: "Orbit basics", short: "Orbit basics", tagline: "How things stay up, and how to move them", range: "Any distance", labs: [
    { title: "Orbit gallery", href: "/tools/orbit-gallery",
      question: "Which paths around the Earth and the Moon are special, and why?",
      what: "Shows sixteen orbits that are useful or simply strange, from the space station's circle to a figure-of-eight between the Earth and the Moon.",
      how: "Each path is computed from gravity, not drawn by hand. You can watch it from space or from the turning ground below, where the same path looks completely different.",
      tryIt: "Open Molniya and switch to the view from the ground. Then change its tilt and see the orbit slowly swing out of place." },
    { title: "Orbital elements", href: "/tools/orbital-elements",
      question: "What path is this spacecraft on?",
      what: "Takes where a spacecraft is and how fast it moves, and tells you the whole path it will follow.",
      how: "One position and one speed are enough to fix an orbit. Six numbers then describe it: its size, how stretched it is, how it is tilted, and where the spacecraft is on it.",
      tryIt: "Pick an example, then raise the speed a little. The far side of the orbit moves out a lot." },
    { title: "Maneuvers", href: "/tools/maneuver-analysis",
      question: "How do you get from one orbit to another?",
      what: "Compares ways to climb to a higher orbit or tilt an orbit, and how much engine work each one costs.",
      how: "An engine burn changes speed, and that changes the opposite side of the orbit. Two short burns are usually enough to move to a new circle.",
      tryIt: "Make the target orbit very high and compare the two-burn route with the three-burn one." },
    { title: "Propagation", href: "/tools/orbit-propagation",
      question: "Where will the spacecraft be tomorrow?",
      what: "Moves a spacecraft forward in time and shows how far you can trust the answer.",
      how: "The computer takes many small steps. An exact formula gives the true answer for this simple case, so the error of the steps can be measured.",
      tryIt: "Loosen the accuracy setting and watch the error grow." },
    { title: "Perturbations", href: "/tools/perturbations",
      question: "What slowly pushes an orbit out of shape?",
      what: "Adds the small pulls that a simple orbit ignores: the Earth's bulge, thin air, the Moon and the Sun.",
      how: "Each effect is tiny, but it acts all the time. Switch them on one by one to see what each does over hours and days.",
      tryIt: "Turn on only the Earth's bulge. The orbit keeps its shape but slowly turns." },
  ] },
  { id: "earth", name: "Around the Earth", short: "Earth", tagline: "Keeping satellites useful, powered and safe", range: "200 to 100,000 km up", labs: [
    { title: "Satellite passes", href: "/tools/ground-tracks",
      question: "When does a satellite pass over you?",
      what: "Tells you when to look up, in which direction and for how long, for the Space Station and other real satellites.",
      how: "It uses today's public orbit data. A satellite is easy to see when it is still in sunlight while your own sky is already dark.",
      tryIt: "Choose your city and go outside for the next visible pass of the Space Station." },
    { title: "Ground stations", href: "/tools/ground-stations",
      question: "How long is your satellite out of reach?",
      what: "Shows when your antennas on the ground can talk to a satellite, and how long the silence lasts in between.",
      how: "An antenna sees a low satellite for only a few minutes per lap. Several antennas help when they see different laps, so the right place matters more than the number.",
      tryIt: "Add a second station next door, then one on the other side of the world. Only one of them helps." },
    { title: "Link budget", href: "/tools/link-budget",
      question: "Does the data really get through?",
      what: "Shows how strong a satellite's radio signal is during each pass, and how much data reaches the ground.",
      how: "A signal thins out with distance, so a satellite near the horizon is much harder to hear than one overhead. A wider dish, more power or slower data make up for it.",
      tryIt: "Make the dish twice as wide and see how much more data arrives. Then switch on the hills and stand beside the dish." },
    { title: "Eclipse & power", href: "/tools/eclipse-power",
      question: "Will the battery last through the night side?",
      what: "Follows a satellite through light and shadow, and tells you how large its panels and battery must be.",
      how: "Solar panels work only in sunlight. In every shadow the battery empties, and in sunlight it must fill up again before the next one.",
      tryIt: "Pick the example with too little battery and watch the charge fall. Then give it what the page suggests." },
    { title: "Docking", href: "/tools/rendezvous",
      question: "How does a spacecraft catch up with a station and dock?",
      what: "Flies a whole docking, from hundreds of kilometres behind to a gentle touch, and lets you look out of the window.",
      how: "A lower orbit is faster, so the ship catches up from below. Close to the station it moves in small hops and stops to check before each one.",
      tryIt: "Follow the six steps. Then open “What if…” and see why flying straight at the station does not work." },
    { title: "Satellite tracking", href: "/tools/orbit-determination",
      question: "How do we know where a satellite is?",
      what: "Shows antennas measuring a passing satellite, and how a rough guess of a few kilometres shrinks to centimetres.",
      how: "Every measurement has a small error. The program looks for the one orbit that fits all of them best, and knows how sure it is.",
      tryIt: "Leave only one station and compare how well the position is known." },
    { title: "Collision avoidance", href: "/tools/conjunction",
      question: "Will these two satellites hit each other?",
      what: "Tells you whether to move out of the way, and the smallest push that makes the pass safe.",
      how: "Nobody knows a position exactly, so each satellite is a small cloud of possible places. The risk is how much the two clouds overlap.",
      tryIt: "Open the real case of 2009. The forecast said 584 metres apart, and still the two satellites collided." },
    { title: "Lifetime & disposal", href: "/tools/orbit-lifetime",
      question: "When will an old satellite fall down?",
      what: "Shows an orbit sinking year by year, and the last burn that brings the satellite down on time.",
      how: "There is still a trace of air hundreds of kilometres up. It brakes the satellite a little on every lap, and faster and faster as it sinks.",
      tryIt: "Compare the Space Station without boosts with a dead satellite at 800 km." },
  ] },
  { id: "moon", name: "To the Moon", short: "Moon", tagline: "Getting there, staying there and landing", range: "384,400 km away", labs: [
    { title: "Landing simulator", href: "/tools/landing-simulator",
      question: "Can you land on the Moon?",
      what: "You fly the lander. Control the engine and the tilt, and touch down gently before the fuel runs out.",
      how: "There is no air to slow you down and no parachute. Only the engine can stop your fall, and it also has to stop you drifting sideways.",
      tryIt: "Watch the autopilot land first. Then start again and take over halfway down." },
    { title: "Sun, Earth and Moon", href: "/tools/sun-earth-moon",
      question: "Where are the Earth and the Moon right now?",
      what: "Shows the Earth and the Moon as they are at this moment, or on any date, with the right side in sunlight.",
      how: "Their positions come from the same kind of tables astronomers use. Each globe is turned to face the way it really faces.",
      tryIt: "Pick the day you were born and look at the shape of the Moon." },
    { title: "Earth–Moon transfers", href: "/tools/lunar-transfer",
      question: "Is it better to reach the Moon fast or cheaply?",
      what: "Compares a direct flight of a few days with a detour of several months that needs less fuel.",
      how: "The slow route flies about four times farther than the Moon. Out there the Sun's pull does part of the work that the engine would do.",
      tryIt: "Compare the two routes, then scan the month for the cheapest day to leave." },
    { title: "Earth–Moon orbits", href: "/tools/cislunar",
      question: "Can you park a spacecraft between two worlds?",
      what: "Finds repeating paths that exist only because the Earth and the Moon pull at the same time.",
      how: "Seen from the turning Earth–Moon line, some paths close on themselves. Many are like a ball on a hilltop: they stay only with small corrections.",
      tryIt: "Choose the stretched orbit that the CAPSTONE satellite tested and see how slowly errors grow." },
    { title: "Lunar landing", href: "/tools/lunar-landing",
      question: "How does a computer land on the Moon?",
      what: "Plans a full landing from orbit to touchdown, and shows what happens when the lander misjudges its height.",
      how: "The computer keeps asking one question: how hard must I push now to stop exactly at the surface? It needs to know its height to get that right.",
      tryIt: "Give it a wrong height reading of a few kilometres and follow the fall." },
    { title: "Launch from the Moon", href: "/tools/lunar-ascent",
      question: "How do you get off the Moon again?",
      what: "Flies a ship from any place on the Moon to the orbit you choose, and tells you the engine time, the propellant and the best day to leave.",
      how: "There is no air, so the ship tips over seconds after lift-off and spends its engine on speed rather than height. The latitude of your site decides which orbits you can reach directly.",
      tryIt: "Click a place on the far side of the Moon, then launch. Next, take away some propellant." },
    { title: "Lunar relay", href: "/tools/lunar-relay",
      question: "Can a team at the Moon’s south pole always phone home?",
      what: "Puts relay satellites around the Moon and stations on the Earth, finds every silence and its cause, and shows what happens when one relay breaks.",
      how: "From the pole the Earth stands so low that hills hide it. A relay high above can see both sides, but the message only gets through while a station on the turning Earth faces the Moon.",
      tryIt: "Switch off one of the three relays. Then remove a station on the Earth and compare the damage." },
    { title: "Moon mission budget", href: "/tools/moon-mission",
      question: "How heavy a rocket load does a Moon landing need?",
      what: "Adds up every burn from Earth orbit to the surface and works out how much fuel to carry.",
      how: "Fuel is heavy, and carrying it takes more fuel. That is why a small payload on the Moon needs a very large start mass.",
      tryIt: "Double the payload, then try two stages instead of one." },
  ] },
  { id: "planets", name: "To the planets", short: "Planets", tagline: "Long flights around the Sun", range: "55 to 400 million km to Mars", labs: [
    { title: "Mission Builder", href: "/mission-builder",
      question: "Can you plan a whole flight to Mars?",
      what: "Takes you through a Mars flight step by step, from choosing the date to entering orbit, and plays it back.",
      how: "Each choice feeds the next one. An early arrival date, for example, means a faster and more expensive braking burn.",
      tryIt: "Accept the suggested dates once, watch the flight, then change only the departure day." },
    { title: "Earth–Mars transfers", href: "/tools/earth-mars",
      question: "When is the best time to leave for Mars?",
      what: "Tests thousands of departure dates and flight times and shows which need the least energy.",
      how: "Both planets move, so the ship must aim where Mars will be months later. A good chance comes only about every 26 months.",
      tryIt: "Look for the dark islands in the map. They are the good launch windows." },
    { title: "Venus gravity assist", href: "/tools/gravity-assist",
      question: "Can another planet give you a push?",
      what: "Sends a spacecraft past Venus on the way to Mars and compares the cost with flying straight.",
      how: "Falling past a planet bends the path. The planet is moving, so the bend can also change your speed around the Sun for free.",
      tryIt: "Compare the total cost with the direct flight for the same launch years." },
    { title: "Low-thrust transfer", href: "/tools/low-thrust",
      question: "Can a tiny engine reach Mars?",
      what: "Plans a flight with an electric engine that pushes very gently for months.",
      how: "The push is as weak as the weight of a few sheets of paper, but it uses very little fuel. The program finds when to push and when to coast.",
      tryIt: "Lower the thrust until no flight fits in the time any more." },
    { title: "Mars arrival", href: "/tools/mars-arrival",
      question: "How do you stop at Mars?",
      what: "Chooses where to pass Mars and how to slow down: one big burn, or months of skimming the thin air.",
      how: "Without braking you would fly straight past. Dipping into the top of the atmosphere on every lap saves fuel but takes patience.",
      tryIt: "Make the first burn smaller and see how long the air braking takes." },
    { title: "Delivery accuracy", href: "/tools/dispersion",
      question: "What if the launch is slightly off?",
      what: "Launches many spacecraft with small random errors and shows where they reach Mars.",
      how: "An error of a few metres per second at the start becomes a huge miss months later. Small corrections on the way bring the flight back.",
      tryIt: "Turn up the launch error and see how much correction fuel you need." },
  ] },
  { id: "missions", name: "Real missions", short: "Real missions", tagline: "Flights that happened, computed again and checked", range: "From the Moon to Neptune",
    labs: MISSIONS.map(({ key, name, agency, when, question }) => ({ title: name, href: `${REPLAY}?mission=${key}`, question: `${question}. ${agency}, ${when.match(/\d{4}/)![0]}`, what: "", how: "", tryIt: "" })) },
];

/** The page behind all real missions. */
export const REPLAY_MODULE: Module = {
  title: "Mission replay", href: REPLAY,
  question: "Did these flights really follow the same laws?",
  what: "Flies famous missions again with this program's own equations, and shows how close the result comes to the real flight.",
  how: "Between two engine burns only gravity moves a spacecraft. We start right after a real burn, let gravity do the rest, and compare with where the ship was tracked.",
  tryIt: "Play a mission and watch the number that says how far our path is from the real one.",
};

export const pathOf = (href: string) => href.split("?")[0];

export function findModule(path: string): { group: ModuleGroup; lab: Module } | null {
  if (path === REPLAY) return { group: GROUPS[4], lab: REPLAY_MODULE };
  for (const group of GROUPS) {
    const lab = group.labs.find((item) => item.href === path);
    if (lab) return { group, lab };
  }
  return null;
}

/** Browser-tab title and description, from the same texts as the page itself. */
export function moduleMetadata(path: string) {
  const { lab } = findModule(path)!;
  return { title: lab.title, description: lab.what };
}
