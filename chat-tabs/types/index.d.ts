export type Chat = { id: string; title: string }

/** A named set of tabs. `members` are chat ids, in the order they show. */
export type Group = { id: string; name: string; color: string; isClosed: boolean; members: string[] }

/** Where a dragged tab was let go: into a group, next to `onto`, at the end, or off the bar. */
export type Drop = { to: 'join' | 'before' | 'after'; onto: string } | { to: 'end' | 'out' }

/** The hovered tab's full name, and where its tab starts on the strip. */
export type Hint = { title: string; x: number }

/** A past chat the search found, and why it fits. */
export type Hit = { id: string; title: string; when: string; why: string }

/** What the search window is told about its search `number`. */
export type Answer = { number: number; step: 'busy' | 'done' | 'failed'; hits: Hit[]; error: string }

/** Where the strip really fits on the message box, from the place worked out for it, in columns. */
export type Fit = { left: number; width: number }

/** What a chat is at: `done` has something new to look at. A quiet chat has none. */
export type Mark = 'working' | 'done'

export type StripProps = {
  tabs: Chat[]
  groups: Group[]
  current: string
  problem: string
  isHidden: boolean
  isDark: boolean
  marks: Record<string, Mark>
  width: number
}

declare module 'claude-code' {
  interface PluginState {
    'chat-tabs': {
      tabs: Shaped<Chat[]>
      groups: Shaped<Group[]>
      current: Shaped<string>
      isHidden: Shaped<boolean>
      isDark: Shaped<boolean>
      marks: Shaped<Record<string, Mark>>
      isSearching: Shaped<boolean>
      hint: Shaped<Hint>
      fit: Shaped<Fit>
      problem: Shaped<string>
    }
  }
}
