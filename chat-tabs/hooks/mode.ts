import type { EngineInterface } from 'claude-code'

// The app does not tell an add-on if it is light or dark, and a color name of the app's can't
// fade into another. So its own setting is read: one line of its file, found by findstr, as
// the rest of that file is nobody's business.
const SYSTEM_MS = 15_000
let settings: string | undefined
let readAt = 0
let mode = ''
let isSystemDark = false
let systemAt = 0

async function run($: EngineInterface, argv: string[]) {
  try {
    return (await $.process.run(argv)).stdout
  } catch {
    return ''
  }
}

// The app keeps its settings in one of these, by how it was installed. The one in use is the newest.
async function findSettings($: EngineInterface) {
  const [local, roaming] = await Promise.all([$.env.get('LOCALAPPDATA'), $.env.get('APPDATA')])
  const own = local ? await $.fs.list(`${local}\\Claude-Data`).catch(() => []) : []
  const folders = own.filter(one => one.kind === 'dir').map(one => `${local}\\Claude-Data\\${one.name}`)
  if (roaming) folders.push(`${roaming}\\Claude`)
  const found: { place: string; at: number }[] = []
  for (const folder of folders) {
    const place = `${folder}\\config.json`
    const stat = await $.fs.stat(place).catch(() => undefined)
    if (stat?.kind === 'file') found.push({ place, at: stat.mtimeMs })
  }
  return found.sort((a, b) => b.at - a.at)[0]?.place ?? ''
}

/** If the app is in dark mode now, or undefined when that can't be told. */
export async function readMode($: EngineInterface): Promise<boolean | undefined> {
  settings ??= await findSettings($)
  if (!settings) return undefined
  const { mtimeMs } = await $.fs.stat(settings)
  if (mtimeMs !== readAt) {
    const line = await run($, ['findstr.exe', '/C:userThemeMode', settings])
    readAt = mtimeMs
    // With no such line the app follows Windows.
    mode = line.match(/"userThemeMode"\s*:\s*"(\w+)"/)?.[1] ?? 'system'
  }
  if (mode === 'dark' || mode === 'light') return mode === 'dark'
  if (Date.now() - systemAt > SYSTEM_MS) {
    systemAt = Date.now()
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'
    isSystemDark = /AppsUseLightTheme\s+REG_DWORD\s+0x0\b/.test(await run($, ['reg.exe', 'query', key, '/v', 'AppsUseLightTheme']))
  }
  return isSystemDark
}
