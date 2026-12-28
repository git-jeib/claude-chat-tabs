import type { ClientModule } from 'claude-code'

import type { Chat, Drop, Group, StripProps } from '../types'
import { CHEVRON, CLOSE, drawBar, FIND, HIDE, layOut, NEW, PLUS, ROOM, SEARCH, skipOf, TAB_ROWS } from './bar'
import type { Item } from './bar'
import { EASE_MS } from './mix'
import { move } from './move'

// `over` is the hovered tab's id (or NEW), `glow` how far each one has faded in.
// `drag` is the tab or group name held down, and a drag once it has moved.
// `grab` is how far into the tab it was picked up, `x` where the pointer is now.
// `joins` is the tab or group it was held over long enough to group with.
type Drag = { id: string; from: number; grab: number; x: number; isMoved: boolean; isOff?: boolean; joins?: string }
// `picked` is the tab just clicked: it is the active one at once, before its chat opens.
type Hover = { over: string; glow: Record<string, number>; at: number; drag?: Drag; picked?: string }

const DRAG_FROM = 2
// How far inside the message box's sides the strip stops, for the box's round corners.
const INSET = 1
// What was last told of the strip's place.
let toldFit = ''
let toldAt = 0
let stopFit: (() => void) | undefined
// How far over another tab one must be to be on it at all. From here to its middle, holding
// still groups them; past the middle they change places.
const EDGE = 0.15
const HOLD_MS = 500
// The left end of a group's name means "before the group".
const NAME_EDGE = 0.3

let stopFade: (() => void) | undefined

// Where each tab is drawn right now. It glides to its place in the layout, so
// tabs slide when one is dropped, closed or hidden.
const shownAt = new Map<string, number>()
let goal = new Map<string, number>()
let stopSlide: (() => void) | undefined
let slidAt = 0
// A dropped tab goes to its new place right away. `from` is the order it was
// dropped in: the new place is kept until a new order arrives, or time is up.
let hold: { id: string; drop: Drop; from: string; to: string; until: number } | undefined
// A click on a group name hides or shows it at once. A second one this soon means
// rename, and puts the group back as it was.
const DOUBLE_MS = 350
let clicked: { id: string; stop: () => void } | undefined
// How far the bar has slid down behind the message box: 0 is up, 1 is gone.
let fold = 0
let stopFold: (() => void) | undefined
// Slid down, and waiting for the hooks module to say it is hidden.
let isLeaving = false
let stopPick: (() => void) | undefined
const PULSE_MS = 1400
let stopPulse: (() => void) | undefined
// Waits for a drag to stay still. `restX` is where it last did not.
let stopRest: (() => void) | undefined
let restX = 0
const orderOf = (tabs: Chat[], groups: Group[]) =>
  JSON.stringify([tabs.map(one => one.id), groups.map(one => [one.id, one.members])])
// The tabs as they stand from left to right.
const rowOf = (items: Item[]) => items.filter(one => one.kind === 'tab').map(one => one.id).join()
// Stands in for a group a drop is about to make, only to work out the places.
const madeUp = (members: string[]): Group => ({ id: 'made-up', name: 'g1', color: '', isClosed: false, members })

