// What changed for the people who use Bot Trace: an entry for each version, the newest first, in plain
// text. It is written only here. The tab What's new shows it (news-view.ts), and tools/changelog.ts makes CHANGELOG.md
// and the text of a release from it. Pure.
export type Entry = {
  version: string
  /** The day of its tag. Null until it has one. */
  date: string | null
  lines: readonly string[]
}

export const NEWS: readonly Entry[] = [
  {
    version: '0.25.1',
    date: '2026-12-31',
    lines: [
      'In the tab Timeline, the numbers on top now count only what your device recorded: from its first look at each server on, and without the times when it did not look. Before, a worker that already stood still at the start counted for all of its rest, so in the first hours far too much stood still. The bars still say how long it was.',
      'The tab says since when your device records. Each of your devices keeps its own record, so two that began at different times can say different numbers.',
      'A device now has the same colour on each of your devices, in all tabs, once each has this version. In the Timeline its name stands beside the dot. Devices that know different servers can still differ in a colour.',
      'Under the numbers stands how many workers stand still now. A bot that is paused in Orca is called so. If you told a bot to stop in a message, Orca keeps no sign of that, so only the plain number is there.',
      'The title of an item has two lines and more room, so it is no longer cut after a few words.'
    ]
  },
  {
    version: '0.25.0',
    date: '2026-12-30',
    lines: [
      'New tab "Timeline", the second one: what each of your workers did, on lines from left to right, by bot and by item, over the last 3, 8 or 24 hours or 3 days. A bar has three shades: at work, a command runs, and stands still. The layout of that name in the Graph tab is now called "Over time".',
      'On top it says how long the workers stood still and whom they waited for: you, their bot, a limit, or perhaps nobody. That is who has the next move, not why it takes long. Click a line for its reasons, a reason for its workers, and a bar for its waits.',
      'Orca keeps none of this, so Bot Trace writes it down once a minute from now on, for 3 days, on your computer. Of what ran before, it shows only the start and the end. It keeps titles, times and reasons, and never a message or a command.',
      'The text for your bots has a short new part: the five workers that stand still the longest, and whom each waits for.',
      'A permission prompt is shown with its tool, no longer with the command.'
    ]
  },
  {
    version: '0.24.1',
    date: '2026-12-30',
    lines: [
      'Bot Trace now works on Windows. Before, the panel stayed empty there and said that it cannot find the orca CLI, wherever Orca was installed. Open item, Open chat and Count them work there too, and the Devices tab shows the free space of your disk.',
      'In the Devices tab, a PC with Windows that is 85% busy or more is now "Full", with a number of "over 100%", and comes after the others. Before, it was "not known" just when it was very busy. To see how busy your PC is from another device, update Bot Trace on the PC.',
      'On Windows, Copy for a bot gives a command that works in PowerShell, the Command Prompt and Git Bash.'
    ]
  },
  {
    version: '0.24.0',
    date: '2026-12-30',
    lines: [
      'In the Devices tab, a device now has the same number on all your devices, and the list has the same order. Before, each one knew the real use of its processors only for itself and went by the load of the others, which can be several times higher: so each took itself for free and the others for full.',
      'For that, every device needs this version, so update Bot Trace on each. It writes a line of numbers about its device into its own log every 2 minutes, with no name and no text in it, and those on your other devices read it. This needs no new permission.',
      'A device without this version still goes by its load alone. Its number then says "at most", as it can only be less busy, "full" becomes "maybe full", and a line under the list says why. The text for your bots has the same words.',
      'New tab "What\'s new", the last one: every version with its date and what changed in it, the newest first. The line after an update leads there, and what came since the version you knew is marked as new, once. The small line at the bottom of each tab is gone, as the new tab says which version you have.',
      'The tab with the list of all pieces of work is gone, and with it the count of mail by kind. What is stuck and what waits for you is under the Graph, and a click on a bot or a line there shows its work.'
    ]
  },
  {
    version: '0.23.0',
    date: '2026-12-30',
    lines: [
      'In the Devices tab, one number now says how busy each device would be with one more worker, in percent, and the least busy device comes first. Before, the one with room for the most workers was first, so a large one that was nearly busy came before a small one with little to do.',
      'The number is the larger of two: the processors, and the memory that may be used. The card says which one it is. Up to 100% one more worker fits at full speed. How many more fit is still there, as a sentence beside the name.',
      'The text for your bots has the same number, in the same order. To keep it short, it no longer says what ends the room, and it names workers that started in the last 15 minutes only if there are some.',
      'The Circle shows only the bots with something going on in the period you picked: mail with another bot, work, an open worker or a chat at work, something that needs you, or a stuck worker. A few minutes of work do not count, as one mail to all bots gives them to each. As soon as a quiet bot does something, it is back.',
      'One line under the Circle says how many are left out, for example "16 quiet bots". Click it for their names, and click a name for the details of that bot. On a new install nobody is left out for the first hour, as it is not known yet which bots work.'
    ]
  },
  {
    version: '0.22.0',
    date: '2026-12-30',
    lines: [
      'In the Devices tab, what one worker takes of the processors is now learned from the workers at work, and no longer from all that are open. A device where many workers rested looked as if a worker took next to nothing, so it showed room for far too many.',
      'Memory still goes by all open workers, as one at rest keeps its memory.',
      'So the processors are learned anew after this update: until some hours with workers at work were measured, the details of a device say that it is still learning and count with the start value. What was learned of the memory stays.',
      'The text for your bots now says how many of the open workers on a device are at rest. No room is kept for them, so a device can get fuller than its number says when many of them go on at once.'
    ]
  },
  {
    version: '0.21.1',
    date: '2026-12-30',
    lines: [
      'In the Devices tab, a device that only had a few workers at a time could look full because of what else ran on it, such as a build: Bot Trace took that for the work of the workers. That is fixed, and so are the numbers it had learned that way.',
      'That a worker takes more than the start value (2 cores and 8 GB, or less on a small device) now counts only after some hours with 4 or more workers there. That it takes less is still learned from one or two.',
      'The details of a device and the text for your bots now say when a number is only the start value and why, for the processors and the memory each.'
    ]
  },
  {
    version: '0.21.0',
    date: '2026-12-29',
    lines: [
      'The layouts "Circle" and "Working time" are one now, called "Circle". If you had picked "Working time", you see "Circle" after the update.',
      'Every bot in it has one ring, which fills up with the time the bot worked in the period you picked. A full ring is the bot that worked most, and the busiest have their time beside their name.',
      'The middle of a bot says how it stands. A number on full orange: the bot stands still until you answer, so start there. A number on soft orange: it needs you, but something of it still runs. A red dot with a white bar: a worker is stuck. The orange and red rings around a bot are gone from the Circle; the other layouts keep them.',
      'The lines between bots are calmer. The number on a line shows when you point at the line or at one of its bots.',
      'The counts over the graph have the marks of the layout you see. In the Circle, "idle" now also counts a bot that has a stuck worker, and so does the text for your bots.'
    ]
  },
  {
    version: '0.20.0',
    date: '2026-12-29',
    lines: [
      'In the Devices tab, the room for the next worker goes by the last 5 minutes instead of 15. A device that has become free shows it sooner, and so does one that has become busy.',
      'Why a device is busy or full stands beside its number: the processors, the memory, your setting, or that it was restarted a moment ago.',
      'On the computer that Bot Trace runs on, the room now goes by how busy its processors really are, and not by the load, which can be high while they are half idle. Only from 85% on the load decides, as it does for your other devices: Orca reports nothing else for them. So the same device can look different from two computers.',
      'A disk that is nearly full now stands apart from that, as it is never the reason. It shows later than before: with less than 5% or 20 GB free, or 10% of a small disk. The details always say how much is free.',
      'What one worker takes is no longer learned from the first half hour after a restart, nor from one odd hour. On the computer that Bot Trace runs on it is now learned from how busy the processors really are, so there it starts anew: for the first hours with workers it says "still learning". What was learned on your other devices stays.'
    ]
  },
  {
    version: '0.19.0',
    date: '2026-12-29',
    lines: [
      'New in the Metrics tab: what got done. You see how many items your bots finished, how many it was in the period before, and which bots finished most.',
      'It can also count your merged pull requests and the commits in them. Orca knows only some of those, so Bot Trace asks GitHub, and only after you press "Count them".',
      'It then uses the login of the command gh on your computer, asks at most every 15 minutes while the Metrics tab shows, and sends nothing but that search. "Stop asking GitHub" switches it off.',
      'The new numbers also go along with "Analyze it", and your bots can read them.',
      'In the layout "Working time", every bot now has one ring, and it only says how long the bot worked. The middle says how it stands: an orange number if it needs you, a red dot with a white bar if a worker is stuck, and else the colour of its server. Point at a bot to see if it is idle.'
    ]
  },
  {
    version: '0.18.1',
    date: '2026-12-29',
    lines: ['With a lot of mail, the panel could stop on an old picture and say "more than 10,000 objects". That is fixed: it shows everything, or if it is ever too much, the newest part and since when.']
  },
  {
    version: '0.18.0',
    date: '2026-12-28',
    lines: [
      'New in the Layout menu: "Working time". A ring around each bot fills up with the time it worked; a full ring is the bot that worked most. The busiest have their time beside their name.',
      'The time is that of the bot\'s own chats and all its workers together, on every server. Click a bot to see how much was which. Your bots can read it as text.',
      'Bot Trace starts to count with this version. Until the last 24 hours or 7 days are covered, a short line says since when it counts.',
      'In the Devices tab, the computer that Bot Trace runs on also says how busy its processors really are. A worker that was opened again now counts as one that just started.',
      'After an update, one line tells you what is new. You find the same at the bottom of the panel at any time.'
    ]
  },
  {
    version: '0.17.1',
    date: '2026-12-28',
    lines: ['In the Devices tab, the details of a device are open from the start. If you close them, they stay closed.']
  },
  {
    version: '0.17.0',
    date: '2026-12-28',
    lines: [
      'New tab "Devices": it names the computer that should take the next worker, and says how many more fit on each one. A bot can read the same before it starts a worker.',
      'Bot Trace learns what a worker takes on each of your computers from what it measures there, so the numbers get better over the first days.',
      'A disk that is nearly full, too little memory and a computer that does not answer show at once.',
      'A click on "live" now opens one list of all workers, with the one that is open the longest at the top.',
      'New setting "Most workers per device", if you want a limit of your own.'
    ]
  },
  {
    version: '0.16.0',
    date: '2026-12-28',
    lines: [
      'Click "live" to see every worker and chat that runs now, and the item it works on.',
      'Workers on your other servers count too. Some of them were missing before.',
      'A second row over the graph shows how many workers run on each server.',
      'The list also names the items in progress that no worker is working on.',
      'The layout "Graph" is gone. If you had picked it, you see "Circle" now.'
    ]
  },
  {
    version: '0.15.0',
    date: '2026-12-25',
    lines: [
      '"live" also counts a bot\'s own chats while they work. On the graph, each is a small green ring beside the dots of the workers.',
      'Click a bot to see which of its own chats are at work.'
    ]
  },
  {
    version: '0.14.0',
    date: '2026-12-25',
    lines: [
      'Workers that run for days count as live too. They were missing before.',
      'Work that is finished no longer counts as moving.',
      'The text for your bots says what each worker works on, since when, and whether it works, waits or rests.'
    ]
  },
  {
    version: '0.13.0',
    date: '2026-12-25',
    lines: [
      'Your bots can read what the panel shows, as text and with one command: what needs you, what is stuck and what runs.',
      'The text says when it was made, and names each server that could not be read.'
    ]
  },
  {
    version: '0.12.0',
    date: '2026-12-24',
    lines: [
      'New Layout menu with seven ways to draw your bots. "Circle" comes first: bots that write to each other most sit side by side.',
      '"Open chat" brings you to a bot\'s chat in Orca. A double click on a bot does the same.',
      '"needs you" now counts the items that wait for you, and "live" the workers. Before, both counted bots.'
    ]
  },
  {
    version: '0.11.0',
    date: '2026-12-23',
    lines: [
      'Two bots share one line on the graph. It is bright while their mail is new or a question has no answer, and then it fades.',
      'Point at a bot to see only its own lines.'
    ]
  },
  {
    version: '0.10.0',
    date: '2026-12-23',
    lines: [
      'New button "Analyze it" in the Metrics tab: it sends the numbers to a new chat with your own agent, or to one of your bots. You see first what goes along, and nothing is sent before you press the button.',
      'This version asks for one new permission, to start that chat or send that message.'
    ]
  },
  {
    version: '0.9.0',
    date: '2026-12-22',
    lines: [
      'New tab "Metrics": how long your answers take, which bots get asked most and what stands still.',
      'It compares the last 24 hours or 7 days with the time before.'
    ]
  },
  {
    version: '0.8.0',
    date: '2026-12-22',
    lines: [
      'The marks over the graph now have numbers: how many bots need you, are idle, are stuck or have live workers.',
      'A bar shows how your bots are spread over your servers.'
    ]
  },
  {
    version: '0.7.0',
    date: '2026-12-22',
    lines: [
      'An orange ring marks a bot that sits idle until you answer.',
      'Items and stuck workers are cards now, with the question and its answers first and a wide button to open the item.'
    ]
  },
  {
    version: '0.6.1',
    date: '2026-12-14',
    lines: ['The page of the plugin has pictures now. The panel is the same as in 0.6.0.']
  },
  {
    version: '0.6.0',
    date: '2026-12-14',
    lines: [
      'The first version: a graph of your bots and the mail between them, on this Orca and on every paired server.',
      'It shows what waits for you, which workers are stuck and why, and who has to act next.'
    ]
  }
]

