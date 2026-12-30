import * as React from 'react'

export function BrandMark({ size }: { size: number }) {
  const id = React.useId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
      width={size}
      height={size}
      viewBox="72 72 368 368"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={`${id}-bowl`} x2="0.2" y2="1">
          <stop stopColor="#dff5e9" />
          <stop offset="1" stopColor="#bfe7d4" />
        </linearGradient>
      </defs>
      <g strokeLinecap="round" strokeLinejoin="round">
        <path
          fill="#fffbf2"
          stroke="#156c40"
          strokeWidth="18"
          d="M112 245 C109 206 116 175 142 151 L150 109 C153 93 164 90 177 98 L218 124 Q256 114 294 124 L335 98 C348 90 359 93 362 109 L370 151 C396 175 403 206 400 245 Q256 270 112 245Z"
        />
        <path
          fill="none"
          stroke="#e9cf9f"
          strokeWidth="13"
          d="M222 177l10 -8 M264 187l10 6 M293 154l7 7"
        />
        <path
          fill={`url(#${id}-bowl)`}
          stroke="#156c40"
          strokeWidth="18"
          d="M87 251 C85 238 95 232 108 234 Q256 254 404 234 C417 232 427 238 425 251 C418 311 377 355 325 375 C315 379 315 383 320 392 C327 406 320 415 306 416 Q256 420 206 416 C192 415 185 406 192 392 C197 383 197 379 187 375 C135 355 94 311 87 251Z"
        />
        <g fill="#135e39">
          <circle cx="190" cy="300" r="17" />
          <circle cx="322" cy="300" r="17" />
          <path
            d="M221 324c7 14 24 15 35 0 11 15 28 14 35 0"
            fill="none"
            stroke="#135e39"
            strokeWidth="16"
          />
        </g>
        <g fill="#f5a49a">
          <ellipse cx="161" cy="324" rx="17" ry="10" />
          <ellipse cx="351" cy="324" rx="17" ry="10" />
        </g>
      </g>
    </svg>
  )
}
