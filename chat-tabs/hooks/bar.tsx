import type { Elements, RenderElement } from 'claude-code'

import type { Chat, Group } from '../types'
import { mix } from './mix'

// shadcn/ui's light Tabs colors, with the app's sidebar gray as muted: background, muted, border, foreground,
// muted-foreground, destructive. Raw, so they stay light in dark mode.
const ACTIVE = '#ffffff'
const REST = '#fafafa'
const BORDER = '#e4e4e7'
const OUTLINE = '#a1a1aa'
const INK = '#09090b'
const DIM = '#71717a'
// The tabs not being read, and the icons.
const SOFT = '#8f8f98'
const ERROR = '#dc2626'
export const TAB_ROWS = 2
export const CLOSE = 3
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

const HOVER = '#f0f0f1'
export const NEW = 'new'
export const HIDE = 'hide'
export const SEARCH = 'search'

export type Item =
  | { kind: 'group'; id: string; group: Group; label: string; x: number; width: number }
  | { kind: 'tab'; id: string; tab: Chat; color?: string; x: number; width: number }

const GROUP_NAME = 14
// Tabs in order, each group's tabs together behind its name, wherever its first tab is.
export const layOut = (tabs: Chat[], groups: Group[], current: string, width: number): Item[] => {
  const parts: ({ group: Group; label: string } | { tab: Chat; color?: string })[] = []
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
  const names = parts.reduce((sum, part) => sum + ('group' in part ? part.label.length + 4 : 0), 0)
  const count = parts.filter(part => 'tab' in part).length
  // Like Chrome: tabs shrink as more open.
  const step = Math.max(7, Math.min(NAME + 5, Math.floor((width - ENDS - names) / Math.max(1, count))))
  const items: Item[] = []
  let x = CHEVRON
  for (const part of parts) {
    const size = 'group' in part ? part.label.length + 4 : step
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
  width: number
  /** How far it has slid down behind the message box: 0 is up, 1 is gone. */
  fold: number
}

/** The tab bar as it looks at one moment. */
export const drawBar = ({ Box, Text }: Pick<Elements['desktop'], 'Box' | 'Text'>, look: Look): RenderElement => {
  const { items, leftOf, glowOf, dragged, current, problem, isHidden, width, fold } = look
  const top = problem ? 1 : 0

  // Math signs, not arrows: they sit at the same height as the +.
  const chevron = (glyph: string, size: number, rows: number) => (
    <Box width={size} height={rows} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={mix(REST, HOVER, glowOf(HIDE))}>
      <Text color={mix(SOFT, INK, glowOf(HIDE))}>{glyph}</Text>
    </Box>
  )
  // A round border rounds all four corners. The spare row under the tabs hangs
  // below the message box's edge, where the app cuts it off, so only the top two
  // show. The app pads a bordered Box, so what is on it is placed, not laid out.
  const card = (rows: number, down: number, inside: RenderElement) => (
    // As it slides away, the page's white hides the plain copy under it.
    <Box width={width + 0.3} height={rows + 1} backgroundColor={down > 0 ? ACTIVE : undefined}>
      <Box
        position="absolute"
        top={down}
        left={0}
        width={width + 0.3}
        height={rows + 1}
        padding={0}
        borderStyle="round"
        borderColor={BORDER}
        backgroundColor={REST}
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
        <Box height={1} width={width} paddingLeft={1} backgroundColor={REST}>
          <Text color={ERROR} wrap="truncate-end">{problem}</Text>
        </Box>
      )}
      <Box flexDirection="row" height={TAB_ROWS} width={width}>
        {chevron('∨', CHEVRON - LINE, TAB_ROWS)}
        <Box width={LINE} height={TAB_ROWS} flexShrink={0} backgroundColor={BORDER} />
        {items.map(item => {
          const left = leftOf(item)
          if (item.kind === 'group') {
            return (
              <Box position="absolute" top={0} left={left} width={item.width} height={TAB_ROWS} alignItems="center" paddingLeft={1} flexShrink={0}>
                <Box width={item.width - 2} height={1} paddingLeft={1} backgroundColor={mix(item.group.color, INK, glowOf(item.id) * 0.3)}>
                  <Text color={ACTIVE} wrap="truncate-end">{item.label}</Text>
                </Box>
              </Box>
            )
          }
          const { tab, color, width: step } = item
          const isActive = tab.id === current
          const glow = tab.id === dragged ? 1 : glowOf(tab.id)
          const isHeld = tab.id === dragged
          const isLit = isActive || glow > 0
          const ground = isActive || isHeld ? ACTIVE : mix(REST, HOVER, glow)
          return (
            <Box position="absolute" top={0} left={left} flexDirection="row" width={step} height={TAB_ROWS}>
              <Box
                flexDirection="row"
                alignItems="center"
                width={step - LINE}
                height={TAB_ROWS}
                backgroundColor={ground}
              >
                <Box width={step - LINE - (isLit ? CLOSE : 0)} paddingLeft={1}>
                  <Text color={isActive ? INK : mix(SOFT, INK, glow)} wrap="truncate-end">{cut(tab.title, step - 2 - (isLit ? CLOSE : 0))}</Text>
                </Box>
                {isLit && (
                  <Box width={CLOSE} justifyContent="center">
                    <Text color={isActive ? DIM : mix(REST, DIM, glow)}>×</Text>
                  </Box>
                )}
              </Box>
              <Box width={LINE} height={TAB_ROWS} flexShrink={0} backgroundColor={BORDER} />
              {(isActive || isHeld) && (
                <Box position="absolute" top={0} left={0} width={step} height={0.06} backgroundColor={OUTLINE} />
              )}
              {(isActive || isHeld) && (
                <Box position="absolute" top={0} left={0} width={LINE} height={TAB_ROWS} backgroundColor={OUTLINE} />
              )}
              {(isActive || isHeld) && (
                <Box position="absolute" top={0} left={step - LINE} width={LINE} height={TAB_ROWS} backgroundColor={OUTLINE} />
              )}
              {color && (
                <Box position="absolute" top={0} left={0} width={step} height={0.12} backgroundColor={color} />
              )}
            </Box>
          )
        })}
        <Box flexGrow={1} />
        <Box width={FIND} height={TAB_ROWS} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={mix(REST, HOVER, glowOf(SEARCH))}>
          <Text color={mix(SOFT, INK, glowOf(SEARCH))}>{'\u{1F50D}\uFE0E'}</Text>
        </Box>
        <Box width={PLUS} height={TAB_ROWS} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={mix(REST, HOVER, glowOf(NEW))}>
          {/* Drawn, as text here has one size: a + of about 12 pixels. */}
          <Box position="absolute" top={(TAB_ROWS - 0.08) / 2} left={(PLUS - 1.5) / 2} width={1.5} height={0.08} backgroundColor={mix(SOFT, INK, glowOf(NEW))} />
          <Box position="absolute" top={(TAB_ROWS - 0.7) / 2} left={(PLUS - 0.17) / 2} width={0.17} height={0.7} backgroundColor={mix(SOFT, INK, glowOf(NEW))} />
        </Box>
      </Box>
    </Box>
  ))
}
