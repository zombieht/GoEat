import 'server-only'
import type { User } from '@/lib/db/schema'
import { authFromRequest } from './tokens'

/** 开放 API 的统一响应格式：成功 { data }，失败 { error: { code, message } } */
const MESSAGES: Record<string, string> = {
  unauthorized: 'Missing, expired or invalid API token',
  tokenReadOnly: 'This API token is read-only',
  notFound: 'Not found',
  badJson: 'Request body must be a JSON object',
  mealNotFound: 'Meal not found',
  dishNotFound: 'Dish not found',
  orderQuantityInvalid: 'quantity must be 1 to order or 0 to cancel',
  orderClosed: 'Ordering is closed for this meal',
  dateFmt: 'date must be YYYY-MM-DD',
  timeFmt: 'time must be HH:MM',
  mealType: 'mealType must be breakfast, lunch or dinner',
  dishNameRequired: 'name is required',
  dishNameTooLong: 'name must be at most 30 characters',
  onlyOwnerDishEdit: 'Only the creator or an admin can edit this dish',
  onlyOwnerDishDel: 'Only the creator or an admin can delete this dish',
  cookOrAdmin: 'Only the cook, creator or an admin can perform this action',
  cannotReopen: 'This meal cannot be reopened for ordering',
  mealNotEditable: 'Finished or cancelled meals cannot change the cook',
  mealCancelled: 'This meal has been cancelled',
  mealPatchInvalid: 'Provide status and/or cook ("me" or null)',
  shoppingDisabled: 'Shopping list is disabled in family settings',
  shoppingActionInvalid: 'Invalid shopping list action',
  statusInvalid: 'status is invalid',
  imageFetch: 'Could not download imageUrl',
  saveFailed: 'Save failed',
  internal: 'Internal server error',
  nameRequired: 'name is required',
  nameTooLong: 'name must be at most 30 characters',
  quantityInvalid: 'quantity must be a number between 0 and 99999',
  dateInvalid: 'expiresOn must be a valid YYYY-MM-DD date',
  locationInvalid: 'location must be fridge, freezer or pantry',
  noteInvalid: 'note must be a string of at most 50 characters',
  recommendBusy: 'A recommendation is already in progress',
  limitInvalid: 'limit must be a positive integer within the endpoint range',
  beforeInvalid: 'before must be the nextBefore value from the previous page',
}

const STATUS: Record<string, number> = {
  unauthorized: 401,
  tokenReadOnly: 403,
  notFound: 404,
  mealNotFound: 404,
  dishNotFound: 404,
  orderClosed: 409,
  cannotReopen: 409,
  mealNotEditable: 409,
  mealCancelled: 409,
  onlyOwnerDishEdit: 403,
  onlyOwnerDishDel: 403,
  cookOrAdmin: 403,
  shoppingDisabled: 403,
  imageFetch: 422,
  saveFailed: 500,
}

const NO_STORE = { 'Cache-Control': 'no-store' }

export function ok(data: unknown, status = 200): Response {
  return Response.json({ data }, { status, headers: NO_STORE })
}

export function fail(code: string, status?: number): Response {
  return Response.json(
    { error: { code, message: MESSAGES[code] ?? code } },
    { status: status ?? STATUS[code] ?? 400, headers: NO_STORE },
  )
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json()
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

type Ctx<P> = { params: Promise<P> }

/** 包一层令牌鉴权与只读权限范围校验 */
export function withApi<P = Record<string, never>>(
  handler: (req: Request, user: User, params: P) => Promise<Response> | Response,
) {
  return async (req: Request, ctx: Ctx<P>) => {
    const auth = authFromRequest(req)
    if (!auth) return fail('unauthorized')
    const method = req.method.toUpperCase()
    if (
      auth.scope === 'read' &&
      method !== 'GET' &&
      method !== 'HEAD' &&
      method !== 'OPTIONS'
    ) {
      return fail('tokenReadOnly', 403)
    }
    try {
      return await handler(req, auth.user, await ctx.params)
    } catch (e) {
      console.error('[api] error', e)
      return fail('internal', 500)
    }
  }
}