const Strip: ClientModule<StripProps, Hover> = (props, surface) => {
  const { tabs, groups, problem, isHidden, isDark, marks } = props
  const tell = (data: Parameters<typeof surface.post>[0]) => {
    toldAt = Date.now()
    surface.post(data)
  }
  // The app gives the room beside the message box in whole columns, so the place worked out
  // from it can be a column or two off. The box itself is under the strip's last row.
  const box = surface.beneath.find(one =>
    one.kind === 'interface' && one.y + one.rows > surface.rows - 0.5 && one.x > 0 && one.x < 2 * ROOM + INSET &&
    (isHidden || (one.columns > props.width / 2 && one.x + one.columns < surface.columns)))
  const start = box ? box.x + INSET : ROOM
  const width = box && !isHidden ? box.columns - 2 * INSET - 0.3 : props.width
  const state: Hover = surface.state ?? { over: '', glow: {}, at: 0 }
  const current = state.picked && !problem && tabs.some(one => one.id === state.picked) ? state.picked : props.current
  const glowOf = (id: string) => state.glow[id] ?? 0

  const fade = () => {
    const last = surface.state
    if (!last) return
    const now = Date.now()
    const by = surface.isMotionReduced ? 1 : (now - last.at) / EASE_MS
    const glow: Record<string, number> = {}
    for (const id of new Set([...Object.keys(last.glow), last.over])) {
      if (!id) continue
      const next = Math.max(0, Math.min(1, (last.glow[id] ?? 0) + (id === last.over ? by : -by)))
      if (next > 0) glow[id] = next
    }
    surface.setState({ ...last, glow, at: now })
    if (Object.entries(glow).every(([id, amount]) => id === last.over && amount === 1)) {
      stopFade?.()
      stopFade = undefined
    }
  }

  // One number for every layout of this drawing, so a drag moves tabs and not the whole row.
  const skip = skipOf(tabs, groups, current, width)
  const items = isHidden ? [] : layOut(tabs, groups, current, width, skip)
  const held = state.drag?.isMoved ? state.drag : undefined
  if (!surface.state) {
    shownAt.clear()
    stopSlide = undefined
    stopFade = undefined
    hold = undefined
    fold = isHidden ? 1 : 0
    stopFold = undefined
    isLeaving = false
    clicked = undefined
    stopPick = undefined
    stopPulse = undefined
    stopRest = undefined
    toldFit = ''
    stopFit = undefined
    surface.setState(state)
    // Once it is drawn, the picture that stood in for it can go.
    const stop = surface.every(32, () => {
      stop()
      tell({ act: 'drawn' })
    })
  }
  // The plain copy and the windows over the strip follow it.
  const fit = `${start} ${width}`
  if (box && !isHidden && fit !== toldFit) {
    toldFit = fit
    stopFit?.()
    stopFit = surface.every(50, () => {
      // Of two messages in one frame the app drops the first: this one waits, a click never does.
      if (Date.now() - toldAt < 50 || surface.state?.drag) return
      stopFit?.()
      stopFit = undefined
      surface.post({ act: 'fit', left: start - ROOM, width: width + 0.3 })
    })
  }
  // Only while a dot of a working chat is in view is there something to draw again and again.
  const isPulsing = !surface.isMotionReduced && items.some(one =>
    (one.kind === 'group' && one.group.isClosed ? one.group.members : [one.id]).some(id => marks[id] === 'working'))
  if (isPulsing) stopPulse ??= surface.every(60, () => surface.state && surface.setState({ ...surface.state }))
  else {
    stopPulse?.()
    stopPulse = undefined
  }
  const pulse = isPulsing ? 0.6 + 0.4 * Math.cos((Date.now() % PULSE_MS) / PULSE_MS * 2 * Math.PI) : 1
  const itemAt = (x: number) => items.find(one => x >= one.x && x < one.x + one.width)

  // Inside its own group a tab passes another once its edge is over that one's middle, so it
  // lands where it is seen, wherever it was picked up. `own` is false outside that group.
  const orderAt = (id: string, x: number, left: number): { own: boolean; drop?: Drop } => {
    const group = groups.find(one => one.members.includes(id))
    const mates = items.filter(one => group?.members.includes(one.id))
    const name = items.find(one => one.id === group?.id)
    const me = mates.find(one => one.id === id)
    const last = mates.at(-1)
    // The left end of the name still means "before the group".
    if (!name || !me || !last || x < name.x + name.width * NAME_EDGE || x >= last.x + last.width) return { own: false }
    let drop: Drop | undefined
    for (const one of mates) {
      const middle = one.x + one.width / 2
      if (one.x < me.x && left < middle) return { own: true, drop: { to: 'before', onto: one.id } }
      if (one.x > me.x && left + me.width > middle) drop = { to: 'after', onto: one.id }
    }
    return { own: true, drop }
  }

  // Where a dragged tab would land, by where it is seen: its edge, not the pointer.
  const dropOf = (drag: Drag): Drop | undefined => {
    const { id, x, joins } = drag
    const home = groups.find(one => one.members.includes(id))
    if (drag.isOff && home) return { to: 'out' }
    if (joins && items.some(one => one.id === joins)) return { to: 'join', onto: joins }
    const me = items.find(one => one.id === id)
    if (!me) return undefined
    const left = me.x + shiftOf(id, x - drag.grab)
    const right = left + me.width
    const inHome = orderAt(id, x, left)
    if (inHome.own) return inHome.drop

    const ownerOf = (one: Item) => groups.find(group => group.id === one.id || group.members.includes(one.id))
    const others = items.filter(one => one.id !== id && (!home || ownerOf(one) !== home))
    const end = items.at(-1)
    const lastEnd = end ? end.x + end.width : 0
    // Next to what comes after a group, so not in it.
    const pastGroup = (group: Group, from: number): Drop => {
      const next = others.find(one => one.x > from && ownerOf(one) !== group)
      return next ? { to: 'before', onto: next.id } : { to: 'end' }
    }
    let drop: Drop | undefined
    if (left > me.x) {
      let isInGroup = home !== undefined
      for (const one of others) {
        if (one.x < me.x) continue
        const owner = ownerOf(one)
        // A hidden group is passed as a whole.
        if (right > one.x + one.width * (owner?.isClosed ? 0.9 : 0.5)) {
          const first = items.find(item => item.kind === 'tab' && owner?.members.includes(item.id))
          drop = owner?.isClosed ? pastGroup(owner, one.x)
            : one.kind === 'group' && first ? { to: 'before', onto: first.id }
            : { to: 'after', onto: one.id }
          isInGroup = owner !== undefined && !owner.isClosed
          continue
        }
        // Over the next one, but not past it: between the two, and out of the group.
        if (isInGroup && !(owner && one.kind === 'tab') && right > one.x + one.width * EDGE) drop = { to: 'before', onto: one.id }
        break
      }
      if (drop && (x >= lastEnd || right > lastEnd + me.width * EDGE)) drop = { to: 'end' }
    } else {
      for (const one of others.toReversed()) {
        if (one.x > me.x) continue
        const owner = ownerOf(one)
        if (left >= one.x + one.width * (owner?.isClosed ? 0.1 : 0.5)) break
        drop = { to: 'before', onto: owner?.isClosed ? owner.id : one.id }
      }
    }
    if (drop || !home) return drop
    // Out of its own group, but past nothing yet.
    return left > me.x ? pastGroup(home, me.x) : { to: 'before', onto: home.id }
  }

  // The one a dragged tab is partly over, to group with if it stays there.
  const under = (drag: Drag) => {
    const me = items.find(one => one.id === drag.id && one.kind === 'tab')
    if (!me) return undefined
    const home = groups.find(one => one.members.includes(drag.id))
    const left = me.x + shiftOf(drag.id, drag.x - drag.grab)
    const isRight = left > me.x
    const edge = isRight ? left + me.width : left
    const one = items.find(item => edge > item.x && edge < item.x + item.width)
    if (!one || one.id === drag.id || (home && (home.id === one.id || home.members.includes(one.id)))) return undefined
    const part = isRight ? (edge - one.x) / one.width : (one.x + one.width - edge) / one.width
    return part >= EDGE && part <= (one.kind === 'group' ? 0.9 : 0.5) ? one.id : undefined
  }

  // What moves with a dragged one: a group's name takes its tabs along.
  const partsOf = (id: string) => {
    const group = groups.find(one => one.id === id)
    return items.filter(one => one.id === id || group?.members.includes(one.id))
  }
  // How far a drag has moved its parts, kept between the hide button and search.
  const shiftOf = (id: string, left: number) => {
    const parts = partsOf(id)
    const first = parts[0]?.x ?? 0
    const size = parts.reduce((sum, one) => sum + one.width, 0)
    return Math.max(CHEVRON, Math.min(width - FIND - PLUS - size, left)) - first
  }
  // A group passes a tab, or another group, once its edge is over that one's middle.
  const groupDropAt = (id: string, left: number): Drop | undefined => {
    const mine = partsOf(id)
    const first = mine[0]
    const last = mine.at(-1)
    if (!first || !last) return undefined
    const by = shiftOf(id, left)
    let drop: Drop | undefined
    for (const one of items) {
      if (mine.includes(one)) continue
      const owner = groups.find(group => group.members.includes(one.id))
      if (owner && items.some(item => item.id === owner.id)) continue
      const parts = one.kind === 'group' ? partsOf(one.id) : [one]
      const middle = one.x + parts.reduce((sum, part) => sum + part.width, 0) / 2
      if (one.x > first.x && last.x + last.width + by > middle) drop = { to: 'after', onto: one.id }
      if (one.x < first.x && first.x + by < middle) return { to: 'before', onto: one.id }
    }
    return drop
  }

  // The gap the other tabs leave while one is dragged. In the middle of a tab,
  // where a drop would group, that tab stays still and the gap is beside it.
  const gapAt = (id: string, drop: Drop | undefined): Drop | undefined => {
    if (!drop || drop.to === 'out') return undefined
    if (drop.to !== 'join') return drop
    const from = items.findIndex(one => one.id === id)
    const onto = items.findIndex(one => one.id === drop.onto)
    if (onto > from) return { to: 'before', onto: drop.onto }
    if (items[onto]?.kind === 'tab') return { to: 'after', onto: drop.onto }
    const next = items[onto + 1]
    return next?.kind === 'tab' && next.color && next.id !== id ? { to: 'before', onto: next.id } : undefined
  }

  const order = orderOf(tabs, groups)
  // Tabs and groups are saved one after the other: only with both in is the new order whole.
  if (hold && ((hold.from !== order && rowOf(items) === hold.to) || Date.now() > hold.until)) hold = undefined
  const isTab = held && items.some(one => one.id === held.id && one.kind === 'tab')
  const heldIds = new Set(held ? partsOf(held.id).map(one => one.id) : [])
  const moving = held
    ? { id: held.id, drop: isTab
        ? gapAt(held.id, dropOf(held))
        : groupDropAt(held.id, held.x - held.grab) }
    : hold
  goal = new Map(items.map(item => [item.id, item.x]))
  if (moving?.drop) {
    const next = move(tabs, groups, moving.id, moving.drop, madeUp)
    const places = new Map(layOut(next.tabs, next.groups, current, width, skip).map(item => [item.id, item.x]))
    // Whatever has no place in the new layout, such as an emptied group, is left out.
    goal = new Map(
      items.flatMap(({ id, x }): [string, number][] => {
        const to = places.get(id) ?? (id === moving.id || heldIds.has(id) ? x : undefined)
        return to === undefined ? [] : [[id, to]]
      }),
    )
  }
  for (const id of [...shownAt.keys()]) if (!goal.has(id)) shownAt.delete(id)
  for (const [id, x] of goal) if (!shownAt.has(id)) shownAt.set(id, x)

  const slide = () => {
    const now = Date.now()
    const by = surface.isMotionReduced ? 1 : Math.min(1, (now - slidAt) / (EASE_MS / 3))
    slidAt = now
    const drag = surface.state?.drag
    // Keeps going until the hold is over, so its end is drawn too.
    let isMoving = hold !== undefined
    const dragging = new Set(drag?.isMoved ? partsOf(drag.id).map(one => one.id) : [])
    for (const [id, x] of goal) {
      if (dragging.has(id)) continue
      const from = shownAt.get(id) ?? x
      const to = from + (x - from) * by
      const isThere = Math.abs(x - to) < 0.05
      shownAt.set(id, isThere ? x : to)
      if (!isThere) isMoving = true
    }
    if (surface.state) surface.setState({ ...surface.state })
    if (!isMoving) {
      stopSlide?.()
      stopSlide = undefined
    }
  }
  const startSlide = () => {
    if (stopSlide) return
    slidAt = Date.now()
    stopSlide = surface.every(16, slide)
  }
  if (surface.state && [...goal].some(([id, x]) => !heldIds.has(id) && shownAt.get(id) !== x)) startSlide()

  const startFold = (to: 0 | 1, done?: () => void) => {
    stopFold?.()
    const from = fold
    const start = Date.now()
    stopFold = surface.every(16, () => {
      const amount = surface.isMotionReduced ? 1 : Math.min(1, (Date.now() - start) / EASE_MS)
      fold = from + (to - from) * amount * amount * (3 - 2 * amount)
      surface.setState({ ...(surface.state ?? state) })
      if (amount < 1) return
      stopFold?.()
      stopFold = undefined
      done?.()
    })
  }
  const hide = () => {
    if (isLeaving) return
    isLeaving = true
    startFold(1, () => tell({ act: 'hide' }))
  }
  if (isHidden) {
    isLeaving = false
    if (!stopFold) fold = 1
  } else if (fold === 1 && !stopFold && !isLeaving) startFold(0)

  const plusAt = Math.floor(width - PLUS)
  const findAt = Math.floor(width - FIND - PLUS)
  const top = problem ? 1 : 0
  const hover = (over: string, drag?: Drag) => {
    const last = surface.state ?? state
    if (over === last.over) {
      if (drag !== last.drag) surface.setState({ ...last, drag })
      return
    }
    const item = items.find(one => one.id === over)
    // No full name while dragging: a drop could lose its place to it in the same frame.
    if (!drag) tell({ act: 'hover', title: item?.kind === 'tab' ? item.tab.title : '', x: (item?.x ?? 0) + start - ROOM })
    surface.setState({ ...last, over, at: Date.now(), drag })
    stopFade?.()
    stopFade = surface.every(16, fade)
  }

  surface.onPointer(event => {
    if (stopFold || isLeaving) return
    const cell = event.x - start
    const fine = (event.fine?.x ?? event.x) - start
    const isBeside = fine < 0 || fine >= width + 0.3
    if (isHidden) {
      if (isBeside) hover('')
      else if (event.type === 'down' && event.button === 'left') tell({ act: 'hide' })
      else if (event.type !== 'down') hover(event.type === 'leave' ? '' : HIDE)
      return
    }
    const isOff = event.type === 'leave' || isBeside || event.y < top || event.y >= top + TAB_ROWS
    const x = isOff ? -1 : event.fine ? fine : cell
    const item = itemAt(x)
    const over = item?.id ?? (x >= plusAt ? NEW : x >= findAt ? SEARCH : x >= 0 && x < CHEVRON ? HIDE : '')
    const drag = (surface.state ?? state).drag
    // How far the pointer is from the strip's right and bottom ends: with that the windows find
    // the strip on the screen, whatever else the app shows beside or under it.
    const spot: Record<string, number> = event.fine ? { right: width + 0.3 - fine, down: top + TAB_ROWS - event.fine.y } : {}

    if (event.type === 'down') {
      if (event.button === 'right') return
      if (item?.kind === 'tab') {
        if (event.button === 'middle' || x - item.x >= item.width - CLOSE) {
          tell({ act: 'close', id: item.id, ...spot })
          return
        }
      }
      if (event.button !== 'left') return
      const at = fine
      if (item) hover(over, { id: item.id, from: at, grab: at - item.x, x: at, isMoved: false })
      else if (over === NEW) tell({ act: 'new' })
      else if (over === SEARCH) tell({ act: 'search', ...spot })
      else if (over === HIDE) hide()
      return
    }

    if (event.type === 'up' && drag) {
      const held = items.find(one => one.id === drag.id)
      stopRest?.()
      stopRest = undefined
      // The app tells no place once the pointer has left.
      const dropped = { ...drag, x: fine, isOff }
      const to = !drag.isMoved || !held
        ? undefined
        : held.kind === 'tab' ? dropOf(dropped) : groupDropAt(held.id, dropped.x - drag.grab)
      if (to) {
        const next = move(tabs, groups, drag.id, to, madeUp)
        hold = { id: drag.id, drop: to, from: order, to: rowOf(layOut(next.tabs, next.groups, current, width, skipOf(next.tabs, next.groups, current, width))), until: Date.now() + 800 }
      }
      const last = surface.state ?? state
      const isPick = !drag.isMoved && held?.kind === 'tab'
      surface.setState({ ...last, drag: undefined, picked: isPick ? held.id : last.picked })
      if (!held) return
      if (!drag.isMoved && held.kind === 'group') {
        const isDouble = clicked?.id === held.id
        clicked?.stop()
        clicked = undefined
        if (isDouble) tell({ act: 'rename', id: held.id })
        else {
          const stop = surface.every(DOUBLE_MS, () => {
            stop()
            clicked = undefined
          })
          clicked = { id: held.id, stop }
          tell({ act: 'toggle', id: held.id })
        }
      } else if (!drag.isMoved) {
        // The picture for the switch is taken a few frames later, with this one active.
        tell({ act: 'open', id: held.id, ...spot })
        // Still here after this long: the chat did not open.
        stopPick?.()
        stopPick = surface.every(5000, () => {
          stopPick?.()
          stopPick = undefined
          if (surface.state) surface.setState({ ...surface.state, picked: undefined })
        })
      }
      if (!drag.isMoved) return
      if (to) tell({ act: 'move', id: held.id, ...to })
      startSlide()
      return
    }

    if (!drag) return hover(over)
    const at = event.type === 'leave' ? drag.x : fine
    const isMoved = drag.isMoved || isOff || Math.abs(at - drag.from) >= DRAG_FROM
    if (!isMoved) return hover(over, drag)
    // The full name would stay behind at the tab's old place.
    if (!drag.isMoved) tell({ act: 'hover', title: '', x: 0 })
    const tab = items.find(one => one.id === drag.id && one.kind === 'tab')
    const by = shiftOf(drag.id, at - drag.grab)
    for (const part of partsOf(drag.id)) shownAt.set(part.id, part.x + by)
    const isStill = drag.isMoved && Math.abs(at - restX) < 1.5
    const next: Drag = { ...drag, x: at, isMoved: true, isOff, joins: isStill ? drag.joins : undefined }
    if (tab && !isStill) {
      restX = at
      stopRest?.()
      stopRest = surface.every(HOLD_MS, () => {
        stopRest?.()
        stopRest = undefined
        const now = surface.state?.drag
        const joins = now?.isMoved ? under(now) : undefined
        if (now && joins) hover(joins, { ...now, joins })
      })
    }
    // Only a tab or group it would join lights up; a gap shows a place between.
    hover(next.joins ?? '', next)
  })

  const dragged = held?.id ?? ''
  // What is dragged is drawn last, over the others.
  const drawn = items.filter(item => goal.has(item.id)).sort((a, b) => Number(heldIds.has(a.id)) - Number(heldIds.has(b.id)))

  const { Box } = surface.elements
  const bar = drawBar(surface.elements, {
    items: drawn,
    leftOf: item => shownAt.get(item.id) ?? item.x,
    glowOf,
    dragged,
    current,
    problem,
    isHidden,
    isDark,
    marks,
    pulse,
    width,
    fold,
  })
  return <Box position="absolute" top={0} left={start}>{bar}</Box>
}

export default Strip
