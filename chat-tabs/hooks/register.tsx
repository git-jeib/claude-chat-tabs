import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Answer, Chat, Drop, Fit, Group, Hint, Mark, StripProps } from '../types'
import { drawBar, layOut, ROOM, skipOf } from './bar'
import { findChats, wakeSearch } from './find'
import { EASE_MS } from './mix'
import { readMode } from './mode'
import { move, without } from './move'

// When this module started, to see what a slow first load waits for.
const LOADED_AT = Date.now()
const TABS_KEY = 'tabs'
const GROUPS_KEY = 'groups'
// Dark enough for white text on all of them.
const COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#db2777', '#c2410c', '#0e7490', '#52525b']
const HIDDEN_KEY = 'isHidden'
const CHAT_ID = /^local_[0-9a-f-]+$/i

const tabs = atom({ plugin: 'chat-tabs', key: 'tabs' } as const, [], { shape: 'tabs-1' })
const groups = atom({ plugin: 'chat-tabs', key: 'groups' } as const, [], { shape: 'groups-1' })
const current = atom({ plugin: 'chat-tabs', key: 'current' } as const, '', { shape: 'current-1' })
const isHidden = atom({ plugin: 'chat-tabs', key: 'isHidden' } as const, false, { shape: 'hidden-1' })
const isDark = atom({ plugin: 'chat-tabs', key: 'isDark' } as const, false, { shape: 'dark-1' })
const DARK_KEY = 'isDark'
const marks = atom({ plugin: 'chat-tabs', key: 'marks' } as const, {}, { shape: 'marks-1' })
// The search window stands where the tabs are, so they are not drawn while it is open.
const isSearching = atom({ plugin: 'chat-tabs', key: 'isSearching' } as const, false, { shape: 'searching-1' })
const NO_HINT: Hint = { title: '', x: 0 }
const hint = atom({ plugin: 'chat-tabs', key: 'hint' } as const, { title: '', x: 0 }, { shape: 'hint-1' })
// The strip's own measure of its place. Kept, so the next chat starts out right.
const fit = atom({ plugin: 'chat-tabs', key: 'fit' } as const, { left: 0, width: 0 }, { shape: 'fit-1' })
const FIT_KEY = 'fit'
const toFit = (value: unknown): Fit | undefined => {
  const { left, width } = (value ?? {}) as { left?: unknown; width?: unknown }
  return typeof left === 'number' && typeof width === 'number' && Math.abs(left) <= 2 * ROOM && width >= 20 ? { left, width } : undefined
}
const problem = atom({ plugin: 'chat-tabs', key: 'problem' } as const, '', { shape: 'problem-1' })

const toChats = (value: unknown): Chat[] =>
  (Array.isArray(value) ? value : []).flatMap(one => {
    const id = one?.id ?? one?.sessionId
    return typeof id === 'string' && CHAT_ID.test(id)
      ? [{ id, title: String(one.title || 'Untitled') }]
      : []
  })

// Counts this chat's own changes, so a look at the store from before one does not undo it.
let changes = 0

// Tabs live in the store, so every chat shows the same ones.
const saveTabs = async ($: EngineInterface, change: (list: Chat[]) => Chat[]) => {
  changes += 1
  const next = change(toChats(await $.store.get(TABS_KEY)))
  await $.store.set(TABS_KEY, next)
  await update($, tabs, () => next)
  changes += 1
}

const toGroups = (value: unknown): Group[] =>
  (Array.isArray(value) ? value : []).flatMap(one =>
    typeof one?.id === 'string' && Array.isArray(one.members)
      ? [
          {
            id: one.id,
            name: String(one.name || 'Group'),
            color: COLORS.includes(one.color) ? one.color : '#2563eb',
            isClosed: one.isClosed === true,
            members: one.members.filter((id: unknown) => typeof id === 'string'),
          },
        ]
      : [],
  )

// A group goes when its last tab does, as in Chrome.
const saveGroups = async ($: EngineInterface, change: (list: Group[]) => Group[]) => {
  changes += 1
  const open = toChats(await $.store.get(TABS_KEY))
  const next = change(toGroups(await $.store.get(GROUPS_KEY)))
    .map(one => ({ ...one, members: one.members.filter(id => open.some(tab => tab.id === id)) }))
    .filter(one => one.members.length > 0)
  await $.store.set(GROUPS_KEY, next)
  await update($, groups, () => next)
  changes += 1
}

