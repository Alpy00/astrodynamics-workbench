/**
 * The step-by-step guide behind the question mark in the top bar.
 * Each step names one thing on the page and says what to do with it, in plain words.
 * `target` is a CSS selector. Text after "~" picks the first match that starts with that text.
 */
export interface GuideStep { title: string; text: string; target?: string }

const examples = (text: string): GuideStep => ({ title: "Start with an example", text: `Click one of these buttons. It fills in all the inputs and runs at once. ${text}`, target: ".lab-presets" });
const inputs = (title: string, text: string, group: string): GuideStep => ({ title, text, target: `.lab-group~${group}` });
const run = (button: string, text = "Changed inputs do nothing until you press this button."): GuideStep => ({ title: `Press “${button}”`, text, target: ".run-button" });
const answer = (text: string): GuideStep => ({ title: "Read the answer first", text, target: ".takeaway" });
const watch = (title: string, text: string): GuideStep => ({ title, text: `${text} Drag to turn the view, scroll to zoom, and use the bar below it to pause or change the speed.`, target: ".stage" });
const onBoard = (craft: string, more = ""): GuideStep => ({ title: "Climb on board", text: `“On board” shows what ${craft} sees. Choose where to look, or drag to look around.${more} Press it again to leave.`, target: ".space-board" });
const chart = (title: string, text: string, name = ""): GuideStep => ({ title, text, target: name ? `.chart-panel~${name}` : ".chart-panel" });

