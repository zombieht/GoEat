import * as React from 'react'

export function BrandMark({ size }: { size: number }) {
  const id = React.useId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 512 512"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={`${id}-bg`} x2="1" y2="1">
          <stop stopColor="#1e8750" />
          <stop offset="1" stopColor="#105735" />
        </linearGradient>
        <linearGradient id={`${id}-rice`} x2="0.25" y2="1">
          <stop stopColor="#fffdf7" />
          <stop offset="1" stopColor="#fff6e5" />
        </linearGradient>
        <linearGradient id={`${id}-mint`} x2="0.2" y2="1">
          <stop stopColor="#e5f7ed" />
          <stop offset="1" stopColor="#bfe7d4" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="115" fill={`url(#${id}-bg)`} />
      <path
        fill={`url(#${id}-rice)`}
        d="M112 205 C114 183 127 165 142 151 L150 109 C153 93 164 90 177 98 L218 124 Q256 114 294 124 L335 98 C348 90 359 93 362 109 L370 151 C385 165 398 183 400 205 Q401 215 391 216 Q256 233 121 216 Q111 215 112 205Z"
      />
      <path
        d="M222 177l10 -8 M264 187l10 6 M293 154l7 7"
        fill="none"
        stroke="#f1dfbd"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        fill={`url(#${id}-mint)`}
        d="M87 251 C85 238 95 232 108 234 Q256 254 404 234 C417 232 427 238 425 251 C418 311 377 355 325 375 C315 379 315 383 320 392 C327 406 320 415 306 416 Q256 420 206 416 C192 415 185 406 192 392 C197 383 197 379 187 375 C135 355 94 311 87 251Z"
      />
      <circle cx="190" cy="296" r="17" fill="#135e39" />
      <circle cx="322" cy="296" r="17" fill="#135e39" />
      <path
        d="M221 320c7 14 24 15 35 0 11 15 28 14 35 0"
        fill="none"
        stroke="#135e39"
        strokeWidth="16"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ellipse cx="161" cy="320" rx="17" ry="10" fill="#f4a58a" opacity=".75" />
      <ellipse cx="351" cy="320" rx="17" ry="10" fill="#f4a58a" opacity=".75" />
    </svg>
  )
}
