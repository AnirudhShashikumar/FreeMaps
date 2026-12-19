import type { Metadata } from "next";
import { TransmitterMap } from "../../components/TransmitterMap.tsx";

export const metadata: Metadata = { title: "Smart Helmet transmitter | FreeMaps" };

export default function Page() {
  return <TransmitterMap />;
}
