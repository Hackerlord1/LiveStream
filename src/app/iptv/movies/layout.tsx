import type { Metadata } from "next";
import CinemaTheme from "@/components/cinema/CinemaTheme";

export const metadata: Metadata = {
  title: "Movies & Shows | BraveStream",
  description: "Thousands of movies and TV shows: new releases, classics, kids, anime, documentaries and more.",
};

export default function MoviesLayout({ children }: { children: React.ReactNode }) {
  return <CinemaTheme>{children}</CinemaTheme>;
}
