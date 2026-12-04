import type { Metadata } from "next";
import { EarthLabPage } from "@/components/earth-lab-page";
export const metadata: Metadata = { title: "Perturbations" };
export default function Page() { return <EarthLabPage kind="perturbations"/>; }
