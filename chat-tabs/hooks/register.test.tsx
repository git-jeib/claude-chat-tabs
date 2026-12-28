import { expect, mock, test } from 'claude-code/testing'

import type { Group } from '../types'
import { colorsOf, layOut, ROOM, skipOf } from './bar'
import { move } from './move'

test('the strip draws, + starts a chat, and the icon opens search', async ($, on) => {
  mock.store(on)
  const ran: string[] = []
  on('ui.message', () => ({}))
  on('ui.toast', () => ({ value: undefined }) as never)
  on('mcp.call', () => ({
    value: { isError: false, content: [{ type: 'text', text: 'Started local_11111111-2222-3333-4444-555555555555' }] },
  }))
  on('process.run', (_, e) => {
    ran.push(e.argv.join(' '))
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  const ui = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await ui.pointer({ type: 'move', x: ROOM + 100, y: 0, in: 'strip' })
  await ui.advance(200)
  await ui.pointer({ type: 'down', x: ROOM + 100, y: 0, button: 'left', in: 'strip' })
  await ui.advance(50)
  await ui.pointer({ type: 'down', x: ROOM + 96, y: 0, button: 'left', in: 'strip' })
  await ui.advance(50)
  expect(ran.length).toBe(1)
  expect(ran[0]).toBe('explorer.exe claude://claude.ai/epitaxy/local_11111111-2222-3333-4444-555555555555')
  await ui.unmount()
})

test('hovering a tab shows its full name', async ($, on) => {
  const title = 'A very long chat name that gets cut on its tab'
  on('store.get', () => ({ value: [{ id: 'local_ab-1', title }] }) as never)
  on('state.get', (_, e) => ({
    value: { value: e.key === 'tabs' ? { shape: 'tabs-1', value: [{ id: 'local_ab-1', title }] } : undefined, version: 1 },
  }) as never)
  on('ui.message', () => ({}))
  let tip = ''
  on('state.set', (_, e) => {
    if (e.key === 'hint') tip = JSON.stringify(e.value)
    return { value: { isSet: true, version: 2 } } as never
  })
  const ui = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await ui.pointer({ type: 'move', x: ROOM + 3, y: 0, in: 'strip' })
  await ui.advance(50)
  expect(tip).toContain(title)
  await ui.unmount()
})

test('the full name draws and fades in', async ($, on) => {
  on('state.get', (_, e) => ({
    value: { value: e.key === 'hint' ? { shape: 'hint-1', value: { title: 'Fish Map', x: 0 } } : undefined, version: 1 },
  }) as never)
  const ui = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await ui.advance(200)
  expect(await ui.find({ type: 'Text', text: /Fish Map/, in: 'tip-0' })).toBeDefined()
  await ui.unmount()
})

test('dragging a tab onto another groups them, and the name hides them', async ($, on) => {
  const list = [{ id: 'local_a1', title: 'Fish Map' }, { id: 'local_b2', title: 'Homepage' }]
  const kept: Record<string, unknown> = { tabs: list }
  const held: Record<string, unknown> = { tabs: { shape: 'tabs-1', value: list } }
  on('store.get', (_, e) => ({ value: kept[e.key] }) as never)
  on('store.set', (_, e) => {
    kept[e.key] = e.value
    return { value: undefined } as never
  })
  on('state.get', (_, e) => ({ value: { value: held[e.key], version: 1 } }) as never)
  on('state.set', (_, e) => {
    held[e.key] = e.value
    return { value: { isSet: true, version: 2 } } as never
  })
  on('ui.message', () => ({}))
  const filled: string[] = []
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }) as never)
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: 0 } as never
  })
  const spot = {
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  } as const
  let ui = await $.ui.mount(spot)
  await ui.pointer({ type: 'down', x: ROOM + 3, y: 0, button: 'left', in: 'strip' })
  await ui.pointer({ type: 'move', x: ROOM + 8, y: 0, button: 'left', in: 'strip' })
  await ui.pointer({ type: 'move', x: ROOM + 12, y: 0, button: 'left', in: 'strip' })
  // Partly over the other, held still.
  await ui.advance(600)
  await ui.pointer({ type: 'up', x: ROOM + 12, y: 0, button: 'left', in: 'strip' })
  await ui.advance(50)
  expect(kept.groups).toMatchObject([{ name: 'g1', isClosed: false, members: ['local_b2', 'local_a1'] }])
  await ui.unmount()

  ui = await $.ui.mount(spot)
  expect(await ui.find({ type: 'Text', text: /g1/, in: 'strip' })).toBeDefined()
  await ui.pointer({ type: 'down', x: ROOM + 3, y: 0, button: 'left', in: 'strip' })
  await ui.pointer({ type: 'up', x: ROOM + 3, y: 0, button: 'left', in: 'strip' })
  await ui.advance(400)
  expect(kept.groups).toMatchObject([{ isClosed: true }])

  for (let click = 0; click < 2; click += 1) {
    await ui.pointer({ type: 'down', x: ROOM + 3, y: 0, button: 'left', in: 'strip' })
    await ui.pointer({ type: 'up', x: ROOM + 3, y: 0, button: 'left', in: 'strip' })
    await ui.advance(50)
  }
  await ui.advance(300)
  expect(filled).toEqual(['/tab-group '])
  expect(kept.groups).toMatchObject([{ isClosed: true }])
  await ui.pointer({ type: 'down', x: ROOM + 1, y: 0, button: 'left', in: 'strip' })
  // The bar slides away first, timed by the real clock.
  const start = Date.now()
  while (Date.now() - start < 170);
  await ui.advance(50)
  expect(kept.isHidden).toBe(true)
  await ui.unmount()

  held.isHidden = { shape: 'hidden-1', value: true }
  ui = await $.ui.mount(spot)
  expect(await ui.find({ type: 'Text', text: /Homepage/, in: 'strip' })).toBeUndefined()
  await ui.pointer({ type: 'down', x: ROOM + 2, y: 0, button: 'left', in: 'strip' })
  await ui.advance(50)
  expect(kept.isHidden).toBe(false)
  await ui.unmount()
})

