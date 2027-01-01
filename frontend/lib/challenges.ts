/** The words of every challenge. The limits and the judging live in backend/src/astrodynamics/challenges.py. */
export interface ChallengeText { name: string; href: string; short: string; goal: string; fixed: string; won: string }

export interface Condition { label: string; value: number | null; limit: number; unit: string; at_least: boolean; passed: boolean; hint: string }
/** Written by the scientific core. The page only shows it. */
export interface Judgement { conditions: Condition[]; passed: boolean }

export const CHALLENGES = {
  relay: {
    name: "Connect the Moon", href: "/tools/lunar-relay?challenge",
    short: "Keep a team at the lunar south pole in contact, even after a relay breaks.",
    goal: "Keep the team in contact 99% of the time, even after any one relay breaks, and never leave it silent for more than an hour. Use no more than six relays and stations together.",
    fixed: "The team’s place, the 28 days from 1 January 2027 and the lowest angles stay as they are. You choose the relays, their orbit and the stations.",
    won: "Three relays leave a working pair after a breakdown, and a far point high over the south keeps one of them above the team. Three stations spread around the Earth take turns as it rotates.",
  },
  mars: {
    name: "Save the Mars mission", href: "/mission-builder?challenge",
    short: "The launch is 30 days late. Find a new arrival day and make the masses fit again.",
    goal: "The launch slips by 30 days, to 26 May 2033, and the planned arrival is now out of reach. Find an arrival day the rocket can manage, and still put at least 680 kg of spacecraft into orbit at Mars.",
    fixed: "The launch day, the rocket’s limits (C₃ of 12 km²/s² and 1,800 kg), the engine and the orbit at Mars stay as they are. You choose the arrival days and how the 1,800 kg are shared between spacecraft and fuel.",
    won: "Arriving later lowers the launch energy, but the spacecraft then reaches Mars faster and needs more fuel to stop. Only about a week of arrival days leaves enough mass for the spacecraft.",
  },
  shackleton: {
    name: "Land near Shackleton", href: "/tools/landing-simulator?challenge",
    short: "Pick the day and the side, then land at the south pole without losing sight of the Earth.",
    goal: "Land safely within 500 m of the goal, on a ridge beside Shackleton crater. Keep the Earth in view all the way down, and fly the last 500 m by hand.",
    fixed: "You start 446 km away and 15 km up. The autopilot may brake for you until 500 m above the ground. You choose the day, the side you come from and the lander.",
    won: "At the pole the Earth stays close to the horizon and is up for less than two weeks a month. Coming over the near side, you have it in view from the start. From the far side the Moon itself is in the way.",
  },
  rescue: {
    name: "Rescue in Orbit", href: "/tools/rendezvous?challenge",
    short: "A space station is losing power. Dock before its battery is empty.",
    goal: "Most solar panels of the station are dead, and its battery sinks a little with every lap. Dock before less than 5% is left, use no more than 170 kg of fuel, and arrive in daylight. If your engine fails, the ship must stay clear of the station from at least three of the four places we check.",
    fixed: "You start 4,000 km behind with a 12-ton capsule and touch the port at 10 cm/s. You choose how far below the station you fly, where you stop and which side you dock from. The breakdown is invented.",
    won: "A lower orbit is faster, but every kilometre costs fuel on the way back up. Only a few kilometres fit both limits, and the exact height decides whether you arrive by day or by night. A last stop far from the port leaves room for a failure.",
  },
} satisfies Record<string, ChallengeText>;
