export type RecipeCard = {
  difficulty: number | null
  servings: string
  ingredients: { name: string; amount: number | null; unit: string }[]
  steps: { title: string; content: string }[]
}

export function amountText(
  item: RecipeCard['ingredients'][number],
  factor = 1,
) {
  if (item.amount === null) return item.unit
  return Number((item.amount * factor).toPrecision(8)) + item.unit
}

// Keep instructions readable for text clients, search and legacy menu exports.
export function recipeText(card: RecipeCard) {
  return [
    '食材',
    ...card.ingredients.map((item) =>
      ('• ' + item.name + ' ' + amountText(item)).trim(),
    ),
    '',
    '做法',
    ...card.steps.map(
      ({ title, content }, i) =>
        i + 1 + '. ' + (title ? title + '：' : '') + content,
    ),
  ].join('\n')
}
