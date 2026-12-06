"use client";

import type { FlowerInteractionState } from "@/types/story";

interface FlowerFallbackProps {
  visible: boolean;
  targetMode: "single" | "bouquet";
  interactionState: FlowerInteractionState;
  revealMs: number;
}

function LilyHeadSvg({ idPrefix }: { idPrefix: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${idPrefix}-inner`} cx="50%" cy="68%" r="65%">
          <stop offset="0%" stopColor="#e6cf42" stopOpacity="0.88" />
          <stop offset="28%" stopColor="#d1194d" stopOpacity="0.95" />
          <stop offset="72%" stopColor="#f26b91" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#ffe3ec" stopOpacity="0.96" />
        </radialGradient>
        <radialGradient id={`${idPrefix}-outer`} cx="50%" cy="68%" r="65%">
          <stop offset="0%" stopColor="#b01440" stopOpacity="0.88" />
          <stop offset="68%" stopColor="#e3567e" stopOpacity="0.86" />
          <stop offset="100%" stopColor="#ffd9e5" stopOpacity="0.9" />
        </radialGradient>
      </defs>

      {[30, 150, 270].map((angle) => (
        <g key={`outer-${angle}`} transform={`rotate(${angle} 0 0)`}>
          <path
            d="M0 0 C-18 -34, -26 -76, 0 -108 C26 -76, 18 -34, 0 0 Z"
            fill={`url(#${idPrefix}-outer)`}
            stroke="#ffdbe7"
            strokeOpacity="0.32"
            strokeWidth="0.8"
          />
        </g>
      ))}

      {[90, 210, 330].map((angle) => (
        <g key={`inner-${angle}`} transform={`rotate(${angle} 0 0)`}>
          <path
            d="M0 0 C-26 -36, -34 -78, 0 -112 C34 -78, 26 -36, 0 0 Z"
            fill={`url(#${idPrefix}-inner)`}
            stroke="#ffe6ef"
            strokeOpacity="0.45"
            strokeWidth="0.9"
          />
          <path
            d="M0 -4 Q0 -52 0 -94"
            stroke="#7a0626"
            strokeOpacity="0.45"
            strokeWidth="1"
          />
          <circle cx="-6" cy="-40" r="1.4" fill="#5e031d" opacity="0.8" />
          <circle cx="6" cy="-45" r="1.3" fill="#5e031d" opacity="0.8" />
          <circle cx="-4" cy="-54" r="1.2" fill="#5e031d" opacity="0.75" />
          <circle cx="5" cy="-58" r="1.3" fill="#5e031d" opacity="0.75" />
        </g>
      ))}

      {[18, 78, 138, 198, 258, 318].map((angle) => (
        <g key={`stamen-${angle}`} transform={`rotate(${angle} 0 0)`}>
          <path
            d="M0 0 Q7 -30 12 -50"
            stroke="#d7dc66"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.9"
          />
          <ellipse
            cx="13"
            cy="-52"
            rx="3.6"
            ry="1.8"
            transform="rotate(-25 13 -52)"
            fill="#b84a18"
          />
        </g>
      ))}
      <circle cx="0" cy="-2" r="2.8" fill="#a2b552" />
    </>
  );
}

/**
 * Graceful non-WebGL botanical Stargazer lily and reversible 4-flower bouquet fallback.
 */
export function FlowerFallback({
  visible,
  targetMode,
  interactionState,
  revealMs,
}: FlowerFallbackProps) {
  const showBouquet =
    targetMode === "bouquet" ||
    interactionState === "bouquet" ||
    interactionState === "expanding";

  return (
    <div
      className={`relative flex items-center justify-center transition-[width,height] duration-[1600ms] ease-out ${
        showBouquet
          ? "w-[min(92vw,450px)] h-[min(92vw,450px)] -translate-y-6"
          : "w-[min(78vw,340px)] h-[min(78vw,340px)]"
      }`}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "scale(1)" : "scale(0.96)",
        transition: `opacity ${revealMs}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${revealMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
      role="img"
      aria-label={
        showBouquet
          ? "A bouquet of four pink Stargazer lilies against a dark background"
          : "A single pink Stargazer lily resting against a dark background"
      }
    >
      <svg
        viewBox="-200 -210 400 420"
        className="w-full h-full overflow-visible drop-shadow-[0_0_28px_rgba(232,140,165,0.2)]"
        fill="none"
      >
        {/* Stems emerging smoothly in bouquet state */}
        <g
          style={{
            opacity: showBouquet ? 0.92 : 0,
            transition: showBouquet
              ? "opacity 1400ms ease 300ms"
              : "opacity 1100ms ease 200ms",
          }}
        >
          <path
            d="M0 165 Q6 55 4 -52"
            stroke="#447329"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path
            d="M0 165 Q-52 60 -86 -22"
            stroke="#3d6824"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <path
            d="M0 165 Q54 62 90 -10"
            stroke="#3d6824"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <path
            d="M0 165 Q-22 105 -34 46"
            stroke="#447329"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </g>

        {/* Companion flowers (staggered expand & reverse collapse) */}
        <g
          style={{
            opacity: showBouquet ? 1 : 0,
            transform: showBouquet
              ? "translate(-86px, -22px) scale(0.76)"
              : "translate(-86px, -22px) scale(0.25)",
            transition: showBouquet
              ? "opacity 1200ms ease 900ms, transform 1400ms cubic-bezier(0.22, 1, 0.36, 1) 900ms"
              : "opacity 900ms ease 300ms, transform 1100ms cubic-bezier(0.22, 1, 0.36, 1) 300ms",
          }}
        >
          <LilyHeadSvg idPrefix="fb-1" />
        </g>

        <g
          style={{
            opacity: showBouquet ? 1 : 0,
            transform: showBouquet
              ? "translate(90px, -10px) scale(0.74)"
              : "translate(90px, -10px) scale(0.25)",
            transition: showBouquet
              ? "opacity 1200ms ease 1300ms, transform 1400ms cubic-bezier(0.22, 1, 0.36, 1) 1300ms"
              : "opacity 900ms ease 150ms, transform 1100ms cubic-bezier(0.22, 1, 0.36, 1) 150ms",
          }}
        >
          <LilyHeadSvg idPrefix="fb-2" />
        </g>

        <g
          style={{
            opacity: showBouquet ? 1 : 0,
            transform: showBouquet
              ? "translate(-34px, 46px) scale(0.72)"
              : "translate(-34px, 46px) scale(0.25)",
            transition: showBouquet
              ? "opacity 1200ms ease 1700ms, transform 1400ms cubic-bezier(0.22, 1, 0.36, 1) 1700ms"
              : "opacity 900ms ease 0ms, transform 1100ms cubic-bezier(0.22, 1, 0.36, 1) 0ms",
          }}
        >
          <LilyHeadSvg idPrefix="fb-3" />
        </g>

        {/* Hero anchor flower */}
        <g
          style={{
            transform: showBouquet
              ? "translate(4px, -52px) scale(0.88)"
              : "translate(0px, 0px) scale(1.06)",
            transition: "transform 1600ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <LilyHeadSvg idPrefix="fb-0" />
        </g>
      </svg>
    </div>
  );
}
