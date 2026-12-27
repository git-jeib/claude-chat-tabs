# Chat tabs for Claude

Chrome-style tabs for your chats in the Claude desktop app. The tabs sit on the top edge of the message box, so you can switch chats without the sidebar.

It is a mod (a plugin that changes the app itself) for Claude Code.

## What it does

- **Tabs.** Every chat you open gets a tab, and it stays there until you close it.
- **Tab groups.** Put tabs in a named, coloured group, and hide or show the group.
- **Search by idea.** Describe a chat in your own words, like "projects i did yesterday" or "alt s", and get the chats that fit.
- **Your text follows you.** Text you typed but did not send moves with you when you switch with a tab.
- **Same tabs everywhere.** Tabs and groups are saved, so they are the same in every chat and after a restart.

## What you need

- Windows. The search window and the smooth chat switching use Windows PowerShell.
- The Claude desktop app, in the **Code** tab. The tabs do not show in normal chats or in the terminal.
- A Claude Code version with support for mods. It was made and tested on 2.1.358.

## Install

In a terminal session of Claude Code, type:

```text
/plugin install chat-tabs --marketplace git-jeib/claude-chat-tabs
```

Answer `y` to add the marketplace, then choose the user scope to have the tabs in all your chats.

Chats that are already open need this once each:

```text
/reload-plugins
```

## How to use it

| To do this | Do this |
| --- | --- |
| Open a chat | Click its tab |
| Close a tab | Click its **×**, or middle-click it. The chat itself is kept |
| Start a new chat | Click **+** at the right end |
| Find a chat | Click the search icon, describe the chat, press Enter |
| See a long name | Point at the tab |
| Move a tab | Drag it |
| Group two tabs | Drag one partly over the other and hold still for half a second |
| Take a tab out of its group | Drag it past the group's end, or up off the bar |
| Move a whole group | Drag its name |
| Hide or show a group | Click its name |
| Rename a group | Double-click its name, or type `/tab-group New name` |
| Hide or show all tabs | Click the arrow at the left end |

`/tab-group New name` also starts a group for the chat you are in, if it has none.

## Privacy

- Tabs, groups and settings are saved on your computer, in Claude Code's own plugin storage.
- **Search uses Claude.** What you type in it, and short parts of your past chats (names, matching lines and how each chat ended), are sent to Claude Haiku to be judged. This counts toward your Claude usage.
- **+** starts a real chat with a short hello, which also uses a little.
- When you switch chats, a small window takes a picture of the tab bar to cover the moment the app draws nothing. The picture stays in memory and is never saved or sent.
- The mod sends nothing to any other service.

## Known limits

- **After opening Claude, the tabs can take 10 seconds or more.** The app starts a chat's program late, and the mod can only run after that. Closing the window with the X instead of quitting keeps Claude running and avoids most of it.
- Clicking a tab within about a second of a chat opening, or opening a chat from search or **+**, can show a short blink.
- Only text follows you to another chat, not images or files, and not when you switch with the sidebar.
- A search right after opening Claude can miss something said early in a chat, because the app's own text search is still starting.
- The search window can be a few pixels off with a side panel open or a message of several lines.

## How it works

| File | What it does |
| --- | --- |
| `chat-tabs/hooks/register.tsx` | The main part: saves tabs and groups, opens chats, talks to the search window |
| `chat-tabs/hooks/strip.tsx` | The live tab bar: pointer, dragging, fading and sliding |
| `chat-tabs/hooks/bar.tsx` | How the bar looks: sizes, colours and layout |
| `chat-tabs/hooks/find.ts` | The search |
| `chat-tabs/hooks/window.ps1` | The search window, and the picture shown while chats change |
| `chat-tabs/hooks/move.ts` | Where tabs and groups land when they are dropped |
| `chat-tabs/hooks/tip.tsx`, `mix.ts` | The full-name label, and colour fading |

**Search, step by step:**

1. Clicking the icon wakes the app's text search while you type.
2. One request to Claude works out what you mean: topic, time and conditions such as "not".
3. The app's text search looks for likely words, and the last messages of the chats are read.
4. Small groups of chats are judged at the same time, and results show as each group is done.

## Work on it

```text
claude plugin validate chat-tabs
claude plugin test chat-tabs
```

To run it from a copy of this repository, start Claude Code with `claude --plugin-dir <path>/chat-tabs`.

## Remove it

```text
claude plugin uninstall chat-tabs@my-chat-tabs
```
