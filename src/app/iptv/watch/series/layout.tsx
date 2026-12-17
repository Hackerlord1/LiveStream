import type { Metadata } from "next";
import CinemaTheme from "@/components/cinema/CinemaTheme";

export const metadata: Metadata = {
  title: "TV Show | BraveStream",
};

export default function SeriesLayout({ children }: { children: React.ReactNode }) {
  return <CinemaTheme>{children}</CinemaTheme>;
}
