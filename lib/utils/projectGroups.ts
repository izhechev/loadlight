import { COLOR_OPTIONS, type Category } from '@/lib/store/categoryStore'

type Row = { details?: { project?: string } }
export function projectKey(task: Row) {
  const name = task.details?.project?.trim()
  return name ? 'project:' + name : 'unassigned'
}

export function projectGroups(tasks: Row[], saved: string[] = []): Category[] {
  const names = new Set(
    [...saved, ...tasks.map((t) => t.details?.project)]
      .map((n) => n?.trim())
      .filter((n): n is string => !!n),
  )
  const groups = [...names]
    .sort((a, b) => a.localeCompare(b))
    .map((name, i): Category => ({
      id: 'project:' + name,
      name,
      emoji: 'default',
      color: COLOR_OPTIONS[i % COLOR_OPTIONS.length].key,
    }))
  if (tasks.some((t) => projectKey(t) === 'unassigned'))
    groups.push({
      id: 'unassigned',
      name: 'No project',
      emoji: 'default',
      color: 'sky',
    })
  return groups
}