const newGroup = (list: Group[], members: string[], name?: string): Group => {
  let number = 1
  while (list.some(one => one.name === `g${number}`)) number += 1
  return {
    id: `group-${Date.now().toString(36)}`,
    name: name ?? `g${number}`,
    color: COLORS.find(color => !list.some(one => one.color === color)) ?? '#2563eb',
    isClosed: false,
    members,
  }
}

const toDrop = (data: { to?: unknown; onto?: unknown }): Drop | undefined => {
  const { to, onto } = data
  if (to === 'end' || to === 'out') return { to }
  if ((to === 'join' || to === 'before' || to === 'after') && typeof onto === 'string') return { to, onto }
  return undefined
}

const moveTab = async ($: EngineInterface, id: string, drop: Drop) => {
  const sets = toGroups(await $.store.get(GROUPS_KEY))
  const next = move(toChats(await $.store.get(TABS_KEY)), sets, id, drop, members => newGroup(sets, members))
  await saveTabs($, () => next.tabs)
  await saveGroups($, () => next.groups)
}

// The group whose name was double-clicked: the next /tab-group names it, for a while.
let renaming = { id: '', until: 0 }

// The strip can't take typing, so the new name is typed in the message box.
const startRename = async ($: EngineInterface, id: string) => {
  if ((await $.prompt.read()).text.trim() !== '') {
    $.ui.toast('Send or clear your message first, then double-click the group again.')
    return
  }
  renaming = { id, until: Date.now() + 120_000 }
  const { isFilled } = await $.prompt.fill({ text: '/tab-group ' })
  if (!isFilled) $.ui.toast('Type /tab-group and the new name.')
}

const fail = ($: EngineInterface, what: string, error: unknown) =>
  update($, problem, () => `${what}: ${error instanceof Error ? error.message : String(error)}`)

const openLink = async ($: EngineInterface, link: string) => {
  await update($, problem, () => '')
  try {
    // explorer.exe exits 1 even when it worked, so the code says nothing.
    await $.process.run(['explorer.exe', link])
  } catch (error) {
    await fail($, 'Could not open the chat', error)
  }
}

// What is typed but not sent goes along to the chat being opened. The chat left behind keeps
// its copy, so nothing is lost if this fails; `left` marks it, to know it again as a copy.
const TEXT_KEY = 'typed'
const LEFT_KEY = 'left'
let landing: Promise<void> = Promise.resolve()

// Enough to know a text again without keeping it.
const markOf = (text: string) => {
  let sum = 7
  for (let at = 0; at < text.length; at += 1) sum = (sum * 31 + text.charCodeAt(at)) >>> 0
  return `${text.length}-${sum}`
}

const carryText = async ($: EngineInterface, to: string) => {
  const from = await read($, current)
  if (from === to) return
  // What was on its way to this chat comes first.
  await landing
  const { text } = await $.prompt.read()
  const left = new Map(Object.entries(((await $.store.get(LEFT_KEY)) ?? {}) as Record<string, string>))
  left.delete(from)
  if (from && text) left.set(from, markOf(text))
  await $.store.set(LEFT_KEY, Object.fromEntries([...left].slice(-100)))
  await $.store.set(TEXT_KEY, { to, text, until: Date.now() + 30_000 })
}

const landText = async ($: EngineInterface) => {
  const last = (await $.store.get(TEXT_KEY)) as { to?: unknown; text?: unknown; until?: unknown } | null | undefined
  if (!last || typeof last.text !== 'string') return
  if (Date.now() > Number(last.until)) return void (await $.store.set(TEXT_KEY, null))
  const known = ((await $.store.get(KNOWN_KEY)) ?? {}) as Record<string, string>
  const here = self?.id ?? known[await $.session.id()] ?? (await read($, current))
  if (here !== last.to) return
  await $.store.set(TEXT_KEY, null)
  const left = ((await $.store.get(LEFT_KEY)) ?? {}) as Record<string, string>
  // The message box can come a moment after the tabs.
  for (let tries = 0; tries < 10; tries += 1) {
    const { text } = await $.prompt.read()
    if (text === last.text) return
    // Words of this chat's own stay as they are.
    if (text && left[here] !== markOf(text)) return
    const { isFilled } = await $.prompt.fill({ text: last.text })
    if (isFilled) return
    await $.clock.sleep(150)
  }
}

