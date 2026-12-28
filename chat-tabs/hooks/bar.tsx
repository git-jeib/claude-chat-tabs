import type { Elements, RenderElement } from 'claude-code'

import type { Chat, Group, Mark } from '../types'
import { mix } from './mix'

// shadcn/ui's Tabs colors, with the app's own grays: the message box is `active`, the sidebar
// `rest`, the chat behind it all `page`. Raw, as a fade needs both of its ends.
const LIGHT = {
  page: '#ffffff',
  active: '#ffffff',
  rest: '#fafafa',
  hover: '#f0f0f1',
  border: '#e4e4e7',
  outline: '#a1a1aa',
  ink: '#09090b',
  dim: '#71717a',
  // The tabs not being read, and the icons.
  soft: '#8f8f98',
  error: '#dc2626',
  working: '#d97757',
  done: '#2563eb',
  tip: '#f4f4f5',
}
const DARK: typeof LIGHT = {
  page: '#191919',
  active: '#303030',
  rest: '#1f1f1f',
  hover: '#292929',
  border: '#3a3a3a',
  outline: '#606066',
  ink: '#f4f4f5',
  dim: '#a1a1aa',
  soft: '#8f8f98',
  error: '#f87171',
  working: '#e08a6d',
  done: '#60a5fa',
  tip: '#2a2a2a',
}
export const colorsOf = (isDark: boolean) => (isDark ? DARK : LIGHT)
// A group's own color is as dark in both modes: white words, and a darker shade under the pointer.
const ON_GROUP = '#ffffff'
const GROUP_SHADE = '#09090b'
export const TAB_ROWS = 2
export const CLOSE = 3
// The dot before the name of a chat that is working or done.
const DOT = 2
// The room the strip has on each side to move to where the message box really is.
export const ROOM = 4
// The faint line between tabs, a sliver of a column.
const LINE = 0.12
export const PLUS = 4
export const FIND = 4
export const CHEVRON = 3
// What the tabs leave free: the hide button at the left end, search and + at the right.
const ENDS = CHEVRON + FIND + PLUS
const NAME = 22

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text

export const NEW = 'new'
export const HIDE = 'hide'
export const SEARCH = 'search'

export type Item =
  | { kind: 'group'; id: string; group: Group; label: string; x: number; width: number }
  | { kind: 'tab'; id: string; tab: Chat; color?: string; x: number; width: number }

const GROUP_NAME = 14
// A closed group keeps room after its name for the dot of the tabs in it.
const nameWidth = (part: { group: Group; label: string }) => part.label.length + 4 + (part.group.isClosed ? 1 : 0)

type Part = { group: Group; label: string } | { tab: Chat; color?: string }

// Tabs in order, each group's tabs together behind its name, wherever its first tab is.
const partsOf = (tabs: Chat[], groups: Group[], current: string, width: number) => {
  const parts: Part[] = []
  const done = new Set<string>()
  for (const tab of tabs) {
    const group = groups.find(one => one.members.includes(tab.id))
    if (!group) {
      parts.push({ tab })
      continue
    }
    if (done.has(group.id)) continue
    done.add(group.id)
    const members = group.members.flatMap(id => tabs.find(one => one.id === id) ?? [])
    const name = cut(group.name, GROUP_NAME)
    parts.push({ group, label: group.isClosed ? `${name} ${members.length}` : name })
    for (const member of members) {
      // The tab being read stays in view even in a hidden group.
      if (!group.isClosed || member.id === current) parts.push({ tab: member, color: group.color })
    }
  }
  const names = parts.reduce((sum, part) => sum + ('group' in part ? nameWidth(part) : 0), 0)
  const count = parts.filter(part => 'tab' in part).length
  // Like Chrome: tabs shrink as more open.
  const step = Math.max(7, Math.min(NAME + 5, Math.floor((width - ENDS - names) / Math.max(1, count))))
  const sizeOf = (part: Part | undefined) => (!part ? 0 : 'group' in part ? nameWidth(part) : step)
  return { parts, sizeOf }
}

/**
 * How many tabs and names are left out at the left end, when not all fit: as few as keep the
 * tab being read in view, and the one after it, so a click on the last one goes on from there.
 */