test('a tab can go between others, in and out of groups', () => {
  const tabs = ['a', 'b', 'c', 'd'].map(id => ({ id, title: id }))
  const start = (members: string[]): Group => ({ id: 'new', name: 'g', color: '', isClosed: false, members })
  const set: Group = { ...start(['c', 'd']), id: 'g1' }
  const ids = (list: { id: string }[]) => list.map(one => one.id).join('')

  const between = move(tabs, [], 'a', { to: 'after', onto: 'b' }, start)
  expect(ids(between.tabs)).toBe('bacd')
  expect(between.groups).toEqual([])

  const joined = move(tabs, [set], 'a', { to: 'before', onto: 'd' }, start)
  expect(joined.groups[0]?.members).toEqual(['c', 'a', 'd'])
  expect(ids(joined.tabs)).toBe('bcad')

  expect(ids(move(tabs, [set], 'a', { to: 'before', onto: 'g1' }, start).tabs)).toBe('bacd')
  const out = move(tabs, [set], 'c', { to: 'out' }, start)
  expect(ids(out.tabs)).toBe('abdc')
  expect(out.groups[0]?.members).toEqual(['d'])
  expect(ids(move(tabs, [], 'a', { to: 'end' }, start).tabs)).toBe('bcda')
})

test('a whole group can move past tabs and other groups', () => {
  const tabs = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, title: id }))
  const group = (id: string, members: string[]): Group => ({ id, name: id, color: '', isClosed: false, members })
  const groups = [group('g1', ['a', 'b']), group('g2', ['d', 'e'])]
  const start = (members: string[]) => group('new', members)
  const ids = (drop: Parameters<typeof move>[3], id = 'g1') => move(tabs, groups, id, drop, start).tabs.map(one => one.id).join('')
  expect(ids({ to: 'after', onto: 'c' })).toBe('cabde')
  expect(ids({ to: 'before', onto: 'g1' }, 'g2')).toBe('deabc')
  // Shown as c, g2 (d e), g1 (a b): a group's tabs stay together behind its name.
  expect(ids({ to: 'after', onto: 'g2' })).toBe('cdabe')
})