const linkTo = (id: string) => `claude://claude.ai/epitaxy/${id}`

const openChat = async ($: EngineInterface, id: string) => {
  // A switch never waits long for it, nor fails with it.
  await Promise.race([carryText($, id).catch(() => undefined), $.clock.sleep(400).catch(() => undefined)])
  await openLink($, linkTo(id))
}

const callText = async ($: EngineInterface, server: string, tool: string, args: Record<string, unknown>) => {
  const result = await $.mcp.call(server, tool, args)
  const text = result.content.map(block => ('text' in block ? String(block.text) : '')).join('')
  if (result.isError) throw new Error(text)
  return text
}

const callApp = async ($: EngineInterface, tool: string, args: Record<string, unknown>): Promise<unknown> =>
  JSON.parse(await callText($, 'ccd_session_mgmt', tool, args))

// The app lets no add-on put the cursor in a field over the chat, so the search is a
// small window of its own (window.ps1). It writes what it wants in JSON lines; what it is
// told goes through a file it names and removes. Starting it takes most of a second, so
// one starts out of sight once the pointer is on the strip, and ends itself if unused.
let isSearchOpen = false
let isWindowOn = false
let warmFile = ''
let clickedAt = 0
// How wide the strip was last drawn and how far from the chat's right edge, for the
// window to cover it. A column is one Consolas letter at 14.4 pixels.
let stripColumns = 75
let sideColumns = 12
const COLUMN = 7.917
const ROW = 17
// Where on the strip the last click was. The pointer moves on, so it soon says nothing.
let spot = { right: 0, down: 0, at: 0 }
const SPOT_MS = 300
const placeOf = () => ({
  wide: Math.round(stripColumns * COLUMN),
  side: Math.round(sideColumns * COLUMN),
  ...(Date.now() - spot.at < SPOT_MS ? { right: Math.round(spot.right * COLUMN), down: Math.round(spot.down * ROW) } : {}),
})
// Only the newest search may show its answer.
let searchNumber = 0

const search = async ($: EngineInterface, file: string, number: number, text: string) => {
  searchNumber = number
  const start = Date.now()
  let quickMs = 0
  let facts = {}
  const tell = async (answer: Omit<Answer, 'number'>) => {
    if (isSearchOpen && number === searchNumber) await $.fs.write(file, JSON.stringify({ number, ...answer }))
  }
  let answer: Omit<Answer, 'number'>
  try {
    const { hits, missed, ...rest } = await findChats($, (tool, args) => callText($, 'ccd_session_mgmt', tool, args), text.slice(0, 500), async quick => {
      quickMs ||= Date.now() - start
      await tell({ step: 'busy', hits: quick, error: '' })
    })
    facts = { missed, ...rest }
    answer = { step: 'done', hits, error: missed > 0 ? `${missed} chats could not be read this time.` : '' }
  } catch (error) {
    answer = { step: 'failed', hits: [], error: error instanceof Error ? error.message : String(error) }
  }
  // Kept to see what went wrong when a search fails: no chat text in it.
  await $.store.set('lastSearch', { step: answer.step, hits: answer.hits.length, error: answer.error, ...facts, quickMs, ms: Date.now() - start })
  await tell(answer)
}

const openFound = async ($: EngineInterface, chat: Chat) => {
  await saveTabs($, list => (list.some(one => one.id === chat.id) ? list : [...list, { id: chat.id, title: chat.title }]))
  await openChat($, chat.id)
}

// Tells the waiting window to show, over the strip as it is now.
const showWindow = async ($: EngineInterface) => {
  const file = warmFile
  warmFile = ''
  await $.fs.write(file, JSON.stringify({ act: 'show', isDark: await read($, isDark), ...placeOf() }))
}

// The picture of the tabs that hides the moment the app draws none, between two chats.
const COVER_KEY = 'cover'
let onOpened: ((isOpened: boolean) => void) | undefined

// The waiting window takes the picture and opens the chat. False when it could not open it.
const switchCovered = async ($: EngineInterface, id: string) => {
  if (!warmFile || isSearchOpen) return false
  const file = warmFile
  warmFile = ''
  const opened = new Promise<boolean>(resolve => (onOpened = resolve))
  await $.store.set(COVER_KEY, { file, until: Date.now() + 4000 })
  await $.fs.write(file, JSON.stringify({ act: 'cover', link: linkTo(id), ...placeOf() }))
  return Promise.race([opened, $.clock.sleep(1000).then(() => false)])
}