/** The version this is: a test holds it to the one in orca-plugin.json. */
export const VERSION = NEWS[0].version

const isVersion = (v: unknown): v is string => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v)

/** Whether version `a` came after version `b`. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  const at = x.findIndex((n, i) => n !== y[i])
  return at >= 0 && x[at] > y[at]
}

/** The entries of all versions after this one, the newest first. */
export const newsSince = (version: string, news: readonly Entry[] = NEWS): Entry[] => news.filter((e) => isNewer(e.version, version))

/**
 * Up to which version somebody knows what is new, by what their panel has stored. Nothing at all: they are
 * new here, so there is no update to tell. Something without a version, as before 0.18.0: only the newest entry
 * is news to them.
 */
export function knownVersion(stored: unknown, news: readonly Entry[] = NEWS): string {
  if (stored === null || stored === undefined) return news[0].version
  const { known } = stored as { known?: unknown }
  return isVersion(known) ? known : news[1].version
}

/** An entry as plain text, which is Markdown too: the text of a release. */
export const entryText = (entry: Entry): string => entry.lines.map((line) => `- ${line}`).join('\n')

/** CHANGELOG.md. */
export const changelog = (news: readonly Entry[] = NEWS): string =>
  `# What's new in Bot Trace\n\n${news.map((e) => `## ${e.version}${e.date === null ? '' : ` (${e.date})`}\n\n${entryText(e)}\n`).join('\n')}`