export const skipOf = (tabs: Chat[], groups: Group[], current: string, width: number): number => {
  const { parts, sizeOf } = partsOf(tabs, groups, current, width)
  const at = parts.findIndex(part => 'tab' in part && part.tab.id === current)
  if (at < 0) return 0
  const room = width - ENDS
  let size = sizeOf(parts[at]) + sizeOf(parts[at + 1])
  let skip = at
  while (skip > 0 && size + sizeOf(parts[skip - 1]) <= room) {
    skip -= 1
    size += sizeOf(parts[skip])
  }
  return skip
}

export const layOut = (tabs: Chat[], groups: Group[], current: string, width: number, skip: number): Item[] => {
  const { parts, sizeOf } = partsOf(tabs, groups, current, width)
  const items: Item[] = []
  let x = CHEVRON
  for (const part of parts.slice(skip)) {
    const size = sizeOf(part)
    if (x + size > width - FIND - PLUS) break
    items.push(
      'group' in part
        ? { kind: 'group', id: part.group.id, ...part, x, width: size }
        : { kind: 'tab', id: part.tab.id, ...part, x, width: size },
    )
    x += size
  }
  return items
}

type Look = {
  items: Item[]
  leftOf: (item: Item) => number
  glowOf: (id: string) => number
  dragged: string
  current: string
  problem: string
  isHidden: boolean
  isDark: boolean
  marks: Record<string, Mark>
  /** How bright the dot of a working chat is now, 0 to 1. */
  pulse: number
  width: number
  /** How far it has slid down behind the message box: 0 is up, 1 is gone. */
  fold: number
}