const switchChat = async ($: EngineInterface, id: string) => {
  // The typed text is read while its chat is still there.
  await Promise.race([carryText($, id).catch(() => undefined), $.clock.sleep(150).catch(() => undefined)])
  // The slower way works without the window, with a blink.
  if (!(await switchCovered($, id).catch(() => false))) await openLink($, linkTo(id))
}

const uncover = async ($: EngineInterface) => {
  const last = (await $.store.get(COVER_KEY)) as { file?: unknown; until?: unknown } | null | undefined
  if (!last || typeof last.file !== 'string') return
  await $.store.set(COVER_KEY, null)
  if (Date.now() < Number(last.until)) await $.fs.write(last.file, JSON.stringify({ act: 'uncover' }))
}

const runWindow = async ($: EngineInterface) => {
  isWindowOn = true
  let file = ''
  let trouble = ''
  let isShown = false
  let isShowing = false
  let rest = ''
  try {
    const argv = ['powershell.exe', '-NoProfile', '-NonInteractive', '-Sta', '-WindowStyle', 'Hidden', '-File', `${$.plugin.root}/hooks/window.ps1`]
    for await (const { stream, text } of $.process.spawn({ argv })) {
      if (stream === 'stderr') {
        trouble += text
        continue
      }
      const lines = (rest + text).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines.filter(one => one.trim())) {
        const data = JSON.parse(line) as { act?: string; file?: string; hasKeyboard?: boolean; number?: number; text?: string; isOpened?: boolean }
        if (data.act === 'warm') {
          file = String(data.file)
          warmFile = file
          if (isSearchOpen) await showWindow($)
        }
        if (data.act === 'opened') onOpened?.(data.isOpened === true)
        if (data.act === 'ready') {
          isShown = true
          isShowing = true
          // It fades in over the tabs, and they go once it hides them.
          void $.clock
            .sleep(EASE_MS + 30)
            .then(() => (isShowing ? update($, isSearching, () => true) : undefined))
            // A reload in between ends the wait.
            .catch(() => undefined)
          await $.store.set('lastWindow', { ms: Date.now() - clickedAt, hasKeyboard: data.hasKeyboard === true })
        }
        // The tabs are back before it fades out, or another chat opens.
        if (data.act === 'closing' || data.act === 'pick') {
          isShowing = false
          await update($, isSearching, () => false)
        }
        if (data.act === 'search') void search($, file, Number(data.number), String(data.text))
        const [chat] = toChats([data])
        if (data.act === 'pick' && chat) void openFound($, chat)
      }
    }
    if (isSearchOpen && !isShown && trouble) throw new Error(trouble.trim().slice(0, 200))
  } finally {
    isWindowOn = false
    warmFile = ''
    isShowing = false
  }
  return isShown
}

const warmWindow = ($: EngineInterface) => {
  if (isWindowOn) return
  const run = async () => {
    const isShown = await runWindow($).catch(() => false)
    if (!isSearchOpen) return
    await endSearch($)
    // Clicked just as it failed or ended unused: that click gets a new one.
    if (!isShown) await openSearch($)
  }
  void run().catch(() => undefined)
}

const endSearch = async ($: EngineInterface) => {
  isSearchOpen = false
  searchNumber = 0
  await update($, isSearching, () => false)
}

const openSearch = async ($: EngineInterface) => {
  if (isSearchOpen) return
  isSearchOpen = true
  clickedAt = Date.now()
  void wakeSearch((tool, args) => callText($, 'ccd_session_mgmt', tool, args))
  await update($, problem, () => '')
  try {
    if (warmFile) await showWindow($)
    // One that is still starting shows as soon as it can.
    if (isWindowOn) return
    if (!(await runWindow($))) throw new Error('the window did not start')
  } catch (error) {
    await fail($, 'Could not open search', error)
  }
  await endSearch($)
}

let isStarting = false

