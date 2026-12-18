import { Bebas_Neue } from "next/font/google";
import "./cinema.css";
import Ambient from "./Ambient";

// Tall, condensed poster lettering for titles and headings
const display = Bebas_Neue({ weight: "400", subsets: ["latin"], variable: "--font-display", display: "swap" });

/**
 * The Movies & Shows look (dark theatre, film gold, poster lettering), shared by the
 * browse page and the movie / series pages so playing a title doesn't change style.
 */
export default function CinemaTheme({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${display.variable} cinema`}>
      <Ambient />
      {children}
    </div>
  );
}
