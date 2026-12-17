import type { Metadata } from "next";
import CinemaTheme from "@/components/cinema/CinemaTheme";

export const metadata: Metadata = {
  title: "Movie | BraveStream",
};

export default function MovieLayout({ children }: { children: React.ReactNode }) {
  return <CinemaTheme>{children}</CinemaTheme>;
}