// The app's empty new-chat page runs no mods, so no tabs show there. A chat that
// already has its first message does, so + starts one; the empty page is the fallback.
const startChat = async ($: EngineInterface) => {
  if (isStarting) return
  isStarting = true
  $.ui.toast('Opening a new chat…')
  try {
    const answer = await callText($, 'ccd_session', 'start_session', {
      initiation: 'user_asked',
      title: 'New chat',
      context: 'fresh',
      prompt: 'hi',
      background:
        'The user pressed + on their chat tab bar to open an empty chat. There is no task yet: reply with a one-word hello, use no tools, and wait for their first real message.',
    })
    const id = answer.match(/local_[0-9a-f-]{36}/i)?.[0]
    if (!id) throw new Error(answer.slice(0, 200))
    // It is a chat of its own, not a helper of this one.
    await callText($, 'ccd_session_mgmt', 'detach_session', { session_id: id }).catch(() => '')
    await openChat($, id)
  } catch (error) {
    await openLink($, 'claude://code/new')
    await fail($, 'Could not start a chat', error)
  } finally {
    isStarting = false
  }
}

// The chat the strip is drawn in: the active tab.
let self: Chat | undefined

// Which chat each session was, so its tab is marked at once the next time.
const KNOWN_KEY = 'known'

const markCurrent = async ($: EngineInterface) => {
  const session = await $.session.id()
  const known = new Map(Object.entries(((await $.store.get(KNOWN_KEY)) ?? {}) as Record<string, string>))
  const guess = known.get(session)
  if (guess && !self) await update($, current, () => guess)
  // The app's tools can take a moment to connect when a chat starts.
  for (let tries = 0; tries < 50 && !self; tries += 1) {
    try {
      self = toChats([await callApp($, 'get_session', { session_id: 'self' })])[0]
    } catch {
      await $.clock.sleep(200)
    }
  }
  const chat = self
  if (!chat) return
  await update($, current, () => chat.id)
  if (guess !== chat.id) landing = landing.then(() => landText($)).catch(() => undefined)
  if (guess !== chat.id) {
    known.delete(session)
    known.set(session, chat.id)
    await $.store.set(KNOWN_KEY, Object.fromEntries([...known].slice(-300)))
  }
  await saveTabs($, list =>
    list.some(one => one.id === chat.id)
      ? list.map(one => (one.id === chat.id ? chat : one))
      : [...list, chat],
  )
}

// Another chat may have changed the tabs since this one last looked.
const syncTabs = async ($: EngineInterface) => {
  const before = changes
  const [savedTabs, savedGroups, savedHidden, savedFit] = await Promise.all([$.store.get(TABS_KEY), $.store.get(GROUPS_KEY), $.store.get(HIDDEN_KEY), $.store.get(FIT_KEY)])
  if (before !== changes) return
  const place = toFit(savedFit)
  // Only for the first drawing: after that the strip measures its own chat.
  if (place && (await read($, fit)).width === 0) await update($, fit, () => place)
  const saved = toChats(savedTabs)
  if (JSON.stringify(saved) !== JSON.stringify(await read($, tabs))) await update($, tabs, () => saved)
  const sets = toGroups(savedGroups)
  if (JSON.stringify(sets) !== JSON.stringify(await read($, groups))) await update($, groups, () => sets)
  const hidden = savedHidden === true
  if (hidden !== (await read($, isHidden))) await update($, isHidden, () => hidden)
}

// The app's own word for each chat, as on its sidebar. Every open chat runs this, so whichever
// is first asks, and the rest read its answer from the store.
const MARKS_KEY = 'marks'
const MARKS_MS = 1400
let isAsking = false
const toMark = (state: unknown): Mark | undefined =>
  state === 'working' ? 'working'
    // One that waits for an answer, or failed, is done for now too.
    : state === 'unread' || state === 'needs_input' || state === 'failed' ? 'done'
    : undefined

const askMarks = async ($: EngineInterface) => {
  // The list leaves out the chat that asks.
  const [others, own] = await Promise.all([
    callApp($, 'list_sessions', { limit: 50 }),
    callApp($, 'get_session', { session_id: 'self' }),
  ])
  const found: Record<string, Mark> = {}
  for (const one of [...(Array.isArray(others) ? others : []), own] as { sessionId?: unknown; state?: unknown }[]) {
    const mark = toMark(one?.state)
    if (mark && typeof one.sessionId === 'string') found[one.sessionId] = mark
  }
  return found
}