test('the search window gets its answers, and a pick opens the chat', async ($, on) => {
  mock.store(on)
  const clock = mock.clock(on)
  on('ui.message', () => ({}))
  const today = new Date()
  const id = 'local_11111111-2222-3333-4444-555555555555'
  const old = 'local_99999999-2222-3333-4444-555555555555'
  const ran: string[] = []
  on('process.run', (_, e) => {
    ran.push(e.argv.join(' '))
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  const asked: string[] = []
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  on('model.complete', (_, e) => {
    asked.push(String(e.prompt))
    const text = String(e.prompt).includes('"searches"') ? JSON.stringify({ asks: 'a project from today', searches: [], signs: ['git push'], from: day, to: day }) : '{"matches":[{"number":1,"fit":9,"why":"made a game"},{"number":2,"fit":9,"why":"made up"}]}'
    return { value: { isAnswered: true, text, usage: {} } } as never
  })
  const list = [
    { sessionId: old, title: 'Old work', lastActivityAt: '2020-01-01T10:00:00Z' },
    { sessionId: id, title: 'Fish game', lastActivityAt: today.toISOString() },
  ]
  on('mcp.call', (_, e) => {
    const text =
      e.tool === 'list_events' ? 'Session, 2 messages\n\n[assistant] the fish game works now'
      : e.tool === 'get_session' ? JSON.stringify({ createdAt: today.toISOString() })
      : JSON.stringify(list, null, 2)
    return { value: { isError: false, content: [{ type: 'text', text }] } } as never
  })
  const told: { number: number; step: string; hits: { id: string }[] }[] = []
  let isTold = () => {}
  const shown = new Promise<void>(resolve => (isTold = resolve))
  let isDone = () => {}
  const done = new Promise<void>(resolve => (isDone = resolve))
  on('fs.write', (_, e) => {
    const answer = JSON.parse(String((e as { content?: unknown; text?: unknown }).content ?? (e as { text?: unknown }).text))
    if ((answer as { act?: string }).act === 'show') {
      isTold()
      return { value: undefined } as never
    }
    told.push(answer)
    if (answer.step !== 'busy') isDone()
    return { value: undefined } as never
  })
  let isEnded = () => {}
  const ended = new Promise<void>(resolve => (isEnded = resolve))
  let whileOpen: unknown = 'not looked'
  let windows = 0
  on('process.spawn', async function* () {
    windows += 1
    yield { stream: 'stdout', text: '{"act":"warm","file":"C:/temp/x.json"}\n' } as never
    // The next one, started when the tabs are back, only waits.
    if (windows > 1) return { value: { code: 0, signal: null } } as never
    await shown
    yield { stream: 'stdout', text: '{"act":"ready","file":"C:/temp/x.json","hasKeyboard":true}\n{"act":"sea' } as never
    yield { stream: 'stdout', text: 'rch","number":1,"text":"projects i did today"}\n' } as never
    await done
    await clock.advance(200)
    whileOpen = await strip.find({ type: 'Text', text: /∨/, in: 'strip' }).catch(() => undefined)
    yield { stream: 'stdout', text: `{"act":"pick","id":"${id}","title":"Fish game"}\n` } as never
    isEnded()
    return { value: { code: 0, signal: null } } as never
  })
  const strip = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await strip.pointer({ type: 'move', x: ROOM + 96, y: 0, in: 'strip' })
  await strip.advance(50)
  await strip.pointer({ type: 'down', x: ROOM + 96, y: 0, button: 'left', in: 'strip' })
  await ended
  await strip.advance(50)
  expect(whileOpen).toBeUndefined()
  expect(await strip.find({ type: 'Text', text: /∨/, in: 'strip' })).toBeDefined()
  expect(told.at(-1)).toMatchObject({ number: 1, step: 'done', hits: [{ id }] })
  // Only today's chat was there to pick from.
  expect(asked[1]).toContain('Fish game')
  expect(asked[1]?.includes('Old work')).toBe(false)
  expect(asked[1]).toContain('the fish game works now')
  // A question shows no matches on words alone.
  expect(told.length).toBe(1)
  expect(ran).toEqual([`explorer.exe claude://claude.ai/epitaxy/${id}`])
  await strip.unmount()
})

test('many chats are read by helpers at the same time', async ($, on) => {
  mock.store(on)
  mock.clock(on)
  on('ui.message', () => ({}))
  const list = Array.from({ length: 100 }, (_, at) => ({ sessionId: `chat-${at}`, title: at === 1 ? 'Chat 0 (fork)' : `Chat ${at}`, nestedUnder: at === 1 ? 'chat-0' : undefined, lastActivityAt: '2026-12-20T10:00:00Z' }))
  let open = 0
  let most = 0
  let helpers = 0
  on('model.complete', async (_, e) => {
    const prompt = String(e.prompt)
    if (prompt.includes('"searches"')) return { value: { isAnswered: true, text: JSON.stringify({ asks: 'a website', searches: [], signs: [], from: '', to: '' }), usage: {} } } as never
    helpers += 1
    const mine = helpers
    open += 1
    most = Math.max(most, open)
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve()
    open -= 1
    if (mine === 3) return { value: { isAnswered: false, reason: 'busy' } } as never
    return { value: { isAnswered: true, text: '{"matches":[{"number":1,"fit":5,"why":"a site"},{"number":2,"fit":9,"why":"a site"}]}', usage: {} } } as never
  })
  on('mcp.call', (_, e) => {
    const text = e.tool === 'list_events' ? 'x\n\n[user] hi' : e.tool === 'list_sessions' ? JSON.stringify(list, null, 2) : '[]'
    return { value: { isError: false, content: [{ type: 'text', text }] } } as never
  })
  const told: { step: string; error: string; hits: { id: string }[] }[] = []
  let isTold = () => {}
  const shown = new Promise<void>(resolve => (isTold = resolve))
  let isDone = () => {}
  const done = new Promise<void>(resolve => (isDone = resolve))
  on('fs.write', (_, e) => {
    const answer = JSON.parse(String((e as { text?: unknown }).text))
    if (answer.act === 'show') {
      isTold()
      return { value: undefined } as never
    }
    told.push(answer)
    if (told.at(-1)?.step !== 'busy') isDone()
    return { value: undefined } as never
  })
  on('process.spawn', async function* () {
    yield { stream: 'stdout', text: '{"act":"warm","file":"C:/temp/x.json"}\n' } as never
    await shown
    yield { stream: 'stdout', text: '{"act":"ready","file":"C:/temp/x.json"}\n{"act":"search","number":1,"text":"projects i made"}\n' } as never
    await done
    return { value: { code: 0, signal: null } } as never
  })
  const strip = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await strip.pointer({ type: 'move', x: ROOM + 96, y: 0, in: 'strip' })
  await strip.advance(50)
  await strip.pointer({ type: 'down', x: ROOM + 96, y: 0, button: 'left', in: 'strip' })
  await done
  await strip.advance(100)
  expect(helpers).toBe(10)
  expect(most > 3).toBe(true)
  // Shown after each helper that answered, then once more at the end.
  expect(told.length).toBe(10)
  expect(told.at(-1)?.error).toBe('10 chats could not be read this time.')
  // Two from each of those, less the copy of a chat that is there too.
  expect(told.at(-1)?.hits.length).toBe(17)
  expect(told.at(-1)?.hits.some(one => one.id === 'chat-1')).toBe(false)
  await strip.unmount()
})

test('a search window that ended unused is replaced on the click', async ($, on) => {
  mock.store(on)
  const clock = mock.clock(on)
  on('ui.message', () => ({}))
  let shows = 0
  let isTold = () => {}
  const told = new Promise<void>(resolve => (isTold = resolve))
  on('fs.write', () => {
    shows += 1
    if (shows === 1) isTold()
    return { value: undefined } as never
  })
  let windows = 0
  let isOpen = () => {}
  const open = new Promise<void>(resolve => (isOpen = resolve))
  on('process.spawn', async function* () {
    windows += 1
    const mine = windows
    yield { stream: 'stdout', text: `{"act":"warm","file":"C:/temp/${mine}.json"}\n` } as never
    if (mine === 1) await told
    else {
      yield { stream: 'stdout', text: `{"act":"ready","file":"C:/temp/${mine}.json"}\n` } as never
      isOpen()
    }
    return { value: { code: 0, signal: null } } as never
  })
  const strip = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  // The pointer on the strip starts one, before any click.
  await strip.pointer({ type: 'move', x: ROOM + 96, y: 0, in: 'strip' })
  await strip.advance(50)
  expect(windows).toBe(1)
  expect(shows).toBe(0)
  await strip.pointer({ type: 'down', x: ROOM + 96, y: 0, button: 'left', in: 'strip' })
  await open
  await clock.advance(200)
  await strip.advance(50)
  expect(windows).toBe(2)
  expect(shows).toBe(2)
  // The tabs are back, and nothing went wrong on them.
  expect(await strip.find({ type: 'Text', text: /Could not/, in: 'strip' })).toBeUndefined()
  await strip.unmount()
})

for (const isOpened of [true, false]) test(`a picture of the tabs stands in while the chat changes, ${isOpened ? 'opened by the window' : 'opened the slower way'}`, async ($, on) => {
  const id = 'local_11111111-2222-3333-4444-555555555555'
  mock.store(on, { tabs: [{ id, title: 'Fish game' }] })
  mock.clock(on)
  on('ui.message', () => ({}))
  on('session.id', () => ({ value: 'one' }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', () => ({ cwd: 'C:/temp' }) as never)
  on('mcp.call', () => ({ value: { isError: false, content: [{ type: 'text', text: '{"sessionId":"local_99999999-2222-3333-4444-555555555555","title":"This one"}' }] } }) as never)
  const steps: string[] = []
  let isAsked = () => {}
  const asked = new Promise<void>(resolve => (isAsked = resolve))
  let isGone = () => {}
  const gone = new Promise<void>(resolve => (isGone = resolve))
  on('fs.write', (_, e) => {
    const { act, link } = JSON.parse(String((e as { text?: unknown }).text))
    steps.push(act)
    if (act === 'cover') expect(link).toBe(`claude://claude.ai/epitaxy/${id}`)
    if (act === 'cover') isAsked()
    if (act === 'uncover') isGone()
    return { value: undefined } as never
  })
  on('process.run', () => {
    steps.push('open')
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  on('process.spawn', async function* () {
    yield { stream: 'stdout', text: '{"act":"warm","file":"C:/temp/x.json"}\n' } as never
    await asked
    yield { stream: 'stdout', text: `{"act":"opened","isOpened":${isOpened}}\n` } as never
    await gone
    return { value: { code: 0, signal: null } } as never
  })
  const mount = () => $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await $.session.start({ cwd: 'C:/temp' } as never)
  const strip = await mount()
  await strip.advance(100)
  await strip.pointer({ type: 'down', x: ROOM + 6, y: 0, button: 'left', in: 'strip' })
  await strip.pointer({ type: 'up', x: ROOM + 6, y: 0, button: 'left', in: 'strip' })
  await strip.advance(100)
  // The clicked tab is the active one before anything opens: it has its × in ink.
  expect(JSON.stringify(await strip.find({ type: 'Text', text: /Fish game/, in: 'strip' }))).toContain('#09090b')
  const opening = isOpened ? ['cover'] : ['cover', 'open']
  expect(steps).toEqual(opening)
  await strip.unmount()
  const next = await mount()
  await next.advance(100)
  expect(steps).toEqual([...opening, 'uncover'])
  await next.unmount()
})

test('typed text follows to the chat that is opened', async ($, on) => {
  const one = 'local_99999999-2222-3333-4444-555555555555'
  const two = 'local_11111111-2222-3333-4444-555555555555'
  mock.store(on, { tabs: [{ id: one, title: 'This one' }, { id: two, title: 'Fish game' }], known: { first: one, second: two } })
  const clock = mock.clock(on)
  on('ui.message', () => ({}))
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', () => ({ cwd: 'C:/temp' }) as never)
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  // Two chats, each with a message box of its own.
  let session = 'first'
  const boxes: Record<string, string> = { first: 'hello', second: '' }
  on('session.id', () => ({ value: session }) as never)
  on('mcp.call', () => ({ value: { isError: true, content: [{ type: 'text', text: 'not yet' }] } }) as never)
  on('prompt.read', () => ({ value: { text: boxes[session], cursor: 0 } }) as never)
  on('prompt.fill', (_, e) => {
    boxes[session] = e.text
    return { isFilled: true, text: e.text, cursor: 0 } as never
  })
  await $.session.start({ cwd: 'C:/temp' } as never)
  const go = async (x: number, to: string) => {
    const strip = await $.ui.mount({
      plugin: 'chat-tabs',
      component: 'BesidePrompt',
      requestId: 'beside',
      surface: 'desktop',
      props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
    })
    await strip.advance(100)
    await strip.pointer({ type: 'down', x: ROOM + x, y: 0, button: 'left', in: 'strip' })
    await strip.pointer({ type: 'up', x: ROOM + x, y: 0, button: 'left', in: 'strip' })
    await strip.advance(100)
    await strip.unmount()
    session = to
    // Each chat runs its own copy of the mod: here one stands for both.
    await $.session.start({ cwd: 'C:/temp' } as never)
    const next = await $.ui.mount({
      plugin: 'chat-tabs',
      component: 'BesidePrompt',
      requestId: 'beside',
      surface: 'desktop',
      props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
    })
    await next.advance(100)
    await next.unmount()
  }
  await go(34, 'second')
  expect(boxes).toEqual({ first: 'hello', second: 'hello' })
  // Changed there, then back: the copy left behind is replaced.
  boxes.second = 'hello there'
  await go(6, 'first')
  expect(boxes.first).toBe('hello there')
  // Sent or cleared: no old copy waits in the other chat.
  boxes.first = ''
  await go(34, 'second')
  expect(boxes.second).toBe('')
  // Another text of that chat's own is not written over.
  boxes.second = 'new idea'
  boxes.first = 'mine'
  session = 'second'
  await go(6, 'first')
  expect(boxes).toEqual({ first: 'mine', second: 'new idea' })
  await clock.advance(1)
})

test('a shortcut finds the chat about it first', async ($, on) => {
  mock.store(on)
  mock.clock(on)
  on('ui.message', () => ({}))
  // What the app really answered for "alt s".
  const chat = (at: number, title: string, snippet: string) => ({ sessionId: `local_${at}`, title, lastActivityAt: `2026-12-2${9 - at}T10:00:00Z`, snippet })
  const loose = [
    chat(1, 'Fish Map', '<img src={urlOf(p)} alt="" loading="lazy">'),
    chat(2, 'Recipe Box', 'Zum Inhalt springen'),
    chat(3, 'Homepage', 's steps(6) infinite alternate; }'),
    chat(4, 'Keyboard copy tool', 'whats alt s'),
  ]
  const exact = [chat(4, 'Keyboard copy tool', '`Alt+S` is close and mostly free'), chat(3, 'Homepage', 'Alt+S highlights a word')]
  on('mcp.call', (_, e) => {
    const query = String((e.args as { query?: unknown } | undefined)?.query ?? '')
    const text = e.tool === 'list_events' ? 'x\n\n[user] hi' : JSON.stringify(query === 'alt+s' ? exact : loose, null, 2)
    return { value: { isError: false, content: [{ type: 'text', text }] } } as never
  })
  // A helper that takes all of them, the wrong one highest.
  on('model.complete', (_, e) => {
    const prompt = String(e.prompt)
    if (prompt.includes('"searches"')) return { value: { isAnswered: true, text: JSON.stringify({ asks: 'about alt s', searches: ['alt+s'], signs: [], from: '', to: '' }), usage: {} } } as never
    const matches = prompt.split('\n').filter(line => line.startsWith('{"number"')).map(line => {
      const { number, title } = JSON.parse(line)
      return { number, fit: title === 'Fish Map' ? 10 : title === 'Homepage' ? 3 : title === 'Recipe Box' ? 3 : 9, why: 'x' }
    })
    return { value: { isAnswered: true, text: JSON.stringify({ matches }), usage: {} } } as never
  })
  const told: { step: string; hits: { title: string }[] }[] = []
  let isTold = () => {}
  const shown = new Promise<void>(resolve => (isTold = resolve))
  let isDone = () => {}
  const done = new Promise<void>(resolve => (isDone = resolve))
  on('fs.write', (_, e) => {
    const answer = JSON.parse(String((e as { text?: unknown }).text))
    if (answer.act === 'show') isTold()
    else told.push(answer)
    if (answer.step === 'done' || answer.step === 'failed') isDone()
    return { value: undefined } as never
  })
  on('process.spawn', async function* () {
    yield { stream: 'stdout', text: '{"act":"warm","file":"C:/temp/x.json"}\n' } as never
    await shown
    yield { stream: 'stdout', text: '{"act":"ready","file":"C:/temp/x.json"}\n{"act":"search","number":1,"text":"alt s"}\n' } as never
    await done
    return { value: { code: 0, signal: null } } as never
  })
  const strip = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await strip.pointer({ type: 'move', x: ROOM + 96, y: 0, in: 'strip' })
  await strip.advance(50)
  await strip.pointer({ type: 'down', x: ROOM + 96, y: 0, button: 'left', in: 'strip' })
  await done
  const titles = (at: number) => told.at(at)?.hits.map(one => one.title)
  // At once, from the words alone, and with the helpers' answer.
  expect(titles(0)?.[0]).toBe('Keyboard copy tool')
  expect(titles(0)?.includes('Fish Map')).toBe(false)
  expect(told.at(-1)?.step).toBe('done')
  expect(titles(-1)).toEqual(['Keyboard copy tool', 'Homepage', 'Fish Map'])
  await strip.unmount()
})

test('tabs change places, in a group and out of one', async ($, on) => {
  const list = ['a', 'b', 'c'].map(one => ({ id: `local_${one}1`, title: `Chat ${one}` }))
  const whole = { id: 'group-1', name: 'g1', color: '#2563eb', isClosed: false, members: list.map(one => one.id) }
  const spot = {
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  } as const
  const kept: Record<string, unknown> = {}
  const held: Record<string, unknown> = {}
  on('store.get', (_, e) => ({ value: kept[e.key] }) as never)
  on('store.set', (_, e) => {
    kept[e.key] = e.value
    return { value: undefined } as never
  })
  on('state.get', (_, e) => ({ value: { value: held[e.key], version: 1 } }) as never)
  on('state.set', (_, e) => {
    held[e.key] = e.value
    return { value: { isSet: true, version: 2 } } as never
  })
  on('ui.message', () => ({}))
  let order = ''
  // The name takes columns 3 to 8, then each tab has 27: a from 9, b from 36, c from 63.
  const drag = async (from: number, to: number, group: typeof whole | undefined = whole, y = 0) => {
    kept.tabs = list
    kept.groups = group ? [group] : []
    held.tabs = { shape: 'tabs-1', value: list }
    held.groups = { shape: 'groups-1', value: group ? [group] : [] }
    const ui = await $.ui.mount(spot)
    await ui.pointer({ type: 'down', x: ROOM + from, y: 0, button: 'left', in: 'strip' })
    await ui.pointer({ type: 'move', x: ROOM + Math.round((from + to) / 2), y: 0, button: 'left', in: 'strip' })
    await ui.pointer({ type: 'move', x: ROOM + to, y, button: 'left', in: 'strip' })
    await ui.pointer({ type: 'up', x: ROOM + to, y, button: 'left', in: 'strip' })
    await ui.advance(50)
    await ui.unmount()
    order = (kept.tabs as { id: string }[]).map(one => one.id[6]).join('')
    return (kept.groups as { members: string[] }[]).map(one => one.members.map(id => id[6]).join('')).join()
  }
  // Picked up at its left end: the pointer never gets past b's middle, the tab does.
  expect(await drag(11, 27)).toBe('bac')
  // Picked up near its right end, to the left.
  expect(await drag(58, 42)).toBe('bac')
  expect(await drag(65, 12)).toBe('cab')
  // Over the group's name: first in the group, not last.
  expect(await drag(65, 7)).toBe('cab')
  // To the very end, and too short a way to pass another.
  expect(await drag(11, 66)).toBe('bca')
  expect(await drag(11, 18)).toBe('abc')

  // With no group, a from 3, b from 30, c from 57: no drop makes one.
  const free = async (from: number, to: number, y = 0) => {
    expect(await drag(from, to, null as never, y)).toBe('')
    return order
  }
  expect(await free(5, 21)).toBe('bac')
  // Right on b's old place, picked up in the middle.
  expect(await free(16, 43)).toBe('bac')
  expect(await free(16, 70)).toBe('bca')
  expect(await free(80, 60)).toBe('acb')
  expect(await free(70, 16)).toBe('cab')
  expect(await free(16, 20)).toBe('abc')
  // The pointer slipped off the bar on the way.
  expect(await free(16, 43, -1)).toBe('bac')

  // a alone, then the group with b and c: name 30 to 35, b from 36, c from 63.
  const pair = { ...whole, members: ['local_b1', 'local_c1'] }
  expect(await drag(16, 25, pair)).toBe('abc')
  expect(await drag(16, 40, pair)).toBe('bac')
  // Past all of it: behind the group, not in it.
  expect(await drag(16, 90, pair)).toBe('bc')
  expect(order).toBe('bca')
  // Hidden, it is passed as a whole.
  expect(await drag(16, 30, { ...pair, isClosed: true })).toBe('bc')
  expect(order).toBe('bca')
  // Out of the group to the left, and off the bar.
  expect(await drag(50, 6, pair)).toBe('c')
  expect(order).toBe('bac')
  expect(await drag(50, 52, pair, -1)).toBe('c')
})

test('the strip follows the message box, not the place worked out for it', async ($, on) => {
  const kept: Record<string, unknown> = { tabs: [{ id: 'local_a1', title: 'Chat a' }] }
  on('store.get', (_, e) => ({ value: kept[e.key] }) as never)
  on('store.set', (_, e) => {
    kept[e.key] = e.value
    return { value: undefined } as never
  })
  const held: Record<string, unknown> = { tabs: { shape: 'tabs-1', value: kept.tabs } }
  on('state.get', (_, e) => ({ value: { value: held[e.key], version: 1 } }) as never)
  on('state.set', (_, e) => {
    held[e.key] = e.value
    return { value: { isSet: true, version: 2 } } as never
  })
  on('ui.message', () => ({}))
  on('ui.toast', () => ({ value: undefined }) as never)
  const ran: string[] = []
  on('mcp.call', (_, e) => {
    ran.push(e.tool)
    return { value: { isError: false, content: [{ type: 'text', text: 'Started local_11111111-2222-3333-4444-555555555555' }] } } as never
  })
  const ui = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 48, floatRows: 14, floatColumns: 207, isWorking: false, view: {} },
  })
  // Worked out: 104.9 wide. The message box: 1.25 columns to the right, 106 wide.
  await ui.resize({ columns: 113, rows: 3, in: 'strip' })
  await ui.setBeneath([
    { x: 0, y: 0, columns: 60, rows: 1, kind: 'conversation' },
    { x: 5.25, y: 2, columns: 106, rows: 1, kind: 'interface' },
  ], { in: 'strip' })
  await ui.advance(40)
  await new Promise<void>(resolve => setTimeout(resolve, 60))
  await ui.advance(100)
  expect(JSON.stringify(kept.fit)).toContain('"left":2.25,"width":104')
  // Right of the strip is nothing to click; its last columns are the +.
  await ui.pointer({ type: 'down', x: 111, y: 0, button: 'left', in: 'strip' })
  await ui.advance(50)
  expect(ran.length).toBe(0)
  await ui.pointer({ type: 'down', x: 108, y: 0, button: 'left', in: 'strip' })
  await ui.advance(50)
  expect(ran.length > 0).toBe(true)
})

test('a search does not wait for the app\'s text search, nor for one slow helper', async ($, on) => {
  mock.store(on)
  const clock = mock.clock(on)
  on('ui.message', () => ({}))
  const list = [{ sessionId: 'chat-1', title: 'Skills setup', lastActivityAt: '2026-12-24T10:00:00Z' }]
  const searched: string[] = []
  on('mcp.call', (_, e) => {
    // Still starting: it never answers.
    if (e.tool === 'search_session_transcripts') {
      searched.push(String((e.args as { query?: unknown }).query))
      return new Promise(() => {}) as never
    }
    const text = e.tool === 'list_events' ? 'x\n\n[user] shorter replies pls' : JSON.stringify(list, null, 2)
    return { value: { isError: false, content: [{ type: 'text', text }] } } as never
  })
  let judged = 0
  on('model.complete', (_, e) => {
    const isPlan = String(e.prompt).includes('"searches"')
    if (!isPlan) judged += 1
    if (!isPlan && judged === 1) return new Promise(() => {}) as never
    const text = isPlan ? { asks: 'about tone', searches: ['tone'], signs: [], from: '', to: '' } : { matches: [{ number: 1, fit: 9, why: 'set how replies sound' }] }
    return { value: { isAnswered: true, text: JSON.stringify(text), usage: {} } } as never
  })
  let answer: { step: string; hits: { id: string }[] } | undefined
  let isTold = () => {}
  const shown = new Promise<void>(resolve => (isTold = resolve))
  let isDone = () => {}
  const done = new Promise<void>(resolve => (isDone = resolve))
  on('fs.write', (_, e) => {
    const told = JSON.parse(String((e as { text?: unknown }).text))
    if (told.act === 'show') isTold()
    else if (told.step !== 'busy') {
      answer = told
      isDone()
    }
    return { value: undefined } as never
  })
  let wokenBy = 0
  on('process.spawn', async function* () {
    yield { stream: 'stdout', text: '{"act":"warm","file":"C:/temp/x.json"}\n' } as never
    await shown
    wokenBy = searched.length
    yield { stream: 'stdout', text: '{"act":"ready","file":"C:/temp/x.json"}\n{"act":"search","number":1,"text":"tone of the replies"}\n' } as never
    await done
    return { value: { code: 0, signal: null } } as never
  })
  const strip = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await strip.pointer({ type: 'move', x: ROOM + 96, y: 0, in: 'strip' })
  await strip.advance(50)
  await strip.pointer({ type: 'down', x: ROOM + 96, y: 0, button: 'left', in: 'strip' })
  await strip.advance(50)
  // Woken by the click, before anything was typed.
  expect(wokenBy).toBe(1)
  for (let at = 0; at < 20 && !answer; at += 1) {
    await clock.advance(500)
    await strip.advance(1)
  }
  await done
  expect(judged).toBe(2)
  expect(answer?.step).toBe('done')
  expect(answer?.hits.map(one => one.id)).toEqual(['chat-1'])
  await strip.unmount()
})

test('the app\'s dark mode turns the tabs dark', async ($, on) => {
  const kept: Record<string, unknown> = { tabs: [{ id: 'local_a1', title: 'Fish Map' }], groups: [] }
  on('store.get', (_, e) => ({ value: kept[e.key] }) as never)
  on('store.set', (_, e) => {
    kept[e.key] = e.value
    return { value: undefined } as never
  })
  const held: Record<string, unknown> = {}
  on('state.get', (_, e) => ({ value: { value: held[e.key], version: 1 } }) as never)
  on('state.set', (_, e) => {
    held[e.key] = e.value
    return { value: { isSet: true, version: 2 } } as never
  })
  on('ui.message', () => ({}))
  on('session.start', () => ({ cwd: 'C:/temp' }) as never)
  mock.clock(on)
  on('session.id', () => ({ value: 'one' }) as never)
  on('mcp.call', () => ({ value: { isError: false, content: [{ type: 'text', text: '{"id":"local_a1","title":"Fish Map"}' }] } }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('env.get', (_, e) => ({ value: e.name === 'APPDATA' ? 'C:\\Roaming' : undefined }) as never)
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 5, isLink: false } }) as never)
  const ran: string[] = []
  on('process.run', (_, e) => {
    ran.push(e.argv.join(' '))
    return { value: { exitCode: 0, stdout: '\t"userThemeMode": "dark",\r\n', stderr: '' } } as never
  })
  await $.session.start({ cwd: 'C:/temp' } as never)
  await new Promise<void>(resolve => setTimeout(resolve, 50))
  expect(kept.isDark).toBe(true)
  expect(ran.length).toBe(1)
  const ui = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await ui.advance(50)
  expect(JSON.stringify(await ui.find({ type: 'Text', text: /Fish Map/, in: 'strip' }))).toContain(colorsOf(true).ink)
  await ui.unmount()
})

test('with more tabs than fit, the one being read is always there', () => {
  const list = Array.from({ length: 40 }, (_, i) => ({ id: `local_${i}`, title: `Chat ${i}` }))
  const group = { id: 'group-1', name: 'g1', color: '#2563eb', isClosed: false, members: ['local_20', 'local_21', 'local_22'] }
  for (const sets of [[], [group]]) {
    for (const one of list) {
      const shown = layOut(list, sets, one.id, 74.9, skipOf(list, sets, one.id, 74.9)).map(item => item.id)
      expect(shown).toContain(one.id)
      // A click on the last one brings the next into view.
      const after = list[list.indexOf(one) + 1]
      if (after) expect(shown.includes(after.id) || shown.includes('group-1')).toBe(true)
    }
  }
  expect(skipOf(list.slice(0, 4), [], 'local_3', 74.9)).toBe(0)
})

test('a working chat and a done one have a dot, a quiet one has none', async ($, on) => {
  const kept: Record<string, unknown> = { tabs: ['a1', 'b2', 'c3', 'd4'].map(id => ({ id: `local_${id}`, title: `Chat ${id}` })), groups: [] }
  on('store.get', (_, e) => ({ value: kept[e.key] }) as never)
  on('store.set', (_, e) => {
    kept[e.key] = e.value
    return { value: undefined } as never
  })
  const held: Record<string, unknown> = {}
  on('state.get', (_, e) => ({ value: { value: held[e.key], version: 1 } }) as never)
  on('state.set', (_, e) => {
    held[e.key] = e.value
    return { value: { isSet: true, version: 2 } } as never
  })
  on('ui.message', () => ({}))
  on('session.start', () => ({ cwd: 'C:/temp' }) as never)
  on('session.id', () => ({ value: 'one' }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  const clock = mock.clock(on)
  let asked = 0
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_sessions') asked += 1
    const own = { sessionId: 'local_a1', title: 'Chat a1', state: 'working' }
    const others = [{ sessionId: 'local_b2', state: 'unread' }, { sessionId: 'local_c3', state: 'idle' }, { sessionId: 'local_d4', state: 'working' }]
    return { value: { isError: false, content: [{ type: 'text', text: JSON.stringify(e.tool === 'list_sessions' ? others : own) }] } } as never
  })
  await $.session.start({ cwd: 'C:/temp' } as never)
  await clock.advance(1600)
  await new Promise<void>(resolve => setTimeout(resolve, 30))
  expect(JSON.stringify(held.marks)).toContain('{"local_a1":"working","local_b2":"done","local_d4":"working"}')
  expect(asked).toBe(1)
  const ui = await $.ui.mount({
    plugin: 'chat-tabs',
    component: 'BesidePrompt',
    requestId: 'beside',
    surface: 'desktop',
    props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} },
  })
  await ui.advance(200)
  const dots = await ui.findAll({ type: 'Text', text: /●/, in: 'strip' })
  expect(dots.length).toBe(3)
  expect(JSON.stringify(dots[1])).toContain(colorsOf(false).done)
  await ui.unmount()
})

for (const isClosed of [false, true]) test(`a tab in ${isClosed ? "a closed" : "an open"} group shows its dot`, async ($, on) => {
  mock.store(on)
  const tabs = ['a1', 'b2', 'c3'].map(id => ({ id: `local_${id}`, title: `Chat ${id}` }))
  const held: Record<string, unknown> = {
    tabs: { shape: 'tabs-1', value: tabs }, current: { shape: 'current-1', value: 'local_c3' },
    groups: { shape: 'groups-1', value: [{ id: 'g', name: 'g1', color: '#2563eb', isClosed, members: ['local_a1'] }] },
    marks: { shape: 'marks-1', value: { local_a1: 'working', local_b2: 'done' } },
  }
  on('state.get', (_, e) => ({ value: { value: held[e.key], version: 1 } }) as never)
  on('ui.message', () => ({}))
  const ui = await $.ui.mount({ plugin: 'chat-tabs', component: 'BesidePrompt', requestId: 'beside', surface: 'desktop', props: { maxColumns: 31, floatRows: 14, floatColumns: 171, isWorking: false, view: {} } })
  await ui.advance(200)
  expect((await ui.findAll({ type: 'Text', text: /●/, in: 'strip' })).length).toBe(2)
  await ui.unmount()
})
