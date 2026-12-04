import type { Metadata } from "next";
import { EarthLabPage } from "@/components/earth-lab-page";
export const metadata: Metadata = { title: "Orbit Propagation" };
export default function Page() { return <EarthLabPage kind="propagation"/>; }
