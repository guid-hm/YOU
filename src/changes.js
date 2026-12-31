// The in-memory model uses structural sharing. A save sends only changed entities.
function mapChanges(before = {}, after = {}) {
  if (before === after) return []
  const changed = []
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[key] !== after[key]) changed.push([key, after[key] ?? null])
  }
  return changed
}
const byId = (items) => Object.fromEntries(items.map((item) => [item.id, item]))
export function changesFor(before, after) {
  const patch = {}
  const keys = ['name', 'weekday', 'originalDay', 'planningDate', 'dismissedPlanning', 'sample']
  if (!before || keys.some((key) => before[key] !== after[key])) {
    patch.settings = Object.fromEntries(keys.map((k) => [k, after[k]]))
  }
  for (const key of ['goals', 'categories', 'letters']) {
    const a = before?.[key] || [],
      b = after[key] || []
    if (a === b) continue
    const previous = byId(a)
    const changes = mapChanges(previous, byId(b)).filter(([id, item]) => {
      const old = previous[id]
      if (key !== 'goals' || !old || !item) return true
      const fields = new Set([...Object.keys(old), ...Object.keys(item)])
      fields.delete('archived')
      if ([...fields].some((k) => old[k] !== item[k])) return true
      if (!!old.archived !== !!item.archived) (patch.archives ??= []).push([id, !!item.archived])
      return false
    })
    if (changes.length) patch[key] = changes
    if (a.length !== b.length || b.some((row, i) => a[i]?.id !== row.id))
      patch[key + 'Order'] = b.map((row) => row.id)
  }
  for (const key of ['checks', 'lines', 'drafts', 'reviews']) {
    const changes = mapChanges(before?.[key], after[key])
    if (changes.length)
      patch[key] =
        key === 'reviews'
          ? changes.map(([id, review]) => {
              // The server resolves membership from the committed goal versions.
              if (!review) return [id, null]
              const { scope, ...record } = review
              return [id, record]
            })
          : changes
  }
  if (before?.changes !== after.changes) {
    const schedule = (db) => Object.fromEntries((db?.changes || []).map((x) => [x.day, x.weekday]))
    patch.schedule = mapChanges(schedule(before), schedule(after))
  }
  if (before?.entries !== after.entries) {
    const values = mapChanges(before?.entries, after.entries).flatMap(([id, days]) =>
      mapChanges(before?.entries?.[id], days || {}).map(([day, value]) => [id, day, value]),
    )
    if (values.length) patch.entries = values
  }
  return patch
}