/** The tab bar as it looks at one moment. */
export const drawBar = ({ Box, Text }: Pick<Elements['desktop'], 'Box' | 'Text'>, look: Look): RenderElement => {
  const { items, leftOf, glowOf, dragged, current, problem, isHidden, isDark, marks, pulse, width, fold } = look
  const color = colorsOf(isDark)
  const top = problem ? 1 : 0

  // Math signs, not arrows: they sit at the same height as the +.
  const chevron = (glyph: string, size: number, rows: number) => (
    <Box width={size} height={rows} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={mix(color.rest, color.hover, glowOf(HIDE))}>
      <Text color={mix(color.soft, color.ink, glowOf(HIDE))}>{glyph}</Text>
    </Box>
  )
  // A round border rounds all four corners. The spare row under the tabs hangs
  // below the message box's edge, where the app cuts it off, so only the top two
  // show. The app pads a bordered Box, so what is on it is placed, not laid out.
  const card = (rows: number, down: number, inside: RenderElement) => (
    // As it slides away, the page's color hides the plain copy under it.
    <Box width={width + 0.3} height={rows + 1} backgroundColor={down > 0 ? color.page : undefined}>
      <Box
        position="absolute"
        top={down}
        left={0}
        width={width + 0.3}
        height={rows + 1}
        padding={0}
        borderStyle="round"
        borderColor={color.border}
        backgroundColor={color.rest}
        overflow="hidden"
      >
        <Box position="absolute" top={0} left={0}>{inside}</Box>
      </Box>
    </Box>
  )
  if (isHidden) return card(1, 0, chevron('∧', width, 1))

  return card(top + TAB_ROWS, fold * (top + TAB_ROWS), (
    <Box flexDirection="column" width={width}>
      {problem !== '' && (
        <Box height={1} width={width} paddingLeft={1} backgroundColor={color.rest}>
          <Text color={color.error} wrap="truncate-end">{problem}</Text>
        </Box>
      )}
      <Box flexDirection="row" height={TAB_ROWS} width={width}>
        {chevron('∨', CHEVRON - LINE, TAB_ROWS)}
        <Box width={LINE} height={TAB_ROWS} flexShrink={0} backgroundColor={color.border} />
        {items.map(item => {
          const left = leftOf(item)
          if (item.kind === 'group') {
            // Closed, its name speaks for the tabs out of sight: one at work comes first.
            const inside = item.group.isClosed ? item.group.members.filter(id => id !== current).map(id => marks[id]) : []
            const state = inside.includes('working') ? 'working' : inside.includes('done') ? 'done' : undefined
            return (
              <Box position="absolute" top={0} left={left} width={item.width} height={TAB_ROWS} flexDirection="row" alignItems="center" paddingLeft={1} flexShrink={0}>
                <Box width={item.label.length + 2} flexShrink={0} height={1} paddingLeft={1} backgroundColor={mix(item.group.color, GROUP_SHADE, glowOf(item.id) * 0.3)}>
                  <Text color={ON_GROUP} wrap="truncate-end">{item.label}</Text>
                </Box>
                {state && (
                  <Box width={1.5} paddingLeft={0.5} flexShrink={0}>
                    <Text color={state === 'done' ? color.done : mix(color.rest, color.working, pulse)}>●</Text>
                  </Box>
                )}
              </Box>
            )
          }
          const { tab, color: mark, width: step } = item
          const isActive = tab.id === current
          const glow = tab.id === dragged ? 1 : glowOf(tab.id)
          const isHeld = tab.id === dragged
          const isLit = isActive || glow > 0
          const ground = isActive || isHeld ? color.active : mix(color.rest, color.hover, glow)
          // The chat being read has nothing new to look at.
          const state = isActive && marks[tab.id] === 'done' ? undefined : marks[tab.id]
          const taken = (isLit ? CLOSE : 0) + (state ? DOT : 0)
          return (
            <Box position="absolute" top={0} left={left} flexDirection="row" width={step} height={TAB_ROWS}>
              <Box
                flexDirection="row"
                alignItems="center"
                width={step - LINE}
                height={TAB_ROWS}
                backgroundColor={ground}
              >
                {state && (
                  <Box width={DOT} paddingLeft={1}>
                    <Text color={state === 'done' ? color.done : mix(ground, color.working, pulse)}>●</Text>
                  </Box>
                )}
                <Box width={step - LINE - taken} paddingLeft={1}>
                  <Text color={isActive ? color.ink : mix(color.soft, color.ink, glow)} wrap="truncate-end">{cut(tab.title, step - 2 - taken)}</Text>
                </Box>
                {isLit && (
                  <Box width={CLOSE} justifyContent="center">
                    <Text color={isActive ? color.dim : mix(color.rest, color.dim, glow)}>×</Text>
                  </Box>
                )}
              </Box>
              <Box width={LINE} height={TAB_ROWS} flexShrink={0} backgroundColor={color.border} />
              {(isActive || isHeld) && (
                <Box position="absolute" top={0} left={0} width={step} height={0.06} backgroundColor={color.outline} />
              )}
              {(isActive || isHeld) && (
                <Box position="absolute" top={0} left={0} width={LINE} height={TAB_ROWS} backgroundColor={color.outline} />
              )}
              {(isActive || isHeld) && (
                <Box position="absolute" top={0} left={step - LINE} width={LINE} height={TAB_ROWS} backgroundColor={color.outline} />
              )}
              {mark && (
                <Box position="absolute" top={0} left={0} width={step} height={0.12} backgroundColor={mark} />
              )}
            </Box>
          )
        })}
        <Box flexGrow={1} />
        <Box width={FIND} height={TAB_ROWS} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={mix(color.rest, color.hover, glowOf(SEARCH))}>
          <Text color={mix(color.soft, color.ink, glowOf(SEARCH))}>{'\u{1F50D}\uFE0E'}</Text>
        </Box>
        <Box width={PLUS} height={TAB_ROWS} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={mix(color.rest, color.hover, glowOf(NEW))}>
          {/* Drawn, as text here has one size: a + of about 12 pixels. */}
          <Box position="absolute" top={(TAB_ROWS - 0.08) / 2} left={(PLUS - 1.5) / 2} width={1.5} height={0.08} backgroundColor={mix(color.soft, color.ink, glowOf(NEW))} />
          <Box position="absolute" top={(TAB_ROWS - 0.7) / 2} left={(PLUS - 0.17) / 2} width={0.17} height={0.7} backgroundColor={mix(color.soft, color.ink, glowOf(NEW))} />
        </Box>
      </Box>
    </Box>
  ))
}