const MODULES: Record<string, GuideStep[]> = {
  "/tools/orbit-gallery": [
    { title: "Pick an orbit", text: "Every small drawing is a real, calculated path. Click one to load it. The first group goes around the Earth, the next around the Moon.", target: ".gallery-shelves" },
    { title: "Learn what it is for", text: "Here you read who uses this orbit and what makes it special.", target: ".story" },
    { ...watch("Watch it move", "The animation shows real laps, speeded up."), target: ".gallery-result .stage" },
    { title: "Change the point of view", text: "“Fixed view” stands still in space. “Turning view” turns with the Earth or the Moon, so the same path takes a very different shape.", target: ".stage .choice" },
    onBoard("the satellite"),
  ],
  "/tools/orbital-elements": [
    { title: "Choose what you know", text: "Start from a position and a speed, or from the six numbers that describe an orbit. The page turns one into the other.", target: ".conversion-tabs" },
    { title: "Choose the central body", text: "The spacecraft goes around this body. Its gravity and size are filled in for you.", target: ".body-controls" },
    { title: "Enter the numbers", text: "Positions are in kilometres and speeds in kilometres per second. Try raising one speed a little.", target: ".state-inputs" },
    { title: "Press “Convert and sketch orbit”", text: "The orbit is drawn on the right.", target: ".run-button" },
    watch("Look at the orbit", "A small change in speed moves the far side of the orbit a lot."),
    { title: "Read the six elements", text: "They give the size, the stretch, the tilt and the place on the orbit. Every “?” explains one word.", target: ".coe-results-grid" },
  ],
  "/tools/maneuver-analysis": [
    { title: "Set the two orbits", text: "Enter where you are and where you want to go. Distances are measured from the centre of the planet, and the height is shown next to them.", target: ".maneuver-input-grid" },
    { title: "Press “Run maneuver study”", text: "All four ways to move are calculated at once.", target: ".run-button" },
    { title: "Pick a maneuver to watch", text: "Hohmann uses two burns, bi-elliptic three. “Plane change” only tilts the orbit, and “Combined” does both together.", target: ".stage .choice" },
    watch("Watch the burns", "The craft turns orange while its engine runs."),
    { title: "Compare the cost", text: "Δv is the total change of speed the engine must give. Less Δv means less fuel, but often a longer flight.", target: ".maneuver-summary" },
  ],
  "/tools/orbit-propagation": [
    { title: "Load an example orbit", text: "Pick one from the list, or type your own heights and angles. Each “?” explains a word.", target: ".earth-lab-form label~Load an example" },
    { title: "Choose how careful to be", text: "A smaller tolerance means smaller steps and a better answer. Try 1e-6 first and 1e-12 next.", target: "label~Integration relative tolerance" },
    { title: "Press “Run propagation”", text: "The computer moves the spacecraft forward step by step.", target: ".run-button" },
    watch("Compare the two dots", "“Kepler” follows the exact formula, “Spacecraft” the step-by-step calculation. They should stay together."),
    chart("See the error grow", "This is the distance between the two dots. It should be tiny.", "Numerical error"),
  ],
  "/tools/perturbations": [
    { title: "Load an example orbit", text: "Pick one from the list, or type your own heights and angles.", target: ".earth-lab-form label~Load an example" },
    { title: "Switch on the small pulls", text: "Tick one box at a time: the Earth’s bulge, the thin air, the Moon or the Sun. That shows what each one does.", target: "label~Earth oblateness" },
    { title: "Press “Run propagation”", text: "The orbit is calculated with the pulls you ticked.", target: ".run-button" },
    watch("Watch the two paths part", "“Kepler” is the simple orbit without any extra pull."),
    chart("See how far they part", "The distance between the simple orbit and the real one, hour by hour.", "Distance from the Kepler orbit"),
    chart("See what changes", "Use the list in this panel to choose what to plot. The bulge mostly turns the orbit, and air lowers it.", "How the orbit changes"),
  ],
  "/tools/ground-tracks": [
    { title: "Choose a satellite", text: "These buttons pick a satellite and search at once. “My own satellite” lets you type an orbit.", target: ".lab-presets" },
    inputs("Choose your place", "Pick your city, or type your own latitude and longitude.", "What and where"),
    run("Find passes", "The page searches the coming days."),
    { title: "When to look up", text: "The headline gives the next time you can see it with your own eyes.", target: ".takeaway" },
    { title: "Where to look", text: "The dome is your sky. The coloured line is the path of the satellite across it. “From space” shows the same pass from outside.", target: ".stage" },
    { title: "Pick another pass", text: "Click a row to see that pass above. An evening or morning pass with a long visible time is the best one to go out for.", target: ".pass-panel" },
    { title: "Where it is right now", text: "The dot moves in real time. Drag the bar to look a few hours ahead.", target: ".stage~Where it is right now" },
  ],
  "/tools/ground-stations": [
    examples("Compare “Two sides of the world” with “Two stations next door”."),
    inputs("Choose your stations", "Up to six. “Add a city” offers a ready list. “Add my own place” takes any spot on Earth: click the globe or paste coordinates. “Lowest angle” is how high the satellite must stand above the horizon before an antenna can use it.", "Your stations"),
    inputs("Choose the satellite", "A higher orbit is seen for longer. The tilt decides how far north and south the satellite goes.", "The satellite"),
    run("Find the silences"),
    answer("It says what the extra stations change. The number that matters is the longest silence."),
    { title: "Watch the contacts", text: "Press play. When the satellite enters a circle, that station turns green and a line joins them.", target: ".stage" },
    { title: "Read the strips", text: "Green is contact and orange is the longest silence. Click a strip to jump to that moment. Untick a station to see what happens without it.", target: ".strips" },
    { title: "Find the best place", text: "“Best place” tries every place on Earth and lets you add a station with one click. “From space” shows the Earth turning below the orbit, and there you can climb on board.", target: ".stage .choice" },
  ],
  "/tools/link-budget": [
    examples("Compare “Small dish” with “Dish twice as wide”."),
    inputs("Set up the ground", "Pick a city from the list, or press “Add my own place” to click any spot on the globe or paste coordinates. Then choose how wide the dish is. All stations get the same dish.", "On the ground"),
    inputs("Set up the satellite", "More radio power is easier to hear. More data speed is harder to hear, because each bit gets less time.", "On the satellite"),
    inputs("Add the real world", "Switch on the hills around a station, rain, an antenna that only looks down, or a narrow radio channel. The example “All of it” shows them together, and a list says what each one costs.", "The real world"),
    run("Send the data"),
    answer("It compares the time the satellite is in view with the time its data really gets through."),
    watch("Watch one pass", "The path is green where the data gets through and orange where the signal is too weak. The bars work like those on a phone, and the arrows switch to another pass."),
    { title: "Stand on the ground", text: "“The land” shows the real heights around the station, 28 km across. “At the dish” puts you beside it, and the satellite rises and sets behind the hills. For your own place, switch on the hills first.", target: ".stage .choice" },
    { title: "See all passes", text: "Every coloured line is one pass. Click one to watch it.", target: ".strips" },
    { title: "Improve it", text: "These cards say what would be enough. “Try it” fills in the number and runs again. A line below the answer then compares both tries.", target: ".advice" },
    chart("Find the best speed", "Too slow wastes the strong moments, and too fast only works overhead. The best speed is at the top of the hill.", "Which speed"),
    { title: "Follow the signal", text: "This list shows each gain and loss on the way. The last line is what is left over.", target: ".ledger" },
  ],
  "/tools/eclipse-power": [
    examples("“Too little battery” shows what goes wrong."),
    inputs("Describe the satellite", "How much power it uses, how much its battery stores, and how large its panels are.", "Satellite"),
    run("Check the power"),
    answer("It says whether the battery lasts, and how empty it gets."),
    watch("Follow the light", "The path is yellow in sunlight and blue in the shadow. Watch the battery empty in the shadow and fill again."),
    { title: "See what it really needs", text: "These are the panel and battery sizes that would just be enough. Type them in and try again.", target: ".need" },
    onBoard("the satellite", " You will see the night side pass below."),
  ],
  "/tools/rendezvous": [
    examples("Start with the crew flight to the Space Station."),
    inputs("Choose where to go", "Pick the station or satellite, and the side you dock from.", "Where to"),
    run("Plan the flight"),
    answer("It gives the time and the propellant the flight needs."),
    { title: "Follow the story", text: "The flight has six steps. Click one below the picture to jump to it. “Out of the window” shows the view from the ship’s nose.", target: ".stage" },
    { title: "Break the plan", text: "“What if…” shows what happens when you fly straight at the station, or when the engines stop halfway.", target: ".stage~What if" },
  ],
  "/tools/orbit-determination": [
    examples("“Only one station” shows why several antennas are needed."),
    inputs("Choose the antennas", "Tick the ground stations that may listen. Stations far apart help each other.", "Stations on the ground"),
    run("Track the satellite", "Each station measures the satellite while it is above its horizon."),
    answer("It says how well the position is known in the end."),
    watch("Watch the cloud shrink", "The cloud is where the satellite could be. It shrinks with every measurement."),
    { title: "See how sure we are", text: "The line falls when a station measures, and rises again when nobody is looking.", target: ".chart-panel~How well we know" },
  ],
  "/tools/conjunction": [
    examples("Open the real case of 2009 as well."),
    inputs("Set the forecast", "The gap between the two satellites when they pass, and the time that is left.", "The forecast"),
    inputs("How sure are you?", "Better tracking makes the clouds smaller. A small gap with small clouds can still be safe.", "How well do you know"),
    run("Check the risk"),
    answer("It tells you to move or to stay, with the chance of a hit."),
    watch("Watch them pass", "The clouds show where each one could be. “With the push” shows the same moment after moving away."),
    chart("Move early, push less", "The earlier you push, the smaller the push can be.", "Move early"),
  ],
  "/tools/orbit-lifetime": [
    examples("Compare the small satellite with the dead one at 800 km."),
    inputs("Set the orbit", "The lowest point matters most, because the air is thickest there.", "Orbit"),
    inputs("Set the Sun and the rule", "An active Sun heats the air and makes it reach higher. The rule says how soon a satellite must be gone.", "Sun and rule"),
    run("Predict the fall"),
    answer("It says when the satellite comes down, and whether that is soon enough."),
    watch("Watch it sink", "Heights are drawn much larger than they are. “With a final burn” shows how a last push brings it down on time."),
    chart("Every 100 km counts", "A little higher means very many years longer.", "Every extra"),
  ],
  "/tools/landing-simulator": [
    { title: "Choose where to start", text: "“Last minute” is the easiest. “From orbit” is the full descent.", target: ".sim-setup" },
    { title: "Watch the autopilot first", text: "Press “Watch the autopilot” to see how a computer lands. Then press “Fly it yourself”.", target: ".sim-card" },
    { title: "Fly with the keyboard", text: "↑ and ↓ change the engine, ← and → tilt the lander, X stops the engine and Space pauses. The buttons do the same.", target: ".sim-controls" },
    { title: "Watch the numbers", text: "Slow down as you get lower: about 10 m/s at 100 m, and 1 to 2 m/s near the ground.", target: ".sim-view" },
    { title: "Keep an eye on the fuel", text: "When it is gone, the engine stops and the Moon does the rest.", target: ".sim-fuel" },
  ],
  "/tools/sun-earth-moon": [
    { title: "See this moment", text: "The clock shows the present time in UTC. Everything on the page belongs to it.", target: ".sky-time" },
    { title: "Travel in time", text: "Step back or forward, or choose a playback speed. “Now” brings you back.", target: ".sky-buttons" },
    { title: "Go to any date", text: "Type a day between 1972 and 2099, for example your birthday, and press “Show”.", target: ".sky-date" },
    { title: "Change the view", text: "Look at the Earth, at the Moon’s path, at the way around the Sun, or at the Moon as it looks from the Earth.", target: ".stage .choice" },
    { title: "Look around", text: "Drag to turn the view and scroll to zoom. The bright side is the side the Sun really lights at that moment.", target: ".stage" },
    { title: "Read the details", text: "Where the Sun and the Moon stand straight overhead, and when the next full Moon comes.", target: ".sky-details" },
  ],
  "/tools/lunar-transfer": [
    examples("The search takes up to half a minute, because it tests a real map of the Sun, the Earth and the Moon."),
    inputs("Set the departure", "The day the engine pushes the ship toward the Moon, and the orbit it starts from.", "Departure"),
    run("Design the transfer", "The page looks for a path that ends in exactly the lunar orbit you asked for."),
    answer("It says how long the flight takes and what it costs."),
    { ...watch("Watch the two routes", "The direct route takes days. The slow one flies far beyond the Moon and needs less fuel."), target: ".stage~The two routes" },
    onBoard("the spacecraft", " Look at the Moon and watch it grow."),
    { title: "Compare the numbers", text: "Both routes next to each other: time, fuel and distance.", target: ".panel~Side by side" },
  ],
  "/tools/cislunar": [
    examples("The first one is the orbit planned for a station near the Moon."),
    inputs("Choose an orbit", "Pick the balance point, the family, and a place in the family. The orbit changes shape as you move along.", "Orbit"),
    run("Compute the orbit"),
    answer("It says how close the orbit passes, and how fast small errors grow."),
    watch("Watch it from the Moon", "The picture turns with the Earth and the Moon, so the path closes on itself. “Without corrections” shows how a tiny error grows."),
    { title: "Keep the ship in place", text: "Here you test small regular corrections. Set how well you know the position, then run many trials.", target: ".study~Station keeping" },
  ],
  "/tools/lunar-landing": [
    examples("“Altitude 5 km too low” shows what a wrong reading does."),
    inputs("Choose the landing", "When and where to touch down.", "Landing site"),
    inputs("Give it a wrong height", "“Altitude estimate error” is the difference between the real height and what the computer believes.", "Descent"),
    run("Plan the descent"),
    answer("It says how fast the lander touches down and how much propellant is left."),
    { title: "Follow the descent", text: "The curve is the height against the distance flown. “From orbit” shows the same path around the Moon.", target: ".stage" },
    { title: "See how much error is allowed", text: "Every dot is one full landing with a different height error.", target: ".panel~What if the altitude" },
  ],
  "/tools/lunar-ascent": [
    examples("“Wrong orbit for this place” shows a launch that cannot work directly."),
    inputs("Pick the launch site", "Click the map, or type the latitude and longitude.", "Where from?"),
    inputs("Pick the orbit", "Its height and its tilt. A site far from the equator cannot reach a flat orbit directly.", "Where to?"),
    run("Launch"),
    answer("It says whether you reach the orbit, and how much propellant is left."),
    { title: "Follow the climb", text: "The picture follows the ship from the ground to orbit. Click a step below it to jump ahead.", target: ".stage" },
    onBoard("the ship"),
  ],
  "/tools/lunar-relay": [
    examples("Compare “Three relays” with “Only one station on Earth”."),
    inputs("Place the team", "Click the Moon map. “Lowest angle on the Moon” stands for the hills around the team: anything lower in the sky is hidden.", "The team on the Moon"),
    inputs("Send the relays", "Choose how many, and how they share the orbit. A relay moves slowly near its farthest point, so that point should be above the team.", "The relays"),
    inputs("Choose the stations", "The message must also reach the ground. Stations on different continents take turns, because the Earth keeps turning.", "Stations on Earth"),
    run("Connect the team"),
    answer("It says how often a message gets through, and whether the plan survives the loss of one relay."),
    { title: "Follow the message", text: "Green lines carry it from the team to a relay and on to the Earth. An orange line means that a relay hears the team but cannot pass the message on. “On the Earth” shows which stations face the Moon.", target: ".stage" },
    { title: "Read the strips", text: "In each relay’s row the upper half shows when it sees the team, and the lower half when it reaches the Earth. Only where both meet is there contact, drawn in green. In “Whole chain” every silence has the colour of its cause.", target: ".strips" },
    { title: "Break a relay", text: "Untick a relay to switch it off. This panel shows the damage for each relay and each station.", target: ".station-worth" },
    onBoard("a relay", " Pick “Earth” and watch it set behind the Moon."),
  ],
  "/tools/moon-mission": [
    examples("Compare the small lander with the heavy cargo."),
    inputs("Set the mission", "How much you want to put on the Moon, where, and when you leave.", "Mission"),
    inputs("Set the spacecraft", "One stage or two, and how heavy the empty tanks and engines are.", "Spacecraft"),
    run("Size the mission", "The page solves the flight and the landing first, then adds up the fuel."),
    answer("It gives the mass a rocket must send toward the Moon."),
    chart("See where the mass goes", "Point at a part of the bar to read it. Most of the start mass is fuel.", "Where the mass goes"),
  ],
  "/mission-builder": [
    { title: "Read the task", text: "The launch slips by ten days. Can you still arrive in time? These two buttons load both launch days.", target: "#flight-inputs > div" },
    { title: "Set the dates", text: "Choose the departure day and the days you may arrive.", target: "fieldset~01" },
    { title: "Set the spacecraft", text: "Its empty mass, its fuel, and how well its engine uses it.", target: "fieldset~02" },
    { title: "Press “Apply flight plan”", text: "Every arrival day in your window is calculated.", target: "main button~Apply flight plan" },
    { ...watch("Watch the flight", "The badge says whether the rocket and the fuel are enough. Click a phase below the picture to jump to it."), target: ".stage" },
    { title: "Choose the arrival day", text: "Click a day in the chart. A day is good when both the launch and the braking stay below their limits.", target: "section~Arrival window" },
  ],
  "/tools/earth-mars": [
    { title: "Set the search", text: "Choose the first and last departure day and how long the flight may take. The filled-in dates already work.", target: ".form-grid" },
    { title: "Press “Run mission search”", text: "The page tries every pair of dates. That takes a few seconds.", target: ".run-button" },
    { title: "Find the dark islands", text: "Each point of the map is one flight. Dark areas are cheap. Click a point to choose it. The map appears after the search.", target: ".analysis-stage" },
    { title: "Compare the best flights", text: "After the search, this list ranks the flights. Click a row to fly it.", target: ".results-section~Ranked solutions" },
    { title: "Watch the flight", text: "See the path from the Earth to Mars, or press “On board” to ride along.", target: ".results-section~Trajectory" },
  ],
  "/tools/gravity-assist": [
    examples("They stand for different launch years."),
    inputs("Set the launch window", "The search tries every departure day between these two dates.", "Launch window"),
    run("Find the best route"),
    answer("It compares the cheapest flight past Venus with the best direct flight in the same window."),
    watch("Watch the journey", "The ship passes Venus and comes out faster. “Flyby close-up” shows how its path bends."),
    onBoard("the spacecraft", " Look at Venus shortly before the flyby."),
    chart("Compare the launch dates", "The lower the point, the cheaper the flight. A gap means that no flight fits.", "Which route"),
  ],
  "/tools/low-thrust": [
    examples("Compare the weaker engine with the balanced one."),
    inputs("Set the flight", "The departure day and the flight time. A weak engine needs a longer flight.", "Flight"),
    inputs("Set the engine", "Thrust says how hard it pushes, specific impulse how little fuel it uses.", "Spacecraft"),
    run("Optimize the flight"),
    answer("It says how much of the start mass reaches Mars."),
    watch("Watch the engine work", "The path is orange while the engine pushes and pale while the ship coasts."),
    chart("See when it pushes", "100% is full thrust, zero is coasting.", "Engine throttle"),
  ],
  "/tools/mars-arrival": [
    examples("“Deeper passes” is faster but heats the craft more."),
    inputs("Set the final orbit", "Its height and tilt above Mars.", "Final orbit"),
    inputs("Set the air braking", "The first orbit is long. Each dip into the thin air makes it shorter.", "Aerobraking"),
    run("Plan the arrival"),
    answer("It says how much engine work the air saves, and how many days that takes."),
    watch("Watch the arrival", "“Approach” shows the path past Mars, “Aerobraking” the orbit as it shrinks."),
    onBoard("the spacecraft", " Mars grows until you skim past it."),
  ],
  "/tools/dispersion": [
    examples("“Rough launch” shows a rocket that is less exact."),
    inputs("Set the launch error", "The typical error of the rocket, in metres per second.", "Launch"),
    inputs("Set the corrections", "When the small steering burns happen, and how exact they are.", "Corrections"),
    run("Run the simulation"),
    answer("It says how many spacecraft arrive where they should."),
    chart("See where they arrive", "Every dot is one spacecraft. Use the buttons to see them before and after each correction.", "Where they arrive"),
    chart("See the fuel you need", "Most flights need little. The tank must be large enough for the unlucky ones.", "Correction fuel"),
  ],
  "/tools/mission-replay": [
    { title: "Pick a mission", text: "Seventeen real flights, from Apollo 11 to a car in space. Click a name to fly it.", target: ".mission-picker" },
    { title: "Know the flight", text: "What the mission did, and what to look for in the picture.", target: ".story" },
    { ...watch("Watch it fly", "The path is our own calculation, not a drawing."), target: ".replay .stage" },
    { title: "Follow the events", text: "Each entry is a real event. Click one to jump there.", target: ".replay > :last-child" },
    onBoard("the crew or the probe", " Try it while the ship passes the Moon or a planet."),
    { title: "Check the result", text: "Here our path is compared with the real one.", target: ".proof" },
  ],
};

