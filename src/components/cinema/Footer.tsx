import Link from "next/link";

/** The Movies & Shows footer: the brand and the way to the rest of the site. */
export default function Footer() {
  const links = [
    { href: "/", label: "Home" },
    { href: "/iptv/channels", label: "Live TV" },
    { href: "/iptv/radio", label: "Radio" },
    { href: "/download", label: "Get the App" },
    { href: "/contact", label: "Contact" },
    { href: "/dmca", label: "DMCA" },
  ];
  return (
    <footer className="border-t border-[var(--cine-line)] px-4 py-10 sm:px-10 lg:px-14">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {/* Same wordmark as the site's main header */}
        <p className="text-2xl font-extrabold tracking-tight text-[var(--brand-red)]!">BraveStream</p>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-[var(--cine-muted)]">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="hover:text-[var(--cine-gold-hi)]!">
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
