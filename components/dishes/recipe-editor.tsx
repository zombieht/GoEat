'use client'

import { Plus, X } from 'lucide-react'
import { useLocale } from '@/components/i18n-provider'
import { Input, Textarea } from '@/components/ui/input'
import type { RecipeCard } from '@/lib/recipe/card'

export function RecipeEditor({
  card,
  change,
}: {
  card: RecipeCard
  change: (card: RecipeCard) => void
}) {
  const zh = useLocale() === 'zh'
  const { ingredients, steps } = card
  function ingredient(
    i: number,
    patch: Partial<RecipeCard['ingredients'][number]>,
  ) {
    change({
      ...card,
      ingredients: ingredients.map((v, j) =>
        i === j ? { ...v, ...patch } : v,
      ),
    })
  }
  function step(i: number, patch: Partial<RecipeCard['steps'][number]>) {
    change({
      ...card,
      steps: steps.map((v, j) => (i === j ? { ...v, ...patch } : v)),
    })
  }
  const add =
    'flex items-center gap-1 text-sm font-semibold text-accent min-h-11'
  const remove = 'grid h-11 w-8 place-items-center text-secondary'
  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="dish-yield">{zh ? '原方人数' : 'Serves'}</label>
          <Input
            id="dish-yield"
            className="mt-1"
            maxLength={24}
            placeholder={zh ? '如 2人份' : 'e.g. 2'}
            value={card.servings}
            onChange={(e) => change({ ...card, servings: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="dish-difficulty">
            {zh ? '烹饪难度' : 'Difficulty'}
          </label>
          <select
            id="dish-difficulty"
            className="mf-inset mt-1 h-11 w-full px-2"
            value={card.difficulty ?? ''}
            onChange={(e) =>
              change({ ...card, difficulty: Number(e.target.value) || null })
            }
          >
            <option value="">{zh ? '未标注' : 'Not specified'}</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {'★'.repeat(n)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className="min-w-0">
        <legend className="font-semibold">
          {zh ? '食材与用量' : 'Ingredients'}
        </legend>
        <p className="mt-1 text-xs text-secondary">
          {zh
            ? '填写整份菜谱的用量。不确定可留空，「适量」可填在单位栏。'
            : 'Use totals for the recipe. Leave unknowns blank or put “to taste” in the unit.'}
        </p>
        {ingredients.map((item, i) => (
          <div
            key={i}
            className="mt-2 grid grid-cols-[1fr_1fr_2rem] sm:grid-cols-[minmax(0,1fr)_24%_23%_2rem] gap-1"
          >
            <Input
              className="col-span-full min-w-0 px-2 sm:col-span-1"
              value={item.name}
              maxLength={40}
              aria-label={(zh ? '食材 ' : 'Ingredient ') + (i + 1)}
              placeholder={zh ? '食材' : 'Name'}
              onChange={(e) => ingredient(i, { name: e.target.value })}
            />
            <Input
              className="min-w-0 px-2"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              aria-label={(zh ? '用量 ' : 'Amount ') + (i + 1)}
              placeholder={zh ? '用量' : 'Qty'}
              value={item.amount ?? ''}
              onChange={(e) =>
                ingredient(i, {
                  amount: Number.isFinite(e.target.valueAsNumber)
                    ? e.target.valueAsNumber
                    : null,
                })
              }
            />
            <Input
              className="min-w-0 px-2"
              maxLength={16}
              value={item.unit}
              aria-label={(zh ? '单位 ' : 'Unit ') + (i + 1)}
              placeholder={zh ? '单位' : 'Unit'}
              onChange={(e) => ingredient(i, { unit: e.target.value })}
            />
            <button
              type="button"
              className={remove}
              disabled={ingredients.length === 1}
              aria-label={(zh ? '移除食材 ' : 'Remove ingredient ') + (i + 1)}
              onClick={() =>
                change({
                  ...card,
                  ingredients: ingredients.filter((_, j) => j !== i),
                })
              }
            >
              <X size={16} />
            </button>
          </div>
        ))}
        {ingredients.length < 80 && (
          <button
            type="button"
            className={add}
            onClick={() =>
              change({
                ...card,
                ingredients: [
                  ...ingredients,
                  { name: '', amount: null, unit: '' },
                ],
              })
            }
          >
            <Plus size={16} />
            {zh ? '添加食材' : 'Add ingredient'}
          </button>
        )}
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="font-semibold">
          {zh ? '烹饪步骤' : 'Directions'}
        </legend>
        {steps.map((item, i) => (
          <div className="mt-3" key={i}>
            <div className="mb-1 flex items-center gap-2">
              <label htmlFor={'step-' + i} className="font-bold text-accent">
                {i + 1}.
              </label>
              <Input
                maxLength={20}
                value={item.title}
                className="min-w-0 flex-1"
                aria-label={(zh ? '步骤标题 ' : 'Heading ') + (i + 1)}
                placeholder={
                  zh ? '小标题，如「炒糖色」（可选）' : 'Heading (optional)'
                }
                onChange={(e) => step(i, { title: e.target.value })}
              />
              <button
                type="button"
                className={remove}
                disabled={steps.length === 1}
                aria-label={(zh ? '移除步骤 ' : 'Remove step ') + (i + 1)}
                onClick={() =>
                  change({ ...card, steps: steps.filter((_, j) => j !== i) })
                }
              >
                <X size={16} />
              </button>
            </div>
            <Textarea
              id={'step-' + i}
              maxLength={2000}
              value={item.content}
              aria-label={(zh ? '步骤内容 ' : 'Step ') + (i + 1)}
              placeholder={zh ? '写下做法、火候和时间' : 'Describe this step'}
              onChange={(e) => step(i, { content: e.target.value })}
            />
          </div>
        ))}
        {steps.length < 60 && (
          <button
            type="button"
            className={add}
            onClick={() =>
              change({ ...card, steps: [...steps, { title: '', content: '' }] })
            }
          >
            <Plus size={16} />
            {zh ? '添加步骤' : 'Add step'}
          </button>
        )}
      </fieldset>
    </div>
  )
}
