interface LogoProps {
  size?: number;
}

/** Official BNB Chain isometric cube/hexagon mark (monochrome white) */
export function BnbLogo({ size = 22 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="none" aria-label="BNB Chain">
      {/* Top chevron peak */}
      <path d="M60 8L86 23L77.5 28L60 18L42.5 28L34 23L60 8Z" fill="#FFFFFF" />
      {/* Center-top diamond */}
      <path d="M60 27.5L70.5 33.6L60 39.7L49.5 33.6L60 27.5Z" fill="#FFFFFF" />
      {/* Upper-left angled chevron */}
      <path d="M25.5 28L34 33L22.5 39.6V52L14 57V34.6L25.5 28Z" fill="#FFFFFF" />
      {/* Upper-right angled chevron */}
      <path d="M94.5 28L106 34.6V57L97.5 52V39.6L86 33L94.5 28Z" fill="#FFFFFF" />
      {/* Central solid Y-cube core */}
      <path
        d="M60 49.5L77 39.7L87.5 45.8L68.5 56.8V78.8L60 83.7L51.5 78.8V56.8L32.5 45.8L43 39.7L60 49.5Z"
        fill="#FFFFFF"
      />
      {/* Lower-left inner diamond */}
      <path d="M32.5 56L42.5 61.8V73.2L32.5 67.4V56Z" fill="#FFFFFF" />
      {/* Lower-right inner diamond */}
      <path d="M87.5 56V67.4L77.5 73.2V61.8L87.5 56Z" fill="#FFFFFF" />
      {/* Lower-left outer wing */}
      <path d="M14 66L22.5 70.9V85.5L47.5 100V109.8L14 90.4V66Z" fill="#FFFFFF" />
      {/* Lower-right outer wing */}
      <path d="M106 66V90.4L72.5 109.8V100L97.5 85.5V70.9L106 66Z" fill="#FFFFFF" />
      {/* Bottom chevron cap */}
      <path d="M60 93.2L68.5 88.3V98.1L60 103L51.5 98.1V88.3L60 93.2Z" fill="#FFFFFF" />
    </svg>
  );
}

/** Chainlink hexagon mark (monochrome white) */
export function ChainlinkLogo({ size = 22 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-label="Chainlink">
      <path
        d="M16 3L19.8 5.2L23.7 7.4L27.5 9.6V22.4L23.7 24.6L19.8 26.8L16 29L12.2 26.8L8.3 24.6L4.5 22.4V9.6L8.3 7.4L12.2 5.2L16 3ZM16 8.3L9.1 12.3V19.7L16 23.7L22.9 19.7V12.3L16 8.3Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/** Confidential USDC (cUSDC) mark: USDC brackets + crisp dollar + lock ring */
export function CusdcLogo({ size = 22 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-label="cUSDC">
      <circle cx="16" cy="16" r="12.5" stroke="#FFFFFF" strokeWidth="1.8" strokeDasharray="5 2.5" />
      <path
        d="M16 7.5V24.5"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M20.2 12.2C20.2 10.6 18.4 9.6 16 9.6C13.6 9.6 12 10.7 12 12.2C12 13.8 13.4 14.5 16 15.1C18.6 15.7 20.5 16.5 20.5 18.5C20.5 20.4 18.6 21.6 16 21.6C13.4 21.6 11.6 20.5 11.6 18.6"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Zama FHE geometric Z-shield mark (monochrome white) */
export function ZamaFheLogo({ size = 20 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-label="Zama FHE">
      <rect x="4" y="4" width="24" height="24" rx="5" stroke="#FFFFFF" strokeWidth="2" />
      <path
        d="M10.5 11H21.5L11 21H21.5"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

/** Bitcoin (BTC) mark for crypto ecosystem context */
export function BtcLogo({ size = 20 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-label="BTC">
      <path
        d="M14.2 5V8.2M18.2 5V8.2M14.2 23.8V27M18.2 23.8V27M10.5 8.5H18.4C21 8.5 22.8 9.9 22.8 12.1C22.8 13.8 21.7 15 20.1 15.4C22.1 15.8 23.5 17.2 23.5 19.3C23.5 22 21.4 23.5 18.3 23.5H10.5V8.5ZM13.5 14.3H17.8C19.1 14.3 19.9 13.6 19.9 12.5C19.9 11.4 19.1 10.7 17.8 10.7H13.5V14.3ZM13.5 21.3H18.2C19.7 21.3 20.5 20.5 20.5 19.1C20.5 17.7 19.6 16.9 18.1 16.9H13.5V21.3Z"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Ethereum (ETH) mark for crypto ecosystem context */
export function EthLogo({ size = 20 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-label="ETH">
      <path d="M16 3.5L8.2 16.4L16 21L23.8 16.4L16 3.5Z" fill="#FFFFFF" fillOpacity="0.92" />
      <path d="M16 3.5V21L23.8 16.4L16 3.5Z" fill="#D4D4D8" />
      <path d="M16 22.7L8.2 18.1L16 28.5L23.8 18.1L16 22.7Z" fill="#FFFFFF" fillOpacity="0.85" />
    </svg>
  );
}

/** Tether (USDT) mark */
export function UsdtLogo({ size = 20 }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-label="USDT">
      <path d="M8 7H24V11H18.2V14.3C22 14.5 25 15.3 25 16.4C25 17.5 22 18.3 18.2 18.5V25H13.8V18.5C10 18.3 7 17.5 7 16.4C7 15.3 10 14.5 13.8 14.3V11H8V7Z" fill="#FFFFFF" />
      <ellipse cx="16" cy="16.4" rx="7.2" ry="1.4" stroke="#0A0A0A" strokeWidth="1.2" />
    </svg>
  );
}
