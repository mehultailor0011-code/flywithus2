import { useEffect, useId, useRef, useState, type CSSProperties } from "react";

/**
 * FlyWithUsLoader
 * ------------------------------------------------------------
 * Pure React + TSX loader. Koi CSS file / HTML nahi, koi extra library nahi.
 * Animation requestAnimationFrame se chalti hai, styles inline hain.
 *
 * Sequence (loop):
 *   1. "F" left se slide hoke aata hai
 *   2. Orange swoosh neeche se upar draw hota hai
 *   3. Teeno bars ek-ek karke upar uthte hain (growth)
 *   4. Logo thoda hover karta hai (udaan), phir fade hoke dobara chalta hai
 *
 * Usage:
 *   <FlyWithUsLoader />                      // full screen
 *   <FlyWithUsLoader fullscreen={false} />   // kisi container ke andar
 *   <FlyWithUsLoader progress={62} />        // real progress dikhana ho to
 */

type Props = {
  /** Logo ki width px me */
  size?: number;
  /** Full screen overlay ya inline */
  fullscreen?: boolean;
  /** Logo ke neeche ka text. "" dalo to hide ho jayega */
  label?: string;
  /** 0-100. Do to bar is value ko follow karega, warna loop ke saath chalega */
  progress?: number;
  /** Background colour (fullscreen me) */
  background?: string;
};

const NAVY = "#0f2a5c";
const NAVY_LIGHT = "#1d4a9a";
const ORANGE = "#ff8a00";
const ORANGE_DEEP = "#f26a00";

export const FLY_WITH_US_LOADER_CYCLE_MS = 3800;
const LOOP_MS = FLY_WITH_US_LOADER_CYCLE_MS;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const seg = (t: number, start: number, dur: number) => clamp((t - start) / dur);
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOutCubic = (x: number) =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

function useLoopTime(periodMs: number, reduceMotion: boolean) {
  const [t, setT] = useState(reduceMotion ? 2200 : 0);
  const raf = useRef<number>(0);

  useEffect(() => {
    if (reduceMotion) return;
    const start = performance.now();
    const tick = (now: number) => {
      setT((now - start) % periodMs);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [periodMs, reduceMotion]);

  return t;
}

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true,
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduce(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduce;
}

const BARS: { points: string }[] = [
  { points: "288,286 335,269 335,345 288,345" },
  { points: "360,250 407,232 407,345 360,345" },
  { points: "432,214 480,194 480,345 432,345" },
];

export default function FlyWithUsLoader({
  size = 260,
  fullscreen = true,
  label = "Fly with Us",
  progress,
  background = "#ffffff",
}: Props) {
  const uid = useId().replace(/:/g, "");
  const reduceMotion = usePrefersReducedMotion();
  const t = useLoopTime(LOOP_MS, reduceMotion);

  // ---- timeline ----
  const fIn = easeOutCubic(seg(t, 0, 800));
  const swoosh = easeInOutCubic(seg(t, 350, 1200));
  const barScale = BARS.map((_, i) => easeOutBack(seg(t, 1100 + i * 260, 520)));
  const hover = seg(t, 1900, 1100);
  const exit = easeInOutCubic(seg(t, 3100, 700));

  const bob = Math.sin(hover * Math.PI) * 8; // upar jaake wapas
  const tilt = Math.sin(hover * Math.PI) * -2.5;
  const groupOpacity = 1 - exit;
  const groupScale = 1 + exit * 0.06;

  const autoProgress = clamp(t / (LOOP_MS - 500)) * 100;
  const barPct = progress !== undefined ? Math.min(100, Math.max(0, progress)) : autoProgress;

  // ---- styles ----
  const wrap: CSSProperties = fullscreen
    ? {
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 28,
      }
    : {
        width: "100%",
        minHeight: size * 1.4,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 28,
      };

  const textStyle: CSSProperties = {
    margin: 0,
    fontFamily:
      "'Trebuchet MS', 'Segoe UI', system-ui, -apple-system, sans-serif",
    fontSize: Math.max(15, size * 0.085),
    fontWeight: 700,
    letterSpacing: "0.14em",
    color: NAVY,
    opacity: 0.55 + 0.45 * Math.abs(Math.sin((t / LOOP_MS) * Math.PI * 2)),
  };

  const trackStyle: CSSProperties = {
    width: size * 0.62,
    height: 4,
    borderRadius: 4,
    background: "rgba(15,42,92,0.12)",
    overflow: "hidden",
  };

  const fillStyle: CSSProperties = {
    width: `${barPct}%`,
    height: "100%",
    borderRadius: 4,
    background: `linear-gradient(90deg, ${ORANGE_DEEP}, ${ORANGE})`,
  };

  return (
    <div
      style={wrap}
      role="status"
      aria-live="polite"
      aria-label={label ? `${label} loading` : "Loading"}
    >
      <svg
        width={size}
        height={size * (380 / 600)}
        viewBox="0 0 600 380"
        style={{ overflow: "visible" }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`navy-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={NAVY} />
            <stop offset="100%" stopColor={NAVY_LIGHT} />
          </linearGradient>
          <linearGradient id={`orange-${uid}`} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor={ORANGE_DEEP} />
            <stop offset="100%" stopColor={ORANGE} />
          </linearGradient>
          {/* swoosh ko left-to-right "draw" karne ke liye */}
          <clipPath id={`reveal-${uid}`}>
            <rect x="60" y="0" width={520 * swoosh} height="380" />
          </clipPath>
        </defs>

        <g
          opacity={groupOpacity}
          transform={`translate(300 190) scale(${groupScale}) rotate(${tilt}) translate(-300 ${
            -190 + -bob
          })`}
        >
          {/* F — navy */}
          <g
            opacity={fIn}
            transform={`translate(${(1 - fIn) * -60} 0)`}
            fill={`url(#navy-${uid})`}
          >
            <path d="M470 40 H255 C198 40 162 82 148 135 L135 182 C165 130 210 123 245 123 C320 123 385 119 412 106 Z" />
            <path d="M130 198 C150 152 205 150 245 150 C300 150 340 148 372 146 C332 172 262 180 232 206 C175 238 125 276 88 319 Z" />
          </g>

          {/* swoosh + arrow — orange */}
          <g clipPath={`url(#reveal-${uid})`}>
            <path
              fill={`url(#orange-${uid})`}
              d="M98 342 C135 280 205 235 295 205 C380 177 440 140 480 102 L452 92 L565 68 L530 172 L510 138 C470 178 400 205 330 232 C270 255 235 290 215 345 Z"
            />
          </g>

          {/* bars — growth */}
          {BARS.map((b, i) => (
            <g
              key={i}
              transform={`translate(0 345) scale(1 ${Math.max(0, barScale[i])}) translate(0 -345)`}
              opacity={clamp(barScale[i] * 3)}
            >
              <polygon points={b.points} fill={NAVY} />
            </g>
          ))}
        </g>
      </svg>

      {label !== "" && <p style={textStyle}>{label}</p>}
      <div style={trackStyle}>
        <div style={fillStyle} />
      </div>
    </div>
  );
}
