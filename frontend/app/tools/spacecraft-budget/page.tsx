import { LabPage, type LabGuide } from "@/components/lab-page";
import { SpacecraftBudgetLab } from "@/components/labs/spacecraft-budget";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/spacecraft-budget");

const guide: LabGuide = {
  lead: "Size every part from what it has to do, add the parts up, and repeat until the weight no longer changes.",
  intro: "The parts of a satellite depend on each other. More weight needs a bigger frame, stronger wheels and more fuel, and all of these weigh something too.",
  steps: [
    { title: "Power for the radio", explanation: "The data of one day must fit into the minutes of contact. The link budget then says how strong the radio must be with this antenna.", equation: "R = data / contact time,   P ∝ R / D²", result: "The satellite stands 10° above the horizon, where the way through space is long." },
    { title: "Panels and battery", explanation: "The battery feeds everything in the dark. In the light, the panels must feed everything and fill the battery again.", equation: "A = P · (1 + t_dark / (0.9 · t_light)) / (1361 W/m² · η)", result: "The longest shadow of the year counts. The power margin is part of P and is added only here." },
    { title: "Wheels", explanation: "Weight and size give the resistance to turning. The turn that you want gives the strength and the room of the wheels.", equation: "T = 4 · I · θ / t²,   h = 2 · I · θ / t", result: "A power law through four real wheels turns the room h into kilograms. There are four wheels, and one is a spare." },
    { title: "Fuel", explanation: "Fuel holds the height against the air, brings the satellite down at the end, and fills the reserve.", equation: "m_fuel = m · (1 − e^(−Δv / (g₀ · Isp)))", result: "Drag gives Δv = ½ · ρ · v² · C_d · A / m for every second in orbit." },
    { title: "Add up and repeat", explanation: "The frame takes a fixed share of the weight. The margin is added once, to everything except the fuel. The new weight starts the next round.", equation: "m = m_dry · (1 + margin) + m_fuel", result: "If the weight does not come to rest, the page says so and shows no parts. The gap that is left tells how far off it was." },
  ],
  symbols: [
    { symbol: "R, D", meaning: "Data rate and antenna width" },
    { symbol: "P, A, η", meaning: "Power, panel area and panel efficiency" },
    { symbol: "I, θ, t", meaning: "Moment of inertia, angle and time of the turn" },
    { symbol: "T, h", meaning: "Torque and momentum of the wheels" },
    { symbol: "Δv, Isp", meaning: "Speed change, and how well the engine uses its fuel (s)" },
    { symbol: "m_dry", meaning: "Weight of all parts without margin and fuel" },
  ],
  sources: [
    ["Camera of SPOT 6 and 7 (WMO OSCAR)", "https://space.oscar.wmo.int/instruments/view/naomi_spot"],
    ["Camera of Pléiades (ESA)", "https://earth.esa.int/eogateway/missions/pleiades/description"],
    ["Reaction wheels from 1 to 16 N·m·s (Blue Canyon)", "https://www.bluecanyontech.com/wp-content/uploads/Reaction-Wheels-1_2025.pdf"],
    ["Wertz, Everett & Puschell, Space Mission Engineering", "https://openlibrary.org/isbn/9781881883159"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/spacecraft-budget" guide={guide}><SpacecraftBudgetLab /></LabPage>;
}
