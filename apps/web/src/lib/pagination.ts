export function queryPage(value: string | null) {
  const number = Number(value)
  return Number.isInteger(number) && number >= 1 && number <= 10000 ? number : 1
}

/** Paginate a stored response for rendering; never imply coverage beyond the supplied list. */
export function pageWindow<T>(items: T[], requested: number, pageSize = 20) {
  const page = Math.min(requested, Math.max(1, Math.ceil(items.length / pageSize)))
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize }
}
