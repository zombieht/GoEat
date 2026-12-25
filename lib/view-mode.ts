export type ViewMode = 'grid' | 'list'

export const DISHES_VIEW_COOKIE = 'goeat_dishes_view'
export const PICKER_VIEW_COOKIE = 'goeat_picker_view'

export function parseViewMode(value: string | undefined): ViewMode | undefined {
  return value === 'grid' || value === 'list' ? value : undefined
}
