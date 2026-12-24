import * as React from 'react'

export function BrandMark({ size }: { size: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="currentColor"
    >
      <path d="M5 21 7 6Q8 3 11 5L19 11Q24 10 29 11L37 5Q40 3 41 6L43 21Q24 18 5 21M3 24Q24 21 45 24Q44 36 32 40L33 44H15L16 40Q4 36 3 24" />
      <g fill="white">
        <circle cx="16" cy="29" r="2" />
        <circle cx="32" cy="29" r="2" />
      </g>
      <path
        d="M19 33Q21 36 24 33Q27 36 29 33"
        fill="none"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}
