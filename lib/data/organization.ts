export type Details = {
  repeat_rule?: string
  project?: string
  project_id?: string
  section?: string
  section_id?: string
  labels?: string[]
  parent_id?: string
  parent_task_id?: string
  connector?: boolean
}
export type Item = {
  id: string
  name: string
  details?: Details
  todoistId?: string
  done?: boolean
  status?: string
}
export type Kind = 'project' | 'section' | 'label'
export type Entry = { kind: Kind; name: string; project?: string }
export type Selection = {
  project?: string
  section?: string
  label?: string
  parent?: string
}
export const unique = (names: (string | undefined)[]) =>
  [...new Set(names.filter((v): v is string => !!v))].sort((a, b) =>
    a.localeCompare(b),
  )

export function choices(tasks: Item[], saved: Entry[], project?: string) {
  const rows = tasks.map((t) => t.details ?? {})
  return {
    project: unique([
      ...rows.map((d) => d.project),
      ...saved.filter((e) => e.kind === 'project').map((e) => e.name),
    ]),
    section: unique([
      ...rows.filter((d) => d.project === project).map((d) => d.section),
      ...saved
        .filter((e) => e.kind === 'section' && e.project === project)
        .map((e) => e.name),
    ]),
    label: unique([
      ...rows.flatMap((d) => d.labels ?? []),
      ...saved.filter((e) => e.kind === 'label').map((e) => e.name),
    ]),
  }
}

export function hierarchy(tasks: Item[]) {
  const sources = new Map(
    tasks.filter((t) => t.todoistId).map((t) => [t.todoistId, t.id]),
  )
  const parents = new Map<string, string>()
  const children = new Map<string, Item[]>()
  for (const t of tasks) {
    const d = t.details
    const id = d?.parent_task_id || (d?.parent_id && sources.get(d.parent_id))
    if (id) {
      parents.set(t.id, id)
      if (!children.has(id)) children.set(id, [])
      children.get(id)!.push(t)
    }
  }
  function allowed(child: string | undefined, parent: string) {
    const seen = new Set<string>()
    let cur: string | undefined = parent
    while (cur) {
      if (cur === child || seen.has(cur)) return false
      seen.add(cur)
      cur = parents.get(cur)
    }
    return true
  }
  return { parents, children, allowed }
}
export function matches(t: Item, s: Selection, parent?: string) {
  const d = t.details
  return (
    (!s.project || s.project === d?.project) &&
    (!s.section || s.section === d?.section) &&
    (!s.label || d?.labels?.includes(s.label)) &&
    (!s.parent || s.parent === parent)
  )
}
export function changeDetails(d: Details, entry: Entry, next: string): Details {
  const result = { ...d }
  if (entry.kind === 'project' && d.project === entry.name) {
    if (next) result.project = next
    else {
      delete result.project
      delete result.section
      delete result.project_id
      delete result.section_id
    }
  }
  if (
    entry.kind === 'section' &&
    entry.project === d.project &&
    entry.name === d.section
  ) {
    if (next) result.section = next
    else {
      delete result.section
      delete result.section_id
    }
  }
  if (entry.kind === 'label' && d.labels?.includes(entry.name))
    result.labels = unique(d.labels.map((l) => (l === entry.name ? next : l)))
  return result
}
export function changeCatalog(saved: Entry[], entry: Entry, next: string) {
  const rest = saved.filter(
    (e) =>
      !(
        e.kind === entry.kind &&
        e.name === entry.name &&
        e.project === entry.project
      ),
  )
  const rows =
    entry.kind === 'project'
      ? rest.flatMap((e) =>
          e.project !== entry.name
            ? [e]
            : next
              ? [{ ...e, project: next }]
              : [],
        )
      : rest
  if (next) rows.push({ ...entry, name: next })
  return rows
}
