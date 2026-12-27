"use client";

/**
 * Le même terrain, à plat puis en 3D : une barre que l'on fait glisser.
 *
 * Les deux images couvrent exactement la même emprise. La barre est un vrai
 * curseur : flèches du clavier, lecteur d'écran et doigt l'utilisent sans
 * script supplémentaire, et la page reste lisible avant l'hydratation.
 */

import Image from "next/image";
import * as React from "react";

type Vue = { src: string; alt: string };

export function PlanEtVue({ plan, vue, largeur, hauteur }: { plan: Vue; vue: Vue; largeur: number; hauteur: number }) {
  const [part, setPart] = React.useState(50);
  const id = React.useId();
  const tailles = "(min-width: 1200px) 1152px, 100vw";
  const etiquette = "pointer-events-none absolute top-3 rounded-md bg-craie px-2.5 py-1 text-[14px] font-semibold text-encre transition-opacity duration-base sm:top-4 sm:text-[15px]";

  return (
    <div
      className="relative overflow-hidden rounded-2xl border border-lin bg-lin-doux has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-sauge"
      style={{ aspectRatio: `${largeur} / ${hauteur}` }}
    >
      <Image src={vue.src} alt={vue.alt} fill sizes={tailles} className="object-cover" />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - part}% 0 0)` }}>
        <Image src={plan.src} alt={plan.alt} fill sizes={tailles} className="object-cover" />
      </div>
      <span aria-hidden className={`${etiquette} left-3 sm:left-4 ${part < 14 ? "opacity-0" : ""}`}>À plat</span>
      <span aria-hidden className={`${etiquette} right-3 sm:right-4 ${part > 86 ? "opacity-0" : ""}`}>En 3D</span>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 w-[3px] -translate-x-1/2 bg-craie" style={{ left: `${part}%` }}>
        <span className="absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-craie text-foret shadow-fiche">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 6 3.5 12 9 18M15 6l5.5 6L15 18" />
          </svg>
        </span>
      </span>
      <label htmlFor={id} className="sr-only">Comparer le plan à plat et la vue en 3D</label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        value={part}
        onChange={(e) => setPart(Number(e.target.value))}
        aria-valuetext={`${part} % de plan à plat`}
        className="absolute inset-0 h-full w-full cursor-ew-resize touch-pan-y appearance-none bg-transparent opacity-0"
      />
    </div>
  );
}
