import { LabPage, type LabGuide } from "@/components/lab-page";
import { EarthObservationLab } from "@/components/labs/earth-observation";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/earth-observation");

const guide: LabGuide = {
  lead: "Move the satellite and the turning Earth, find every moment at which the camera can see the place in daylight, then follow the picture through the memory to a station.",
  intro: "Three things decide about a picture: whether the satellite comes close enough, whether the camera is sharp enough, and whether the picture gets down before the memory is full.",
  steps: [
    { title: "Keep pace with the Sun", explanation: "The Earth is a little thicker at the equator. That turns the orbit slowly. With the right tilt it turns once a year, so the satellite always passes at the same time of day.", equation: [tex`\frac{\dd\Omega}{\dd t} = -\frac{3}{2}\,J_2\,n\left(\frac{R}{a}\right)^2\cos i = 360^\circ\ \text{per year}`], result: tex`The height you choose sets the tilt $i$.` },
    { title: "Find the chances", explanation: "The angle between straight down and the line to the place must stay within the side look. The program solves for the times at which it enters and leaves this range.", equation: [tex`\cos\eta = \frac{\bm{s}\cdot\bm{d}}{|\bm{s}|\,|\bm{d}|}`], result: tex`$\bm{s}$ is the satellite’s position and $\bm{d}$ the line from the place to it. Only passes with enough Sun count.` },
    { title: "How small is the detail?", explanation: tex`One pixel covers a piece of ground that depends on the focal length $f$. The mirror of width $D$ blurs every point into a small disc. The larger one wins.`, equation: [tex`\text{pixel} = \frac{p\,d}{f}`, tex`\text{blur} = 1.22\,\frac{\lambda\,d}{D}`], result: tex`Seen at an angle, both grow by $1/\sin\varepsilon$, where $\varepsilon$ is the satellite’s height above the horizon.` },
    { title: "Fill and empty the memory", explanation: "The camera writes one line of pixels each time the satellite moves on by one pixel. Stations take the oldest data first.", equation: [tex`\text{made} = \text{sent} + \text{still on board} + \text{lost}`], result: "The program follows every change of the two speeds exactly, so these books always close." },
  ],
  symbols: [
    { symbol: tex`$\Omega$, $i$, $a$, $n$`, meaning: "Direction, tilt and size of the orbit, and its angular speed" },
    { symbol: tex`$J_2$, $R$`, meaning: "Strength of the Earth’s bulge and radius of the equator" },
    { symbol: tex`$\eta$, $\varepsilon$`, meaning: "Side look of the satellite, and its height above the horizon at the place" },
    { symbol: tex`$p$, $f$, $D$`, meaning: "Pixel size, focal length and mirror width" },
    { symbol: tex`$\lambda$, $d$`, meaning: "Wavelength of the light, 0.55 µm, and distance to the place" },
  ],
  sources: [
    ["Vallado, Fundamentals of Astrodynamics and Applications: Sun-synchronous orbits", "https://celestrak.org/software/vallado-sw.php"],
    ["Angular resolution and the Rayleigh limit", "https://en.wikipedia.org/wiki/Angular_resolution"],
    ["ERFA, position of the Sun and rotation of the Earth", "https://github.com/liberfa/erfa"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/earth-observation" guide={guide}><EarthObservationLab /></LabPage>;
}
