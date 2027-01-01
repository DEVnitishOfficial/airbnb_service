import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/ui/misc";

// The sign-in and sign-up layout (screens-auth.html): the form on the left,
// a calm photo panel with the brand line on the right (wide screens only).

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <main id="main" className="flex flex-col px-6 py-8 md:px-12">
        <Link
          href="/"
          className="flex w-fit items-center gap-2 rounded-md font-display text-[22px] font-semibold text-brand-800"
        >
          <LogoMark /> Staywise
        </Link>
        <div className="mx-auto grid w-full max-w-[26rem] flex-1 content-center gap-8 py-12">
          <div className="grid gap-2">
            <h1 className="t-h2">{title}</h1>
            <p className="text-fg-secondary">{subtitle}</p>
          </div>
          {children}
        </div>
      </main>
      <div aria-hidden className="relative hidden overflow-hidden ph-dusk lg:block">
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(20,24,40,0)_40%,rgba(20,24,40,0.65)_100%)]" />
        <div className="absolute inset-x-12 bottom-12 grid gap-3 text-fg-inverse">
          <p className="font-display text-4xl leading-[1.15]">Stays worth the journey.</p>
          <p className="text-white/85">
            Hand-picked hotels, real availability and the full price up front.
          </p>
        </div>
      </div>
    </div>
  );
}
