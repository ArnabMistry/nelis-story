"use client";

interface FlowerFallbackProps {
  visible: boolean;
  revealMs: number;
}

/**
 * Graceful non-WebGL botanical Stargazer lily fallback.
 */
export function FlowerFallback({ visible, revealMs }: FlowerFallbackProps) {
  return (
    <div
      className="relative flex items-center justify-center w-[min(78vw,340px)] h-[min(78vw,340px)]"
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "scale(1)" : "scale(0.96)",
        transition: `opacity ${revealMs}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${revealMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
      role="img"
      aria-label="A single pink Stargazer lily resting against a midnight-black background"
    >
      <svg
        viewBox="0 0 320 320"
        className="w-full h-full overflow-visible drop-shadow-[0_0_28px_rgba(232,140,165,0.22)]"
        fill="none"
      >
        <defs>
          <radialGradient id="petal-inner" cx="50%" cy="68%" r="65%">
            <stop offset="0%" stopColor="#e6cf42" stopOpacity="0.88" />
            <stop offset="28%" stopColor="#d1194d" stopOpacity="0.95" />
            <stop offset="72%" stopColor="#f26b91" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#ffe3ec" stopOpacity="0.96" />
          </radialGradient>
          <radialGradient id="petal-outer" cx="50%" cy="68%" r="65%">
            <stop offset="0%" stopColor="#b01440" stopOpacity="0.88" />
            <stop offset="68%" stopColor="#e3567e" stopOpacity="0.86" />
            <stop offset="100%" stopColor="#ffd9e5" stopOpacity="0.9" />
          </radialGradient>
        </defs>

        {/* Outer 3 petals */}
        {[30, 150, 270].map((angle) => (
          <g key={`outer-${angle}`} transform={`rotate(${angle} 160 160)`}>
            <path
              d="M160 160 C138 118, 128 66, 160 28 C192 66, 182 118, 160 160 Z"
              fill="url(#petal-outer)"
              stroke="#ffdbe7"
              strokeOpacity="0.32"
              strokeWidth="0.9"
            />
          </g>
        ))}

        {/* Inner 3 wider petals */}
        {[90, 210, 330].map((angle) => (
          <g key={`inner-${angle}`} transform={`rotate(${angle} 160 160)`}>
            <path
              d="M160 160 C128 116, 118 64, 160 24 C202 64, 192 116, 160 160 Z"
              fill="url(#petal-inner)"
              stroke="#ffe6ef"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <path
              d="M160 156 Q160 95 160 44"
              stroke="#7a0626"
              strokeOpacity="0.45"
              strokeWidth="1.2"
            />
            <circle cx="152" cy="112" r="1.6" fill="#5e031d" opacity="0.8" />
            <circle cx="167" cy="106" r="1.5" fill="#5e031d" opacity="0.8" />
            <circle cx="156" cy="94" r="1.3" fill="#5e031d" opacity="0.75" />
            <circle cx="165" cy="90" r="1.4" fill="#5e031d" opacity="0.75" />
          </g>
        ))}

        {/* Stamens and pistil */}
        {[18, 78, 138, 198, 258, 318].map((angle) => (
          <g key={`stamen-${angle}`} transform={`rotate(${angle} 160 160)`}>
            <path
              d="M160 160 Q168 122 174 96"
              stroke="#d7dc66"
              strokeWidth="1.4"
              strokeLinecap="round"
              opacity="0.9"
            />
            <ellipse
              cx="175"
              cy="94"
              rx="4.2"
              ry="2.2"
              transform="rotate(-25 175 94)"
              fill="#b84a18"
            />
          </g>
        ))}
        <circle cx="160" cy="158" r="3.4" fill="#a2b552" />
      </svg>
    </div>
  );
}
