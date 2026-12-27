import type { Chat, Drop, Group } from '../types'

export const without = (list: Group[], id: string) =>
  list.map(one => ({ ...one, members: one.members.filter(member => member !== id) }))

// A whole group moves as its tabs, next to a tab or another group, never into one.
const moveGroup = (tabs: Chat[], groups: Group[], group: Group, drop: Drop) => {
  const mine = tabs.filter(one => group.members.includes(one.id))
  const rest = tabs.filter(one => !group.members.includes(one.id))
  if (drop.to === 'end') return { tabs: [...rest, ...mine], groups }
  if (drop.to !== 'before' && drop.to !== 'after') return { tabs, groups }
  const { onto } = drop
  const other = groups.find(one => one.id === onto || one.members.includes(onto))
  const at = rest.findIndex(one => (other ? other.members.includes(one.id) : one.id === onto))
  if (at < 0) return { tabs, groups }
  return { tabs: rest.toSpliced(at + (drop.to === 'after' ? 1 : 0), 0, ...mine), groups }
}

// A group shows where its earliest tab is, so a tab that joins one is also moved
// next to that tab: otherwise it could drag the whole group to its old place.
export const move = (
  tabs: Chat[],
  groups: Group[],
  id: string,
  drop: Drop,
  start: (members: string[]) => Group,
): { tabs: Chat[]; groups: Group[] } => {
  const whole = groups.find(one => one.id === id)
  if (whole) return moveGroup(tabs, groups, whole, drop)
  const tab = tabs.find(one => one.id === id)
  if (!tab) return { tabs, groups }
  const at = tabs.indexOf(tab)
  const rest = tabs.filter(one => one.id !== id)
  const sets = without(groups, id)
  const firstOf = (group: Group | undefined) => rest.find(one => group?.members.includes(one.id))?.id
  const put = (anchor: string | undefined, isAfter: boolean) => {
    const found = rest.findIndex(one => one.id === anchor)
    return rest.toSpliced(found < 0 ? at : found + (isAfter ? 1 : 0), 0, tab)
  }

  if (drop.to === 'end' || drop.to === 'out') {
    if (drop.to === 'end') return { tabs: [...rest, tab], groups: sets }
    const old = groups.find(one => one.members.includes(id))
    return { tabs: put(firstOf(sets.find(one => one.id === old?.id)), true), groups: sets }
  }

  const named = sets.find(one => one.id === drop.onto)
  const target = named ?? sets.find(one => one.members.includes(drop.onto))
  if (named && drop.to === 'before') return { tabs: put(firstOf(named), false), groups: sets }
  if (named && named.members.length === 0) return { tabs, groups }
  if (!target) {
    return drop.to === 'join'
      ? { tabs: put(drop.onto, true), groups: [...sets, start([drop.onto, id])] }
      : { tabs: put(drop.onto, drop.to === 'after'), groups: sets }
  }
  const place = target.members.indexOf(drop.onto)
  const members =
    place < 0
      ? [...target.members, id]
      : target.members.toSpliced(place + (drop.to === 'before' ? 0 : 1), 0, id)
  return {
    tabs: put(firstOf(target), true),
    groups: sets.map(one => (one.id === target.id ? { ...one, members } : one)),
  }
}