const PAGES: Record<string, { title: string; what: string; steps: GuideStep[] }> = {
  "/": {
    title: "Start here",
    what: "Trajectarium lets you fly real orbits, landings and missions. Every path is calculated from gravity, and every module answers one question.",
    steps: [
      { title: "Pick a distance", text: "The ruler shows how far from home each group of modules goes. Click a bar to jump there.", target: ".ruler" },
      { title: "Choose a question", text: "Each card is one module. Orbit basics is the best place to begin.", target: "#basics" },
      { title: "Or fly a real mission", text: "Apollo 11, Artemis II, Voyager and others, computed again and checked.", target: "#missions .mission-shelves" },
      { title: "Move between groups", text: "The coloured names in the top bar open the same modules from any page.", target: ".bar-groups" },
      { title: "Ask for help anywhere", text: "Open a module and press the question mark. It explains that module step by step.", target: ".bar-help" },
    ],
  },
  "/tools": {
    title: "All modules",
    what: "One list with everything in the program, sorted from the ground up to the outer planets.",
    steps: [
      { title: "Search for a word", text: "Try “fuel”, “Moon” or “collision”. The list shrinks while you type.", target: ".finder > label" },
      { title: "Pick a question", text: "Each line says which question the module answers. Click it to open the module.", target: ".finder section" },
    ],
  },
};

const DEEPER: GuideStep = { title: "Want the maths?", text: "Click “Go deeper” for the equations, the symbols, what the model leaves out, and the sources. You can use everything above without it.", target: ".deeper" };
const ELSEWHERE = {
  title: "How this program works",
  what: "Trajectarium is a set of modules. Each one answers one question about flying in space.",
  steps: [
    { title: "Open a module", text: "Use the coloured names in the top bar, or “All modules” for a list you can search.", target: ".bar-links" },
    { title: "Press the question mark there", text: "It explains the module on your screen step by step and shows you where to click.", target: ".bar-help" },
  ],
};

/** The guide for a page. `lab` is the module's entry in the catalogue, when the page is a module. */
export function guideFor(path: string, lab?: { title: string; what: string }) {
  const steps = MODULES[path];
  return lab && steps ? { title: lab.title, what: lab.what, steps: [...steps, DEEPER] } : PAGES[path] ?? ELSEWHERE;
}
