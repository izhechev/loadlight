import { it, expect } from 'vitest'
import { projectGroups, projectKey } from './projectGroups'
it('groups imported and local tasks by project while keeping unassigned tasks separate', () => {
  const rows = [
    { details: { project: 'University' } },
    { details: { project: 'Money' } },
    { details: { project: 'University' } },
    {},
    { details: { project: 'No project' } },
  ]
  const groups = projectGroups(rows, ['Music', 'Money'])
  expect(groups).toHaveLength(5)
  expect(
    groups.reduce(
      (sum, g) => sum + rows.filter((t) => projectKey(t) === g.id).length,
      0,
    ),
  ).toBe(rows.length)
  expect(groups.filter((g) => g.name === 'University')).toHaveLength(1)
  expect(projectGroups([])).toEqual([])
})