const syncMarks = async ($: EngineInterface) => {
  if (isAsking || (await read($, isHidden))) return
  isAsking = true
  try {
    const last = (await $.store.get(MARKS_KEY)) as { at?: unknown; marks?: Record<string, Mark> } | null | undefined
    let now = last?.marks ?? {}
    if (!(Date.now() - Number(last?.at) < MARKS_MS)) {
      // Said first, so no other chat asks at the same time.
      await $.store.set(MARKS_KEY, { at: Date.now(), marks: now })
      // An app that does not answer leaves no dot that could be wrong.
      now = await askMarks($).catch(() => ({}))
      await $.store.set(MARKS_KEY, { at: Date.now(), marks: now })
    }
    const open = await read($, tabs)
    const mine = Object.fromEntries(open.flatMap(({ id }): [string, Mark][] => (now[id] ? [[id, now[id]]] : [])))
    if (JSON.stringify(mine) !== JSON.stringify(await read($, marks))) await update($, marks, () => mine)
  } finally {
    isAsking = false
  }
}

let lookedAt = 0
const syncMode = async ($: EngineInterface) => {
  if (Date.now() - lookedAt < 1000) return
  lookedAt = Date.now()
  const now = await readMode($).catch(() => undefined)
  if (now === undefined || now === (await read($, isDark))) return
  await update($, isDark, () => now)
  // Kept, so the next chat starts in the right colors.
  await $.store.set(DARK_KEY, now)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // The tabs come first, so they show as soon as the chat opens.
    const startedAt = Date.now()
    if ((await $.store.get(DARK_KEY)) === true) await update($, isDark, () => true)
    await syncTabs($)
    void syncMode($).catch(() => undefined)
    void $.store.set('lastStart', { loadedAt: LOADED_AT, startedAt, tabsAt: Date.now() }).catch(() => undefined)
    // A reload can end it halfway: the next start does it again.
    void markCurrent($).catch(() => undefined)
    // A reload closes an open search window without a word.
    await update($, isSearching, () => false)
    $.clock.every(1500, () => syncTabs($))
    $.clock.every(1500, () => syncMode($))
    $.clock.every(1500, () => syncMarks($))
    await $.command.register({
      name: 'tab-group',
      description: "Name this chat's tab group, or start one",
      argumentHint: '<name>',
    })
    return next(e)
  })

  on('command.run', { command: 'tab-group' }, async ($, e) => {
    const name = e.args.trim().slice(0, 40)
    if (!name) return { text: 'Type a name after it, like: /tab-group Work' }
    if (renaming.id && Date.now() < renaming.until) {
      const target = renaming.id
      renaming = { id: '', until: 0 }
      await saveGroups($, list => list.map(one => (one.id === target ? { ...one, name } : one)))
      return { text: `The tab group is now "${name}".` }
    }
    const id = await read($, current)
    if (!id) return { text: 'The tabs are still loading. Try again in a few seconds.' }
    await saveGroups($, list =>
      list.some(one => one.members.includes(id))
        ? list.map(one => (one.members.includes(id) ? { ...one, name } : one))
        : [...list, newGroup(list, [id], name)],
    )
    return { text: `This chat's tab group is now "${name}".` }
  })

  // Rows above the message box sit in the app's own card, with a gap under it.
  // A Box floating from the cell beside it can stand right on its top edge.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const { Box, Client, Text } = $.ui.resolve(e)
    if (await read($, isSearching)) return <Box width={0} height={1} />
    // The message box is centered: the pane less the free gutter on each side.
    // 6.1 and the 3.3 below are measured: both ends stop where its corners start to
    // curve. The app draws nothing of ours behind the curve, so past it a gap shows.
    const full = Math.floor(e.props.floatColumns - 2 * e.props.maxColumns) - 6.1
    if (full < 20) return next(e)
    const known = await read($, fit)
    // Kept from another window size, it says nothing of this one.
    const place = Math.abs(known.width - full) <= 4 ? known : { left: 0, width: full }
    stripColumns = place.width
    // The scroll bar takes 16 pixels at the right, so the message box is one column left of the middle.
    sideColumns = (e.props.floatColumns - place.width) / 2 + 1
    // Hidden, only a small button to bring the tabs back stays, where the hide button was.
    const hidden = await read($, isHidden)
    const width = hidden ? 5 : full
    const rows = hidden ? 1 : (await read($, problem)) === '' ? 2 : 3

    const wide = width + 2 * ROOM
    const props: StripProps = {
      tabs: await read($, tabs),
      groups: await read($, groups),
      current: await read($, current),
      problem: await read($, problem),
      isHidden: hidden,
      isDark: await read($, isDark),
      marks: await read($, marks),
      width,
    }

    const tip = await read($, hint)
    const tipWidth = Math.min(width, tip.title.length + 2)
    const tipLeft = Math.max(0, Math.min(tip.x, width - tipWidth))

    // The strip's own code loads anew each time its chat is opened. Until then this plain
    // copy shows in its place, and after that it is hidden under it.
    const inner = (hidden ? width : place.width) - 0.3
    const copy = drawBar({ Box, Text }, {
      ...props,
      width: inner,
      items: hidden ? [] : layOut(props.tabs, props.groups, props.current, inner, skipOf(props.tabs, props.groups, props.current, inner)),
      leftOf: item => item.x,
      glowOf: () => 0,
      dragged: '',
      pulse: 1,
      fold: 0,
    })

    return (
      <Box width={0} height={1}>
        <Box position="absolute" anchor="above" bottom={-1} right={3.3 + full - width - ROOM} width={wide} height={rows + 1}>
          <Box position="absolute" top={0} left={ROOM + place.left} width={inner + 0.3} height={rows + 1}>{copy}</Box>
          <Client
            key="strip"
            module="./strip.tsx"
            props={{ ...props, width: width - 0.3 }}
            width={wide}
            height={rows + 1}
          />
        </Box>
        {tip.title !== '' && !hidden && (
          <Box
            position="absolute"
            anchor="above"
            bottom={rows + 0.4}
            left={tipLeft - width - 3.3}
            width={tipWidth}
          >
            <Client
              key={`tip-${tip.x}`}
              module="./tip.tsx"
              props={{ title: tip.title, width: tipWidth, isDark: props.isDark }}
              width={tipWidth}
              height={1}
            />
          </Box>
        )}
      </Box>
    )
  })

  on('ui.message', { element: 'strip' }, async ($, e, next) => {
    const data = (e.data ?? {}) as { act?: unknown; id?: unknown; title?: unknown; x?: unknown; to?: unknown; onto?: unknown; right?: unknown; down?: unknown }
    if (typeof data.right === 'number' && typeof data.down === 'number') spot = { right: data.right, down: data.down, at: Date.now() }
    if (data.act === 'drawn') {
      await uncover($)
      landing = landText($).catch(() => undefined)
      // Ready for the next switch, even one with no move of the pointer first.
      warmWindow($)
      return next(e)
    }
    if (data.act === 'fit') {
      const now = toFit(data)
      const last = await read($, fit)
      if (now && (now.left !== last.left || now.width !== last.width)) {
        await update($, fit, () => now)
        await $.store.set(FIT_KEY, now)
      }
      return next(e)
    }
    if (data.act === 'hover') {
      const tip: Hint = { title: String(data.title ?? ''), x: Number(data.x) || 0 }
      warmWindow($)
      // Most moves are between places with no name to show: nothing to draw again.
      const shown = await read($, hint)
      if (shown.title !== tip.title || (tip.title !== '' && shown.x !== tip.x)) await update($, hint, () => tip)
      return next(e)
    }
    // A click can leave this chat before the pointer leaves the tab.
    if ((await read($, hint)).title !== '') await update($, hint, () => NO_HINT)
    if (data.act === 'new') void startChat($)
    if (data.act === 'search') void openSearch($)
    if (data.act === 'hide') {
      const hidden = !(await read($, isHidden))
      await $.store.set(HIDDEN_KEY, hidden)
      await update($, isHidden, () => hidden)
    }
    if (data.act === 'rename' && typeof data.id === 'string') await startRename($, data.id)
    // A double click's first click already hid or showed the group: undo that.
    if (data.act === 'toggle' || data.act === 'rename') {
      await saveGroups($, list => list.map(one => (one.id === data.id ? { ...one, isClosed: !one.isClosed } : one)))
    }
    const drop = toDrop(data)
    if (data.act === 'move' && drop && typeof data.id === 'string') await moveTab($, data.id, drop)
    const [chat] = toChats([data])
    if (!chat) return next(e)
    const active = await read($, current)
    if (data.act === 'close') {
      const open = await read($, tabs)
      const at = open.findIndex(one => one.id === chat.id)
      const neighbor = open[at + 1] ?? open[at - 1]
      await saveTabs($, list => list.filter(one => one.id !== chat.id))
      await saveGroups($, list => without(list, chat.id))
      if (chat.id === active && neighbor) await switchChat($, neighbor.id)
    }
    if (data.act === 'open' && chat.id !== active) await switchChat($, chat.id)
    return next(e)
  })
}
