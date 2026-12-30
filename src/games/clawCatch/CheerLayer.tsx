"use client";

import { useEffect, useRef, useState } from "react";
import { CHEERS, listenCheers, type Cheer, type CheerBus } from "./cheer";

interface Shown extends Cheer {
  key: number;
}

/** Reactions floating up over the machine, with who sent them. */
export default function CheerLayer({ bus, nameOf }: { bus: CheerBus; nameOf: (seat: Cheer["seat"]) => string }) {
  const [shown, setShown] = useState<Shown[]>([]);
  const seq = useRef(0);
  useEffect(
    () =>
      listenCheers(bus, (c) => {
        seq.current += 1;
        const key = seq.current;
        setShown((l) => [...l.slice(-9), { ...c, key }]);
        window.setTimeout(() => setShown((l) => l.filter((x) => x.key !== key)), 1700);
      }),
    [bus],
  );
  return (
    <div aria-live="off" className="pointer-events-none absolute inset-x-0 bottom-24 z-10 h-40">
      {shown.map((c) => (
        <Bubble key={c.key} x={12 + c.seat * 15 + (c.key % 3) * 2} emoji={CHEERS[c.i].emoji} name={nameOf(c.seat)} />
      ))}
    </div>
  );
}

function Bubble({ x, emoji, name }: { x: number; emoji: string; name: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rise = still ? "0px" : "-110px";
    el.current?.animate(
      [
        { opacity: 0, transform: "translate(-50%, 0) scale(0.6)" },
        { opacity: 1, transform: `translate(-50%, calc(${rise} * 0.25)) scale(1.1)`, offset: 0.18 },
        { opacity: 1, transform: `translate(-50%, calc(${rise} * 0.75)) scale(1)`, offset: 0.7 },
        { opacity: 0, transform: `translate(-50%, ${rise}) scale(1)` },
      ],
      { duration: 1650, easing: "ease-out", fill: "forwards" },
    );
  }, []);
  return (
    <div ref={el} className="absolute bottom-0 flex flex-col items-center opacity-0" style={{ left: `${x}%` }}>
      <span className="text-4xl">{emoji}</span>
      <span className="max-w-24 truncate rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-bold text-white">{name}</span>
    </div>
  );
}
