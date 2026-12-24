'use client'

import { useId, useRef, useState } from 'react'
import { Download, Minus, Plus } from 'lucide-react'
import { useLocale } from '@/components/i18n-provider'
import { amountText, type RecipeCard } from '@/lib/recipe/card'
import { RecipeArt } from './recipe-art'

const serif = '"Songti SC", "Noto Serif CJK SC", SimSun, serif'
const ink = '#482918'
const accent = '#a44024'

// The same viewBox and line breaks are used by the dialog and PNG export.
function lines(text: string, limit: number) {
  const result: string[] = []
  let line = ''
  let width = 0
  for (const char of text.trim()) {
    const size = /[il. ,:!']/u.test(char)
      ? 0.36
      : /[a-z0-9]/u.test(char)
        ? 0.65
        : 1
    if (
      char === '\n' ||
      (width + size > limit &&
        (width > limit || !/[，。、；：！？）]/.test(char)))
    ) {
      result.push(line)
      line = ''
      width = 0
      if (char === '\n') continue
    }
    line += char
    width += size
  }
  if (line) result.push(line)
  return result
}

function layout(
  name: string,
  card: RecipeCard,
  factor: number,
  cover: boolean,
) {
  const title = lines(name, 10)
  const titleY = cover ? 238 : 59
  const metaY = titleY + (title.length - 1) * 32 + 26
  const foodY = metaY + (card.servings || card.difficulty ? 42 : 12)
  const columns = Math.min(4, card.ingredients.length)
  const cell = 304 / columns
  let y = foodY + 14
  const foods = []
  for (let i = 0; i < card.ingredients.length; i += columns) {
    const row = card.ingredients.slice(i, i + columns).map((item, j) => ({
      x: 28 + cell * (j + 0.5),
      y,
      names: lines(item.name, (cell - 5) / 14),
      amounts: lines(amountText(item, factor), (cell - 5) / 13),
    }))
    foods.push(...row)
    y +=
      51 + Math.max(...row.map((f) => f.names.length + f.amounts.length)) * 17
  }
  const methodY = y + 18
  y = methodY + 28
  const steps = card.steps.map((step) => {
    const heading = step.title ? step.title + '：' : ''
    const body = lines(heading + step.content, 16)
    const entry = {
      y,
      heading,
      body,
      icon: step.title || step.content.slice(0, 12),
    }
    y += Math.max(44, body.length * 22 + 12)
    return entry
  })
  return { title, titleY, metaY, foodY, foods, methodY, steps, height: y + 28 }
}

function Heading({ y, label }: { y: number; label: string }) {
  return (
    <g transform={'translate(27 ' + y + ')'}>
      <rect x="0" y="-14" width="3" height="16" rx="1.5" fill={accent} />
      <text x="10" fontSize="18" fontWeight="bold" fontFamily={serif}>
        {label}
      </text>
      <path d="M121-5H306" stroke="#dcc4a1" />
      <path d="m302-5 4-3 4 3-4 3Z" fill="#c59463" />
    </g>
  )
}

function servingsLabel(servings: string, factor: number, zh: boolean) {
  const match = servings.match(
    /^(\d+)(?:\s*([-–~至～])\s*(\d+))?\s*(人份?|份|servings?)?$/i,
  )
  if (!match)
    return servings && factor !== 1 ? servings + ' × ' + factor : servings
  const end = match[3] ? match[2] + Number(match[3]) * factor : ''
  return (
    Math.round(Number(match[1]) * factor) +
    end +
    (match[4] || (zh ? '人份' : ' servings'))
  )
}

export function RecipePoster({
  name,
  card,
  imagePath,
}: {
  name: string
  card: RecipeCard
  imagePath: string | null
}) {
  const zh = useLocale() === 'zh'
  const original = card.servings.match(
    /^([1-9]\d?)\s*(?:人份?|份|servings?)?$/i,
  )
  const base = original ? Number(original[1]) : 1
  const [quantity, setQuantity] = useState(base)
  const factor = quantity / base
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const ref = useRef<SVGSVGElement>(null)
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const cover = imagePath ? '/api/uploads/' + imagePath : null
  const page = layout(name, card, factor, Boolean(cover))
  const { height } = page
  const meta = [
    card.difficulty &&
      (zh ? '难度 ' : '') +
        '★'.repeat(card.difficulty) +
        '☆'.repeat(5 - card.difficulty),
    servingsLabel(card.servings, factor, zh),
  ]
    .filter(Boolean)
    .join('    ·    ')
  async function download() {
    if (!ref.current || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const { savePoster } = await import('./save-poster')
      await savePoster(ref.current, name, height)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-center rounded-full bg-trough">
          <button
            type="button"
            aria-label={zh ? '减少份量' : 'Decrease quantity'}
            className="grid size-10 place-items-center disabled:opacity-35"
            disabled={busy || quantity <= 1}
            onClick={() => setQuantity(quantity - 1)}
          >
            <Minus size={16} />
          </button>
          <output className="min-w-12 text-center font-semibold">
            {original
              ? zh
                ? quantity + ' 人份'
                : 'Serves ' + quantity
              : zh
                ? quantity + ' 倍量'
                : quantity + '×'}
          </output>
          <button
            type="button"
            aria-label={zh ? '增加份量' : 'Increase quantity'}
            className="grid size-10 place-items-center disabled:opacity-35"
            disabled={busy || quantity >= 99}
            onClick={() => setQuantity(quantity + 1)}
          >
            <Plus size={16} />
          </button>
        </div>
        <button
          type="button"
          disabled={busy}
          className="mf-tonal flex min-h-10 items-center gap-1 px-3 font-semibold text-accent"
          onClick={download}
        >
          <Download size={16} />
          {busy ? '…' : zh ? '保存长图' : 'Save PNG'}
        </button>
      </div>
      {factor !== 1 && (
        <p className="mb-2 text-xs text-secondary">
          {zh
            ? '仅换算食材表中的数值，做法沿用原文，不改变点菜份数。'
            : 'Only ingredient quantities scale. Directions and orders stay unchanged.'}
        </p>
      )}
      {failed && (
        <p role="alert" className="mb-2 text-sm text-danger">
          {zh
            ? '图片保存失败，请检查封面或重试。'
            : 'Could not save. Check the cover and retry.'}
        </p>
      )}
      <svg
        ref={ref}
        viewBox={'0 0 360 ' + height}
        className="block h-auto w-full rounded-2xl"
        xmlns="http://www.w3.org/2000/svg"
        fill={ink}
        fontFamily="sans-serif"
        role="img"
        aria-label={name}
      >
        <defs>
          <linearGradient id={id + 'paper'} x2="0.6" y2="1">
            <stop stopColor="#f5ebda" />
            <stop offset="1" stopColor="#eadcc3" />
          </linearGradient>
          <clipPath id={id + 'clip'}>
            <rect x="16" y="16" width="328" height="185" rx="13" />
          </clipPath>
          <pattern
            id={id + 'grain'}
            width="23"
            height="29"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M2 4h2m7 14h1m6 6h2M21 8h1M5 24h1"
              stroke="#926636"
              opacity=".13"
              strokeWidth=".7"
            />
          </pattern>
        </defs>
        <rect width="360" height={height} fill={'url(#' + id + 'paper)'} />
        <rect
          x="13"
          y="14"
          width="336"
          height={height - 23}
          rx="15"
          fill="#745435"
          opacity=".12"
        />
        <rect
          x="11"
          y="10"
          width="338"
          height={height - 22}
          rx="15"
          fill="#fffaf1"
          stroke="#d9bc95"
        />
        <rect width="360" height={height} fill={'url(#' + id + 'grain)'} />
        {cover && (
          <image
            href={cover}
            x="16"
            y="16"
            width="328"
            height="185"
            preserveAspectRatio="xMidYMid slice"
            clipPath={'url(#' + id + 'clip)'}
          />
        )}
        <g fill="none" stroke="#c49762" opacity=".45" strokeWidth=".7">
          {[0, 3, 6, 9].map((offset) => (
            <path
              key={offset}
              transform={'translate(0 ' + (page.titleY - 14 + offset) + ')'}
              d="M0 0q10-10 21 0t22 0M317 0q11 10 22 0t21 0"
            />
          ))}
        </g>
        {page.title.map((line, i) => (
          <text
            key={i}
            x="180"
            y={page.titleY + i * 32}
            textAnchor="middle"
            fontFamily={serif}
            fontWeight="bold"
            fontSize="25"
          >
            {line}
          </text>
        ))}
        {meta && (
          <text
            textAnchor="middle"
            x="180"
            y={page.metaY}
            fontSize={Math.min(13, 300 / [...meta].length)}
            fill="#825134"
          >
            {meta}
          </text>
        )}
        <Heading label={zh ? '食材' : 'Ingredients'} y={page.foodY} />
        {page.foods.map(({ x, y, names, amounts }, i) => (
          <g
            key={i}
            transform={'translate(' + x + ' ' + y + ')'}
            textAnchor="middle"
          >
            <svg x="-17" width="34" height="34">
              <RecipeArt name={card.ingredients[i].name} />
            </svg>
            {names.map((line, j) => (
              <text key={j} y={49 + j * 17} fontSize="14" fontWeight="600">
                {line}
              </text>
            ))}
            {amounts.map((line, j) => (
              <text
                key={j}
                y={49 + (names.length + j) * 17}
                fontSize="13"
                fill="#795034"
              >
                {line}
              </text>
            ))}
          </g>
        ))}
        <Heading label={zh ? '步骤' : 'Directions'} y={page.methodY} />
        {page.steps.map(({ y, icon, heading, body }, i) => (
          <g key={i} transform={'translate(0 ' + y + ')'}>
            <svg x="25" y="-14" width="29" height="29">
              <RecipeArt name={icon} step />
            </svg>
            <circle cx="68" cy="-5" r="9" stroke="#b56541" fill="none" />
            <text
              x="68"
              y="-.8"
              fontSize="12"
              fill={accent}
              textAnchor="middle"
            >
              {i + 1}
            </text>
            {body.map((line, j) => (
              <text key={j} x="83" y={j * 22} fontSize="15">
                {j === 0 && line.startsWith(heading) ? (
                  <>
                    <tspan fontWeight="bold">{heading}</tspan>
                    {line.slice(heading.length)}
                  </>
                ) : (
                  line
                )}
              </text>
            ))}
          </g>
        ))}
        <g transform={'translate(180 ' + (height - 32) + ')'} fill="#b3895f">
          <path d="M-65 0h46M19 0h46" stroke="#d8be9d" />
          <path d="M0 3q-2-6-12-6 2 6 12 6M1 3q2-6 11-6Q10 3 1 3M0 0q-5-4 0-10Q5-4 0 0" />
        </g>
      </svg>
      <p className="sr-only">{meta}</p>
      <ul className="sr-only">
        {card.ingredients.map((item, i) => (
          <li key={i}>
            {item.name} {amountText(item, factor)}
          </li>
        ))}
      </ul>
      <ol className="sr-only">
        {card.steps.map((step, i) => (
          <li key={i}>
            {step.title} {step.content}
          </li>
        ))}
      </ol>
    </div>
  )
}
