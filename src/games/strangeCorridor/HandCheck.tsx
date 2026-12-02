"use client";

/**
 * The "hand ticks it off" moment when you pick a spot (rulebook §5): a finger
 * comes in and taps where you clicked, a ripple spreads, then a marker check
 * is drawn on the spot. Purely visual — the board spawns one per pick at the
 * pointer position (or the crosshair while the mouse is locked) and drops it
 * after `HAND_CHECK_MS`.
 */

export const HAND_CHECK_MS = 1400;

export interface HandCheckFx {
  key: number;
  x: number;
  y: number;
}

const CSS = `
@keyframes sc-hand { 0% { transform: translate(26px, 40px) scale(1.25) rotate(-14deg); opacity: 0 }
  18% { transform: translate(0, 0) scale(1) rotate(-8deg); opacity: 1 }
  26% { transform: translate(0, 3px) scale(.86) rotate(-6deg) }
  36% { transform: translate(0, 0) scale(1) rotate(-8deg) }
  70% { transform: translate(6px, 10px) scale(1) rotate(-8deg); opacity: 1 }
  100% { transform: translate(30px, 46px) scale(1.1) rotate(-16deg); opacity: 0 } }
@keyframes sc-ring { 0%, 20% { transform: translate(-50%, -50%) scale(.2); opacity: 0 }
  24% { opacity: .9 } 70%, 100% { transform: translate(-50%, -50%) scale(1.7); opacity: 0 } }
@keyframes sc-tick { 0%, 30% { stroke-dashoffset: 40 } 52%, 100% { stroke-dashoffset: 0 } }
@keyframes sc-tickbox { 0%, 28% { opacity: 0; transform: translate(-50%, -50%) scale(.6) }
  34% { opacity: 1; transform: translate(-50%, -50%) scale(1.12) }
  44%, 80% { opacity: 1; transform: translate(-50%, -50%) scale(1) }
  100% { opacity: 0; transform: translate(-50%, -62%) scale(.95) } }
@media (prefers-reduced-motion: reduce) { .sc-hand, .sc-ring { animation: none !important; opacity: 0 } }
`;

export default function HandCheck({ fx }: { fx: HandCheckFx[] }) {
  if (fx.length === 0) return null;
  return (
    <>
      <style>{CSS}</style>
      {fx.map((f) => (
        <div key={f.key} className="pointer-events-none absolute z-30" style={{ left: f.x, top: f.y }} aria-hidden>
          <span className="sc-ring absolute top-0 left-0 h-12 w-12 rounded-full border-[3px] border-sky-300" style={{ animation: `sc-ring ${HAND_CHECK_MS}ms ease-out forwards` }} />
          <span className="absolute top-0 left-0" style={{ animation: `sc-tickbox ${HAND_CHECK_MS}ms ease-out forwards` }}>
            <svg width="44" height="44" viewBox="0 0 26 26" className="drop-shadow-[0_2px_3px_rgba(0,0,0,.8)]">
              <path d="M4.5 13.5 L10.5 19.5 L22 6" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="40" style={{ animation: `sc-tick ${HAND_CHECK_MS}ms ease-out forwards` }} />
              <path d="M4.5 13.5 L10.5 19.5 L22 6" fill="none" stroke="#0ea5e9" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="40" style={{ animation: `sc-tick ${HAND_CHECK_MS}ms ease-out forwards` }} />
            </svg>
          </span>
          {/* 👆's fingertip sits at the top middle of the glyph */}
          <span className="sc-hand absolute text-[34px] leading-none drop-shadow-[0_3px_4px_rgba(0,0,0,.7)]" style={{ left: -17, top: -2, transformOrigin: "50% 0", animation: `sc-hand ${HAND_CHECK_MS}ms cubic-bezier(.3,.7,.3,1) forwards` }}>
            👆
          </span>
        </div>
      ))}
    </>
  );
}
