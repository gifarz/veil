interface Props {
  size?: number;
  className?: string;
}

/**
 * Geometric Veil brand mark: a precision diamond aperture ("V" folded with a
 * central eclipsed slit) representing encrypted conviction hidden in plain sight.
 */
export function BrandMark({ size = 28, className }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Outer crisp monochrome badge */}
      <rect width="64" height="64" rx="16" fill="#0a0a0a" />
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="15"
        stroke="rgba(255,255,255,0.2)"
        strokeWidth="1.5"
      />
      {/* Upper veiled chevron / V */}
      <path
        d="M14 21L32 50L50 21H41.5L32 36.8L22.5 21H14Z"
        fill="#FFFFFF"
      />
      {/* Inner hidden slit (privacy veil bar) */}
      <path
        d="M20 15.5H44L40.5 21H23.5L20 15.5Z"
        fill="rgba(255,255,255,0.38)"
      />
      {/* Core eclipsed diamond inside the V */}
      <path
        d="M32 23.5L37.5 30L32 36.5L26.5 30L32 23.5Z"
        fill="#0A0A0A"
        stroke="#FFFFFF"
        strokeWidth="2"
      />
      <circle cx="32" cy="30" r="2.2" fill="#FFFFFF" />
    </svg>
  );
}
