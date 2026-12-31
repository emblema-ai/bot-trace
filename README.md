# Bot Trace

An [Orca](https://www.onorca.dev) plugin that puts all your Orca bots on one graph: what they work
on, who they work with, and which of them wait on you, on this Orca and on every paired Orca server
it has saved.

## What it tells you at a glance

1. **The whole picture.** Your bots are on one graph with You, in a circle around you unless you pick
   one of five other layouts, and lines show who hands work to whom. The circle has only the bots with
   something going on; one line under it counts the quiet ones, and a click names them. A bright line
   is what happens now, or a question that still has no answer; a faint one is old. Point at a bot to
   see only its lines, and click a bot for its work, or a line for the messages behind it.
2. **How your bots and their workers are spread over your devices.** A bot's colour is the device it
   lives on, the same on each of your devices that reads the same servers, and the row **Bots** counts
   them. The row **Workers** under it counts the workers that run on each device now, whatever device
   their bot lives on. Which device has room for one more, the tab [Devices](#the-devices) says.
3. **Which bots need you.** An orange number on a bot counts its items in **Needs you**, and in the
   circle a dashed line leads from the bot to You.
4. **Which bots have work running.** Under a bot, each green dot is one of its workers, live now, and
   each small green ring is one of its own chats that works right now, such as its Home chat. Click
   **live** above the graph for [a list of them all](#the-list-of-what-is-live).
5. **Which bots are idle because of you.** In the circle, the number is on full orange: the bot needs you and
   nothing of it runs until you answer. That is lost time, so answer these bots first. A number on soft
   orange needs you too, but something of the bot still runs.
6. **Which bots worked most.** In the circle, the ring around a bot fills up with the time it and its
   workers worked. See [The Circle](#the-circle).
7. **Which workers stood still, and whom they waited for.** The tab [Timeline](#the-timeline) has each worker on a line from
   its start to its end.

A green dot is a worker the bot started. Its session is open, which does not mean that it is busy. A
small green ring is a chat in the bot's own folder, and it is there only while that chat works. A chat
that is just open has none, and neither has one that waits for a permission or for your answer. A
worker that is also in the list of chats counts once, as a worker. A bot can have green dots and a
stuck worker at once.

It also says **which workers are stuck, and why** (a permission prompt, a usage limit, an error, a
worker that stopped without reporting, mail that did not arrive, or a worker that says it is
blocked), and for each piece of a bot's work **who it is with now**, and since when.

And it counts, over the last 24 hours or 7 days and beside the period before: **how long your answers
take, what got done, which bots get asked most, and what stands still**.

A bot cannot see the panel. It can read [the same picture as text](#for-a-bot-right-now-as-text).

Bot Trace reads. It does three things more, each only when you ask for it:

- **Open item** asks Orca to show an item in its bot's Home tab.
- **Open chat** asks Orca to show a bot and its Home chat. It sends the bot nothing: what you write
  there, you write yourself. See [Open chat](#open-chat).
- **Analyze it**, on the Metrics tab, has an agent tell you what the numbers mean: a new chat with your
  own agent, or a bot you pick. It sends that agent a prompt, which you can read and edit first, and
  the numbers. The names of your bots and servers and the titles of some items go along; the text of
  your messages does not. A bot gets it in its Home Chat and sees it as a message from you. Either
  uses your own agent and its tokens. Opening Analyze it sends nothing: only **Start the chat** or
  **Send to** the bot does. See [Analyze it](#analyze-it).

Everything else uses no language model, and what Bot Trace shows comes from the `orca` CLI on your machine.
There is one exception, which is **off until you switch it on**: with **Count them** on the Metrics tab, Bot
Trace asks GitHub how many of your pull requests were merged and how many commits are in them. See
[Pull requests and commits](#pull-requests-and-commits).

## What you see

A sidebar panel, **Bot Trace**, with five tabs:

- **Graph**: your bots and **You**, in a circle unless you pick another of the
  [layouts](#the-layouts). In the circle, two bots share one line for their handoffs and questions
  in the period: thicker for more, with an arrowhead at each bot that got one. Point at a line, or at
  one of its bots, and from two on a number counts them, both ways together. The line is bright while
  the last one is at most 1 hour old, medium up to 6 hours and faint after that, for either period. A
  question without an answer keeps its line bright. Dashed lines point at You for items in Needs you.
  The ring around a bot is the time it worked, and its middle says how it stands; bots with nothing
  going on are left out, and named under the circle: see [The Circle](#the-circle). Under a bot, green
  dots are live workers and small green rings its own chats at work.
  Point at a bot, or reach it with the keyboard, to see only its lines. Click a bot for its items,
  stuck and live workers, its own chats at work and its work, and double click it to open its chat;
  click a line for the messages between two bots, and who wrote to whom. The marks above the graph
  count what is on it, and look as they do in the layout you picked:
  **needs you** counts items, **idle** and **stuck** count bots, **live** counts workers and
  bots' own chats at work, and **moving** counts pieces of work. **live** opens
  [the list of what is live](#the-list-of-what-is-live), **needs you** and **stuck** take you to
  their lists. Under them are two rows of your servers: **Bots**, by where each bot lives, the quiet ones too, and
  **Workers**, by where each live worker runs. **Explain** opens what every line, mark and state means
  in the layout you picked.
  Under the graph are the stuck workers and the items waiting on you, until you pick a bot or a line: then its
  details are there, with its pieces of work and the state of each (Stuck, Waiting on you, Moving, Done, Quiet).
- **Timeline**: what each worker did in the last hours, on lines from left to right, by bot and by item, and on top how
  long they stood still and whom they waited for. See [The timeline](#the-timeline).
- **Metrics**: how many items wait for you and how long your answers take, what got done, who gets asked, and
  what stands still, over the last 24 hours or 7 days. Each part opens for the details, with the number
  of the period before under each one. See [The numbers](#the-numbers). **Analyze it** sends them to
  your own agent or to one of your bots.
- **Devices**: which of your computers should take the next worker, how busy each one is with one more, and how many
  more fit there. See [The devices](#the-devices).
- **What's new**: what changed in each version. See [What's new](#whats-new).

With the keyboard, the arrow keys go from tab to tab, and Enter opens the one you are on.

An item shows what it asks first: the first question in its text that lists answers, with those
answers, or the bot's own one-line gist when there is none. The background and any further questions
unfold in place, **Open item** takes you to the item in Orca to answer it, **Open chat** to the chat
of its bot, and **Trace** shows the messages behind it.

Click a piece of work of a bot, a message between two bots, or **Trace** on an item or a stuck worker, to see it as a
swimlane: one column per bot, chat or worker, one row per message, with who holds it now. Filters pick the server,
the bot and the period.

A status bar item reads, for example, `Bots: 10 items need you · 1 stuck worker`; pressing it reads
everything again.

### The layouts

The **Layout** menu on the Graph tab has six. They show the same bots, items and mail, and Bot Trace
keeps the one you pick.

| Layout | How it shows your bots |
| --- | --- |
| **Circle**, the default | In a circle around You: bots that write to each other most sit side by side, and those without mail at the bottom. A ring around each fills up with the time it worked. Only the bots with something going on; the quiet ones are named under it. See [The Circle](#the-circle). |
| **Lines** | One row for each bot: on the left bows for the mail between them, on the right what each asks you. |
| **Closer to you** | You are the bar, and the longer a bot waits for you, the closer it stands. |
| **Over time** | One row for each bot, with time from left to right: how long each item waits, and when each message went. |
| **Threads** | One row for each bot, and an upright line for each two that wrote to each other, the newest next to the names. |
| **Hubs** | One row for each bot, and a column with all the mail of each of the busiest ones: circles in place of lines. |

In Lines, Over time, Threads and Hubs the bots that need you are at the top, the longest wait first. In
Circle a bot keeps its place in the order while mail comes in, and in Closer to you its row; at most once a day
the order is worked out again. All but the Circle show every bot: the quiet ones small, after the others.

The Circle says in the middle of a bot how it stands. The other five have an orange badge with the number of
items that wait on you, a red ring round a bot with a stuck worker, and an orange ring round an idle one. A bot
that is both has the red ring, and counts there as stuck only.

**New in 0.21.0: Circle and Working time are one.** The layout **Working time** is gone from the menu, and the
Circle shows what it did. If you had picked it, you see Circle now.

**New in 0.16.0: one layout less.** The layout **Graph** is gone from the menu. If you had picked it,
you see Circle now. The tab keeps its name.

### The Circle

Every bot with something going on is a dot with one ring around it.

**Quiet bots take no place in it**, so the others have more room. A bot is quiet when all of this holds for the
last 24 hours or 7 days, whichever you picked: no handoff or question with another bot, hardly any working time, no
open worker and no chat at work, nothing that needs you, and nothing stuck.

Hardly any working time is less than 10 minutes, and also less than 2% of the time of the bot that worked most: one
mail to all your bots gives each of them a few minutes. Where all bots work only a few minutes, they all stay, and
half an hour always counts, also beside a bot that ran all day.

- One line under the Circle counts them, such as "16 quiet bots", and is not there when nobody is quiet. Click it
  for their names, each with the colour of its server, and click a name for the details of that bot, or double
  click it for its chat. Bot Trace remembers if you left the names open.
- As soon as a quiet bot does something, it is back in the Circle, and the others keep their order. If it only
  worked for a few minutes, it leaves again after that. Details that are open stay open when their bot becomes quiet,
  and still say how long it worked.
- The row **Bots** above the graph still counts all bots, also the quiet ones.
- The bot you pick in the filter always shows. So does one with a worker on a server that cannot be reached now, if
  the worker ran when Bot Trace last heard of it.

**The ring says how long the bot worked.** It fills up, clockwise from the top, with the time in the last 24 hours
or 7 days: the bot's own chats and all its workers together, on every server. A full ring is the bot that worked
most, or one hour if none worked that long. The busiest, up to six, say their time beside their name, such as
"5h 20m", from 10 hours on in whole hours. Point at a bot, or click it, to see how much of it was its own chats
and how much its workers; the details also say on which server.

**The middle says how the bot stands:**

- **A number on full orange**: so many of its items wait on you, and the bot is idle: nothing of it runs until you
  answer. Start with these.
- **A number on soft orange**, dark in a dark theme and pale in a light one: so many of its items wait on you, but
  something of the bot still runs, or its server was not fully read.
- **A red dot with a white bar**: a worker of it is stuck, and nothing of the bot waits on you. If something does,
  you see the number, as that is what you can act on. Point at the bot to read that a worker is stuck too.
- **The colour of its server**: neither.

**needs you**, **idle** and **stuck** above the graph have the same marks. **idle** counts each number on full
orange, so also a bot that has a stuck worker too, and pointing at it names them all.

One measure holds for all rings: half a ring is half the time of a full one. Under 3% is drawn as 3%, so that it
can be seen. A bot with a faint dot did not work, or less than half a percent of a full ring. Two workers side by
side for an hour are 2 hours, so a bot can have more than 24 hours in a day.

### Working time

**On a new install the rings are empty at first.** A line over the graph says that they fill up, and the first
numbers come after a minute or two. For the first hour no bot is left out of the Circle as quiet, as it is not known
yet which ones work. After that, what a bot worked before the counting began cannot count for it.

Orca does not keep how long a bot worked, so Bot Trace adds it up itself. Each minute it looks at which chats
work and since when, with commands it runs anyway. It reads no chat for this, and counts no tokens.

- **It starts to count when 0.18.0 first runs.** Until the period is covered, a line over the graph says
  since when. Nothing is guessed for the time before.
- **What is work.** A chat that works, and a worker that waits for a command it started. At rest, or waiting for
  your answer or a permission, is no work.
- **When it begins and ends.** Orca says since when a chat works or rests, so a start or an end between two looks
  counts by the minute it happened. A chat that begins and ends between two looks is not seen, so many short
  answers in a row can count for less than they were.
- **When Bot Trace cannot look**, nothing counts: while Orca is closed, the computer sleeps or a server does not
  answer for more than 3 minutes. Bots on other servers may work on in that time. If that comes to more than
  15 minutes, the line over the graph says how much is missing, and **Explain** says of which server.
- **Each chat counts once**, by its session: a worker with several items, one that two servers list, and all
  follow-ups in one session. A bot with a new name keeps its time.
- **A worker whose bot is not known** counts for its bot as soon as that is known. Until then it is on no bot, and
  **Explain** says how much that is.

### The list of what is live

Click **live** above the graph, or press Enter or Space on it, and the list opens under the graph, where the
details of a bot open too. A second click or **Close** shuts it. It has one row for each live worker and
for each bot's own chat at work, so as many rows as the number says and as there are green marks under the
bots, also with a filter.

**New in 0.17.0.** It is one list over all bots, with the worker on top that is **open for** the longest. The
bots' own chats at work come after the workers, the one that works for the longest first.

- **A worker** shows the item it works for, then its own title. Below them are its bot, with the colour of
  the server it lives on, whether the worker works, waits for a command it started, waits for an answer or is
  at rest, and since when. If it runs on another server than its bot, the row names that one. "no item" means
  that no open item is linked to it.
- **Open for**, at the right end of the row, is the time since the worker's session first started, with all its
  follow-ups. It is not how long it worked: Orca does not say how much of that time that was.
- **One with several items** shows one of them and "+3 more items": those in progress come first, then
  the ones that changed last. Point at that, or click it, for the others. Orca does not say which of them
  the worker works on this minute, so Bot Trace does not either.
- **A bot's own chat** has its title, its bot and how long it works.

Click a row to open its item in Orca, or the bot's chat if there is no item. Click the name of the bot to
see the bot on the graph, with its details. Those have the same rows of its own, in the same order.

**In progress, no worker** is a short block under the rows: items that are in progress while no open worker
is linked to them. They are not part of the live number. "No worker" does not mean that nobody works on
it: the bot may do it itself, and the row says so when the bot's chat works right now.

What to keep in mind:

- **A worker counts for the bot that started it**, once, on whatever server it runs. A follow-up in the
  same session takes the place of the worker before it. A worker that is done but still open does not
  count.
- **Whose worker it is**, Bot Trace takes from Orca's list of each bot's work, else from who coordinates
  its run, its mail, its workspace, or the item it is linked to. If none of them says it, the worker is
  in no bot's number. It still loads its server, so the row **Workers** counts it, and the list and
  **Explain** say how many there are.
- **A server that cannot be read now** shows "not reachable" in place of a number, as a zero would look
  free. Its workers are not counted until it answers again, and the list says how many ran there. An
  item with a worker there is not called "no worker": it says that its worker can't be seen.
- **How far back "open for" goes.** Orca's list of workers says nothing of a follow-up, so Bot Trace asks Orca
  once for each worker which one it goes on from, back to the first. If one of them cannot be read, the row has
  the oldest start that is known, and never a later one than since when it works.
- **The filters.** The list and the live number follow both. The row **Workers** always has every
  server, whatever server you pick, so that none looks free that is not; if you pick a bot, it counts
  that bot's workers only.

### The timeline

**New in 0.25.0.** The tab **Timeline** answers why work takes as long as it does. Each worker is a line from when it began to
when it ended, under its item, and the items are under their bot. What stood still the longest is on top. A bar has three
shades:

- **At work**, the full one: its chat writes, thinks or runs something short.
- **A command runs**, the middle one: it waits for a command of its own in the background, or the tool it uses was started 3
  minutes ago or more and nothing has changed since. Orca does not say when a tool has ended, so in the first 3 minutes the
  two look the same. A command that only waits for something else looks like any other.
- **Stands still**, the pale one with an edge, or orange when it waits for you: its chat is at rest. In the bar stands
  whom it waits for, if there is room.

**On top is the sum of what was recorded** in the period: how much of the time each state took, and for how much of the
commands the checks of the worker's own pull request ran. **New in 0.25.1:** all of it counts only from the first look at
each server on, and leaves out the times when nobody looked. Else a worker that stood still when the recording began would
count for all of its rest, also before that, while nobody knows what the others did then. A bar still shows when a rest
began, and says how long it was. Beside the sum stands since when this device records: each of your devices keeps its own
record, so two that began at different times can say different numbers. Under it stands how many workers stand still now.
Then whom they waited for while they stood still, the longest first, on five lines at most.
Click one for the reasons in it:

| Line | Its reasons |
| --- | --- |
| Its bot | The worker asked a question or for help, it wrote to its bot last, its bot has not read that yet, it stopped on an error, or it stopped without a report. |
| You | A prompt in its chat waits for an answer, or its item is in Needs you. |
| Perhaps nobody | It only sent its bot a status message that answers none, and Orca wakes no bot for that. Or a message for it came 2 minutes ago or more, and it has not begun with it. |
| A limit | Its account has reached its limit. A click on the bar says when it lifts, if Orca does. |
| Not known | Nothing in Orca's data says it. |

**This says who has the next move, and not why that takes long.** What was true meanwhile stands beside it as a fact: for how
much of the time the bot rested too or was at work, and inside the line whether another worker of the item was at work. Whether
a bot has read a message is known only from the Orca the bot lives on; if that does not say it, the reason is that the worker
wrote last.

**A bot that is paused in Orca** is called so, in its line, in the waits of its workers and under the sum: no message wakes it
until its owner ends the pause. Bot Trace reads that every minute while its panel is open, and else every 10 minutes. If somebody
only told a bot to stop, in a message, Orca keeps no sign of it. Then its workers wait for their bot as ever, and only the
number of those that stand still now says that much of it rests.

Click a reason to see only the workers that waited for it, and a bar for its longest waits and commands with their times. The
filters pick the server, the bot and the period: 3, 8 or 24 hours, or 3 days. **Only those that stood still over 1 hour**
leaves out the rest. A green diamond is a merged pull request and a red cross a worker that failed. The small picture beside
a bot is its bars added up, in the same three shades one on the other: its height is how many of its workers were open. The
dot has the colour of the device that the bot lives on, with its name beside it. Follow-ups in the same chat are on one line,
and a worker with several items stands once, with the first it was seen with.

**Orca keeps none of this, so Bot Trace writes it down**, once a minute, from what it reads anyway. So:

- It begins with this version. For what ran before, only the start and the end are known, as a dashed frame. Bot Trace
  looks them up once, in the list of work of each bot.
- When a state began is as exact as Orca says it. When a worker ended is exact if it sent a report. The rest is exact to
  about a minute, and what takes less than a minute can be missed.
- While Orca is closed, the computer sleeps or a server does not answer, nothing is written down. The tab says when. A
  worker that rested all that time has one long bar, as its chat says since when it does. The sum on top leaves that time out.
- Workers that are done while their chat is still open do not count. How many those are stands below the bars, and so does
  since when each server is recorded.

**What it keeps**, for 3 days, in Bot Trace's own storage on your computer: when each round of a worker began and ended, its
title, its bot, its server, the number and title of its item, what it did from when to when, and whom it waited for. Of a command it
never keeps the command itself, nor how it begins, as that can hold a password or a key. It keeps the name the worker gave
it, such as "Run every test", only if that is a plain sentence of words and numbers, and else the kind of tool, such as
Bash. No message and no prompt is kept.

### The devices

**New in 0.17.0.** The tab **Devices** answers one question first: where does the next worker go? One large
card names that device, the least busy one, with one large number.

**New in 0.23.0: how busy each device is with one more worker**, in percent. It is the larger of two numbers, and the
card says which one it is:

- **by its processors**: the work there, of its processor cores;
- **by its memory**: the memory in use, of the 85% that may be used, as 15% stay free.

Both go by the average of the last 5 minutes, and both have in them what the next worker would take, and what those take
that have only just started. So **up to 100% one more worker fits at full speed**. Above that everything there gets
slower, or the memory gets short, and the number can go far above. As it is a part of what the device has, it compares a small
device with a large one: a laptop at 60% is less busy than a server at 80%, though more workers may fit on the server.

How many more fit stands beside the name, and the colour says the same as these words:

| Beside the name | Colour | When | In the [text for a bot](#for-a-bot-right-now-as-text) |
| --- | --- | --- | --- |
| **Room for 4 more at full speed** | green | So many more until the work there, on average over the last 5 minutes, reaches 1 time the processor cores. | room |
| **Room for 2 more if slower** | amber | None until there, but so many until 2 times the cores: everything on the device gets slower, down to about half of its speed. | busy |
| **Full** | red | None at all. For all three, 15% of the memory has to be left. | full |
| why it is not known, and **?** as the number | grey | Not reachable, last measured more than 6 minutes ago, fewer than 2 readings in the last 5 minutes, or a device that does not say its load where that is needed. | not known |

The work is [how busy the processors really are, or the load](#load-and-processors). Where only the load is known, the
number is **at most** that, and **Full** is **Maybe full**, in amber. The quiet curve at the lower
edge of the card is the load of the last hours.

**Other devices** have one small line each with the same number, in the same order as in the text for a bot: the least
busy first, also where all are above 100%. A device that has the most workers of your [setting](#settings) comes after
all that may take one, whatever its number, and those that are not known or not reachable come last. Click a line to see
that device in the card. The one for the next worker then says **next worker** in the list, and a click on it brings it
back. With more than seven devices, a button opens the rest and says how many of them are full or not reachable.

**Why a device is busy or full follows that word**, in the card and in the small line: its processors, its memory,
your [setting](#settings) for the most workers, or that it was restarted in the last half hour, which keeps its
processors busy by itself. Bot Trace knows of a restart only on the device it runs on. The same words are in the
text for a bot. Point at the number, or at a small line, to see what ends the room where there is some. That can be the
processors while the number is by the memory: it is fuller now, but each worker takes less of it.

**What is wrong shows without a click** too: that a device is not reachable, with the time of its last answer, and,
apart from the state, that its disk is nearly full. The disk is never the reason for the state.

**The details** under the card have the rest: the load over the time it was measured, up to 5 hours, with what it
usually is and what is high; the load of the last 5 minutes, and [how busy the processors
were](#load-and-processors); the disk, on the device Bot Trace runs on; the memory; what one worker takes; how many more fit
if slower is fine; how many workers started or were opened again in the last 15 minutes; and which bots work
there. A worker is opened again when its session had ended and it got a follow-up: it takes room like a new one,
though the list of live workers says since when it is open with all its follow-ups. Click a bot to see it on the
graph, with its work and **Open chat**. They are open at first; **Details** in the card closes and opens them,
and the panel remembers how you left them. The filters of the other tabs do not count here.

At the bottom, **How this is worked out** explains the numbers, and **Copy for a bot** copies the command
that gives a bot the same as text.

**There is no fixed number of workers for a device.** Each one is different, and so is what your workers do
and what else runs there. So Bot Trace estimates it from what it measures on that device:

1. **What one worker takes there**, as "about 1.8 cores and 3 GB". Nothing says this directly: a load is of
   everything that runs. So Bot Trace compares times with few and with many workers. What the load and
   the memory rise by is the workers'; the rest is everything else. **The cores go by the workers at work**, so those
   that work or wait for their own command: beside many at rest, one at work would look small. The memory goes by all
   that are open, as a worker at rest keeps its own. Time in which Orca does not say of each worker there what it does
   teaches only the memory. It takes medians of three hours or more, so no
   single peak and no odd hour moves it, and for this it keeps a summary of each hour for 7 days, in which older
   hours count less. Each Bot Trace learns the cores of its own device from [how busy the processors
   were](#load-and-processors), and tells the others. Only for a device that tells nothing they are learned from the
   load. **A restart teaches it nothing:** the first 30 minutes after
   one are left out. Of another device it does not know the restart, so there it leaves out loads of over 2 times
   the cores in the first 30 minutes after a gap in its readings. **One or two workers teach it only how little one
   takes:** beside them, a build or a browser looks like their work, and the device would look full. So more than the
   start value counts only if it shows with 4 or more workers.
2. **What is free now**: the cores and the memory, less the average use of the last 5 minutes, less what
   the workers take that have only just started or were just opened again, as this average does not have them
   yet. Once it has them, nothing more is taken off, so no worker counts twice.
3. **How busy it is with one more**: what is not free, and one more worker, as a part of what may be used. The larger
   one of processors and memory counts.
4. **How many more fit**: what is free, divided by what one worker takes, rounded down. The smaller one of
   processors and memory counts.

How sure the first number is stands beside it, in the details:

| It says | What it means |
| --- | --- |
| **about** 1.8 cores, learned from 3 days | Times with few and with many workers could be compared: one number at least 1.5 times the other, each for an hour or more, and not mostly in one single hour. More than the start value it says only if times with 4 or more workers show it too. |
| **at most** 1.8 cores, learned from 3 days | There was nothing to compare, for example as the number of workers never changed. This is everything in use divided by the workers, so on a device with much other work it is too high, and the room too small. More than the start value it says only if there were 4 or more workers. |
| 2 cores and 8 GB, **start value, still learning** | There were workers for less than 2 hours in all so far, or mostly in one single hour: at work for the cores, open for the memory. So the first number comes after a little more than two hours of that at the earliest. On a small device it is less: at most half of the cores and a quarter of the memory. |
| 2 cores and 8 GB, **start value, too few hours with 4 or more workers at work** | What was measured says more, but with too few workers to tell them from what else runs there. If they do take more, the room still shrinks as soon as they work, as the use of the last 5 minutes counts. |

Where the two numbers do not come from the same, each says it for itself: "cores: start value, too few hours with 4 or
more workers at work; memory: learned from 3 days". Where both were learned, the time is that of the cores.

What is learned stays between 0.5 and 8 cores and between 1 and 16 GB for one worker.

<a id="load-and-processors"></a>
**Load and processors are not the same.** The load is the work that runs or waits, so the processors can still be
partly idle: just after a restart, a load of 20 times the cores can go with processors that are 45% busy. So the
number of workers goes by the better one of the two that is known:

- **By the real use, on each device with Bot Trace 0.24.0 or newer** (Windows: 0.24.1): how busy its processors really were in the last 5
  minutes. That is the part of their time in which they did not idle, from their own counters, so no peak is missed.
  With 10 cores that are 45% busy, 5.5 are free. Processors can't be more than 100% busy, so from 85% on that no longer says how much work
  there is, and the load decides. It also does in the first minutes, while this is "not known". Time in which the
  computer slept does not count.
- **By the load alone, on every other device**, as Orca reports nothing else for them.

**So a device has the same number wherever you look at it.** Only the device itself can measure its real use. So each
Bot Trace writes a line of numbers about its own device into its own log every 2 minutes, and those on your other devices
read it once a minute:

```text
device v1 {"readings":3,"busy":0.47,"load":31.2,"free":0.412,"workers":8.67,"cores":[1.42,0],"memory":[3.25,0],"hours":118,"seen":[0,14,0]}
```

These are the averages of the last 5 minutes (of how many readings, the real use of the processors, the load, the free
part of the memory, the workers) and what one worker takes there, in cores and GB, with how that is known, from how many
hours and with how many workers. There is no name in it, no path and no text. The device goes by this line itself too.
It is used for 6 minutes, like every other reading, and the time is that of the device that wrote it, so clocks
that differ do no harm. Two computers can still differ for a minute or two, and for a device with a line in **Most workers
per device** on only one of them.

**A device that tells nothing is judged by its load alone**: it has no Bot Trace, an older one, or one that is switched
off. The load can be several times the real use, and never says how much. So its number is **at most** that, and it
stands in the list where that number puts it: a device that is known to have room goes before one that maybe has. If it is
the least busy one even so, it comes first. A line under the list names each such device and says why, and what
would help. Install or update Bot Trace there, and its number is true.

The details say **the room goes by this** beside the one that decided, and the text for a bot has it after each number:
**(real use)**, **(load)** or **(memory)**. "If slower is fine" means the same for real use and load: until the work is
2 times the cores, when each process gets about half of its speed.

The curve in the details, and the two numbers above it, are there to look at. They decide nothing. "Usually" is
the median; nine of ten readings are not above "high".

What to keep in mind:

- **There is no number of this very moment.** A load jumps from one minute to the next, so one reading
  says little. A device is measured every 2 minutes, and what counts is the average of the last 5 minutes up to
  the newest reading: two or three of them. A short peak can change the word for that long, and no longer.
- **It is an estimate.** The next worker may do more or less than the usual one there. And if other work on a
  device always comes and goes together with the workers, nobody can tell the two apart from outside: then
  one worker seems to take too much.
- **No room is kept for workers at rest.** What is free now is all that counts, so when many of them go on at once, the
  device gets fuller than its number said. The text for a bot says how many of the open workers rest.
- **You can set a limit.** The [setting](#settings) **Most workers per device** is empty at first. A device
  with a number there gets no more room than that, whatever the estimate says.
- **Bot Trace only shows it.** It starts, stops and moves no worker, and your own rules about what may
  run where come first.
- **A device that is not reachable** keeps its line, at the end, and never gets a number. What one worker takes
  there is not shown until it answers again. The plugin's log says once that it stopped answering, and once that
  it answers again.
- **After an install or an update from an older version** it takes a minute or two until there are enough
  readings. Until then the card says that it is still measuring, and about when the first number comes. A restart
  keeps the readings, and what was learned. After an update from a version before 0.22.0 the cores are learned anew,
  as it was not kept how many workers were at work.
- **Windows has no load.** With Bot Trace 0.24.1 or newer on it, a device with Windows goes by its real use, like any
  other. From 85% on, where the load decides elsewhere, it is **Full**, with the reason "processors, 92% busy". Its number is
  then only "over 100%" and comes after all others, as nobody can tell how much more waits there. Without Bot Trace it is
  "not known", and its card still says how many more its memory has room for.
- **The disk** shows only for the computer that runs Bot Trace, as Orca has no command that tells it of another
  server. How much is free stands in the details. It counts as nearly full with less than 5% or less than 20 GB
  free, and a disk under 200 GB with less than 10%. It decides nothing.

### Open chat

**Open chat** brings Orca to a bot and its Home chat, so that you can write to it. The button is beside
the name of the bot you clicked, once for each bot of a line you clicked, and on the cards of items and
stuck workers. A double click on a bot does the same. Its limits:

- It always opens the bot's Home chat, not the chat of one of its workers and not a certain message.
- It needs macOS or Windows.
- A bot has no button when Orca did not give Bot Trace its id.
- If the link cannot be opened, the reason shows beside the button. Orca does not report back, so Bot
  Trace cannot tell you whether the chat came up.

### What's new

The last tab has every version with its date and what changed in it, the newest first. The version you have stands
out at the top, and is open. Of the others you see how they begin, and a click opens them.

After an update, one quiet line says so: **Updated to 0.24.0 · What's new**. A click on it opens the tab. There the
versions since the one you had are marked **New**, and up to three of the newest are open. The marks are there for that
one visit: go to another tab or close the panel, and they are gone. So is the line, once you have opened the tab in any
way or closed the line, until the next update. It stands under the number of what needs you, in every other tab. If you
are new to Bot Trace, there is no line and no mark.

The same text is in [CHANGELOG.md](CHANGELOG.md).

**New in 0.24.0: one list less.** The tab with the list of all pieces of work is gone, and with it the count of mail by
kind. If you had it open, you see the Graph after the update.

## What it asks for, and why

Bot Trace runs code (a worker) on your machine, so Orca asks you to approve it when you install it.

**New in 0.10.0: one more permission, `agent:launch`.** Analyze it needs it, to start a chat or to
put a message into a bot's chat. If you update from a version before 0.10.0, Orca asks for your
approval again. Until you give it, the version you have keeps running.

It asks for:

| Access | Why |
| --- | --- |
| `trusted-worker` | Orca's plugin API has no way to read orchestration mail, runs, bots or items, so the worker runs the `orca` CLI itself. |
| `agent:read` | To read the new mail and which chats work soon after an agent changes status, while the panel shows. |
| `workspace:read` | To show permission prompts Orca shows right now, even when no worker mailed about them, and to propose the workspace you look at for the chat of Analyze it. |
| `agent:launch` | New in 0.10.0. To put an agent to work when you press the button for it in Analyze it, and at no other time: **Start the chat** starts a new chat with your own agent, and **Send to** a bot puts a message from you into that bot's Home Chat, on this Orca or on a paired server. Orca has no permission for exactly that message; this one is the closest. The worker does both with the `orca` CLI, which works without this entry: it is here so that you know and decide. |
| `storage:own` | To keep the last list and the last numbers it showed, so the panel opens at once, and the panel's tab, filters, layout, order of the bots and the last version whose news you know. Once you have pressed **Count them**, also that, and the numbers of GitHub. In the same folder it keeps the picture of right now as text, for a bot. |
| `settings:own` | To read its own settings: which Orcas to read, and the most workers a device may have. |

### The commands it runs

For what it shows, only these read commands, on this Orca and, with `--environment <id>`, on each paired server
(`READ_COMMANDS` in `src/cli.ts`, `HISTORY_COMMANDS` in `src/history.ts`):

| Command | Used for |
| --- | --- |
| `orca environment list --json` | the paired servers this Orca has saved |
| `orca orchestration inbox --json --full --limit 3000` | the mail, read whole |
| `orca orchestration inbox --json --full --limit 200` | the newest mail, merged into the mail held |
| `orca orchestration run-list --json --full --limit 100` | run objectives (up to 3 pages) |
| `orca orchestration worker-list --full --json --limit 100` | the newest workers: which one works in which workspace and run, which are live, which chat each is, what it does now, and which run on another server |
| `orca orchestration worker-list --json --limit 100 --cursor <cursor>` | the older ones, in short (2 more pages) |
| `orca orchestration worker-list --full --json --limit 100 --terminal-state <state>` | the same of the workers with an open session (`active` and `retained`), also those that run for days (up to 3 pages) |
| `orca orchestration worker-show --json --full --dispatch <id>` | since when a worker with an open session is open: its start and the worker it is a follow-up of, once for each |
| `orca worktree ps --json` | which workspace and chat belongs to which bot, and which chats work right now; and the id of each installation of Orca, which gives its colour |
| `orca bot list --json` | the bots on each Orca, and which of them are paused |
| `orca bot item list --json --limit 100 --bot <name>` | the open items, one bot at a time: those in Needs you, and the workers linked to each (up to 3 pages) |
| `orca bot work list --json --bot <name>` | which workers are this bot's, with the title, start and pull request of each, only for the bots that have a live one |
| `orca diagnostics memory --json` | the load, the processor cores and the memory of each computer, for [Devices](#the-devices) |
| `orca plugin logs emblema-ai.bot-trace --json` | only on paired servers: the [line of numbers](#load-and-processors) that Bot Trace there writes about its device. It is the log of Bot Trace alone, and nothing else in it is kept or shown. |

The Metrics tab reads the history with these four, and with the ones above for runs, workspaces and bots
(there with every page). They run only while that tab is open:

| Command | Used for |
| --- | --- |
| `orca orchestration inbox --json --full --limit 100000` | the whole inbox, for asks and first replies up to 14 days back |
| `orca orchestration worker-list --json --limit 100` | which worker works in which workspace |
| `orca bot item list --all --json --limit 100 --bot <name>` | every item of a bot, closed ones too |
| `orca bot item show --json <number>` | when the status of an item changed, for the items that changed in the last 14 days or are in Needs you |

One command asks GitHub, and only after you have pressed **Count them** (`src/github.ts`). GitHub is the only
service outside Orca that Bot Trace asks. See [Pull requests and commits](#pull-requests-and-commits):

| Command | Used for |
| --- | --- |
| `gh api graphql -f query=<query> -f q='author:@me is:pr is:merged merged:<from>..<to>'` | how many of your pull requests were merged in that time, and how many commits each has; with `-f after=<cursor>` for the next 100 |

For **Open item** it hands Orca's own link, `orca://bot/<bot-id>?botItem=<number>`, to macOS `open`
(no shell), and Orca shows the item. For **Open chat** it hands over `orca://bot/<bot-id>` the same
way, and Orca shows the bot and its Home chat; the worker takes the id from the bots and items it
read, never from the panel. On Windows it starts `Orca.exe` with the link, the one its `orca` CLI belongs to, as Windows
itself does for such a link: that second Orca gives it to the one that runs, and ends. These buttons need macOS or
Windows; everything else works wherever the `orca` CLI runs.

For **Analyze it** it runs these (`src/send.ts`). For a bot on a paired server they go there, with
`--environment <id>`:

| Command | Used for |
| --- | --- |
| `orca agent installed --json` | which agent is your default, when you open the menu |
| `orca worktree ps --json` | in which workspaces the chat can start, when you open the menu |
| `orca bot list --json` | the bots on each Orca, when you open the menu |
| `orca bot chats --json --bot <name>` | which chat is the Home Chat of the bot you picked, and again when you send. Orca's answer also has the last words of each chat; Bot Trace does not use, show or keep them. |
| `orca agent show --json --id=<chat>` | whether that bot is working, so that you know if the message waits |
| `orca agent launch --agent <id> --worktree <workspace> --prompt=<text> --json` | the new chat, when you press **Start the chat**; with `--focus` if **Go to the chat when it starts** is ticked |
| `orca agent send --id=<chat> --text=<text> --json` | the message to a bot, when you press **Send to** that bot. If Orca's answer is lost, it runs once more with `--retry-request <request id>`: Orca then says what became of the message, and never sends it twice. |

**Open** a bot, after a message, uses the same link as Open chat.

Apart from that chat and that message it changes nothing: it sends no other mail, answers no prompts,
and changes no items, bots, terminals or workspaces.

It stores the list it last showed: subjects, item titles and questions, and for stuck workers a short
reason (an error message, or the tool a permission prompt asks about, and never the command). For live workers it stores
the title of their task, since when they are open, their pull request and the numbers, titles and states of
their items, for items in progress without a worker the same, and for a bot's own chat at work its title
and when it began. For each server it stores the readings of the last 5 hours: the load, the part of the
memory that was available and the number of workers, open and at work, and for the computer it runs on how busy
the processors were, under 11 KB for each; and for each hour of the last
7 days the same as averages, mostly under 55 KB. For [Working time](#working-time) it stores how many seconds the own
chats and the workers of each bot worked, by server and hour, for the last 7 days: about 90 KB for 40 busy bots, and
200 KB if all of them worked every hour on two servers. For [the timeline](#the-timeline) it
stores what each worker did in the last 3 days, mostly under 100 KB and at most about 0.5 MB: if that is too little, the oldest go
first, and the tab says so. For the Metrics tab it stores
14 days of rows: which bot asked which, when, and when the first reply came; when items waited on you
and when workers were stuck; and the titles, numbers and states of items. If a server could not be
read, it stores the reason the `orca` CLI gave. It never stores message bodies, or the texts in an
item's history. Of GitHub's answers it stores two numbers for each day of the last two weeks, their sums and when it asked,
under 1 KB, and nothing at all while that is off. All of a plugin's storage together may have 5 MB. So of a very long list
only the newest part is stored, at most 1.7 MB, about 2,800 pieces of work, and numbers of the Metrics tab over 2.6 MB are
not stored but read anew after a restart. The panel gets all of it either way.

Into its own log, which Orca keeps in memory until it is restarted, it writes the [line of
numbers](#load-and-processors) about the computer it runs on, and what went wrong. Orca keeps the last 200 lines, and the
numbers alone would fill them in 7 hours. So Bot Trace writes its last 25 other lines again before they are gone, with the
time they are from.

Beside that storage it keeps two files, `now.txt` and `now.json`, with a part of the same: the names
of bots, servers and workspaces, the titles of items, pieces of work, workers' tasks and bots' own
chats at work, pull request links, the subjects of questions without an answer, the short reasons of stuck
workers, whom the workers that stand still wait for, how long each bot worked, how many items each got done, the numbers of GitHub if you count them, how busy
each server is, and when it was read. Only your own
user can read them; on Windows, whoever may read Orca's data folder can. An update or turning Bot Trace off leaves them; removing it deletes them, with
everything else it stores.

## Settings

Under Settings → Plugins → Bot Trace:

| Setting | Default | What it does |
| --- | --- | --- |
| Read this Orca | on | Read the Orca the plugin runs in. |
| Read paired servers | on | Also read every paired server `orca environment list` names. |
| Servers to skip | empty | Servers never to read: one per line (or comma-separated), by name or id. |
| Most workers per device | empty | At most this many workers on a device, whatever the plugin [estimates](#the-devices): one per line, as `Build Box: 6`, by the name Bot Trace shows. A device without a line has no such limit. 0 means none. |

The list of servers is read again every 10 minutes, on Refresh, and at the next read after a setting
changes. A server that cannot be reached shows a warning; the others still show.

## How often it reads

| Pass | When | What it reads, on each Orca |
| --- | --- | --- |
| full | at start, then every 10 minutes | the server list, the whole inbox, worktrees, runs, workers and their work, bots, items |
| slow | each minute while the panel shows, and on Refresh | the newest 200 messages, worktrees, runs, workers and their work, bots, items |
| fast | after an agent changes status while the panel shows, at most every 10 s | the newest 200 messages, worktrees |
| counts | each minute while the panel is closed | the newest 200 messages, worktrees, the workers with an open session, and every 3 minutes the items |

The worktrees have the chats and what each does. They are read on every pass, as many a chat works for
a few minutes only: so **live** is at most about a minute behind for them. It is one quick command for
each Orca. The [working time](#working-time) and [the timeline](#the-timeline) come from the same reads, once a minute, and run no command of
their own. Only once, a minute or so after the first start with 0.25.0, Bot Trace reads the list of work of every bot, for when the
last workers began.

However much mail there is, the panel gets it: Orca takes at most 1 MB and 10,000 objects in one answer, so a long list
goes in pieces. Over 8 MB, about 13,000 pieces of work and as many messages between bots in 7 days, the panel shows
the newest part, with everything that waits for you or is stuck, and a line says since when nothing is left out.

**New in 0.17.0.** The workers with an open session are read every minute with the panel closed too, as
what a server can still take depends on them, and the first pass that comes 2 minutes after the last measuring
measures every computer again. **New in 0.24.0:** every pass but the fast one reads the log of Bot Trace on each paired
server, for the numbers it tells. Since when a worker is open is asked for once for each new one, and kept over
a restart. One measuring takes the computer about 50 ms of one processor core, as
Orca lists its processes for it. How busy the processors of the computer it runs on are, Bot Trace reads from
their counters at the same time, and when it was started from the system, without a command.

The Metrics tab is on none of these timers. Its history is read when you open the tab and the
numbers are over 10 minutes old, every 10 minutes while it stays open, and on Refresh there. It shows
the last numbers with their time until the new ones are in, and runs four commands at a time, so that
the other tabs do not wait for it. The first read opens every item that changed in 14 days and can
take half a minute or more; a later one opens only what changed since.

GitHub is asked only after you have pressed **Count them**, only while the Metrics tab shows, and at most every 15
minutes, one request at a time. The rest of the tab never waits for it.

Item reads are one CLI call per bot, so with many bots they are most of the calls. The titles of the
workers' tasks are one call for each bot with a live worker, at most four at a time on one Orca. With the panel
closed, the status bar's Needs you count can be up to 3 minutes old. The storage key `stats` counts
the calls and passes since the worker started. Every pass also writes the
[picture for a bot](#for-a-bot-right-now-as-text), from what it has just read.

## How it decides

Mail is grouped into pieces of work: all the mail of one worker, reply threads, and mail whose
subjects name the same item, pull request, request number or release (`item 41`, `PR #120`,
`Request 7`, `v2.4.0`). The **holder** is whoever got the latest handoff, question, escalation or
done report, or a reply that answers one. A run's mailbox counts as the bot chat that briefs the
run's workers.

- **Stuck**: a worker mailed that it waits on a permission prompt, hit its usage limit, stopped
  without reporting or on an error, lost mail, or is blocked; or Orca shows a prompt now. It clears
  once later mail from or to that worker, or its coordinator's reply, shows it moved on.
- **Waiting on you**: its mail names an item that is in Needs you now.
- **Done**: nothing in it is known to be left. Every question has a reply, every worker reported
  success, and there is no open handoff. Notes ask for nothing. It is also done when it ended with a
  worker's done report over an hour ago.
- **Moving**: mail in the last 6 hours, and not known to be done. A reply to a handoff can say "I take
  it" as well as "done", and Orca does not mark which, so such a piece still counts as moving. So does
  one whose item you changed, as what the bot did with that is not in its mail.
- **Quiet**: no mail for 6 hours, and not known to be done.

On the graph, a question has an answer once anybody but the bot that asked replies in its thread, as
for the first replies of the Metrics tab. Orca's own note that a bot ended its turn without a reply is
no answer, and neither is a new message about the same work. If the mail of one of the two bots'
servers could not be read, the answer may be there, so the question is not called unanswered.

This is a heuristic. Two features that name the same pull request merge into one; workers on one
feature that never name its item or pull request stay apart; an item whose number no mail names
shows in the lists and on the graph but on no piece of work. Item numbers count per Orca, so item 41
on one server is not item 41 on another. Each Orca's name comes from `orca environment list`; this
Orca takes the name its servers' mail gives it, or "This Orca".

## For a bot: right now as text

**New in 0.17.0: which server has room for a new worker.** The text has a block for it near the top, so
that a bot can look before it starts one, with the same numbers in the same order as the tab
[Devices](#the-devices). These are data to decide with: Bot Trace does not say what to choose. In `now.json`, `roomForNewWorker` and `openWorkers` in `servers` are new, and
everything it had is still there. The last 5 hours, which decide nothing, are only in `now.json`, as
`usual`. There is nothing to set up, and the update asks for no new permission.

**New in 0.18.0: how long each bot worked.** The text has one short block for the last 24 hours. In `now.json`,
`workingTime` is new: for each bot the minutes of its own chats and of its workers, by server, in the last 24 hours and
the last 7 days, since when they are counted, and how long a server was not read. The rest is as it was.

**New in 0.19.0: what got done.** In `now.json`, `done` is new: the items done, by bot, and the pull requests merged with
their commits if you [count them](#pull-requests-and-commits), for the last 24 hours and 7 days and the same time before.
They are counted while the Metrics tab is open, so they have their own time, `countedAt`, and after a day without the tab
they are `null`. A `note` says what they do not tell, and that commits of [releases and syncs](#pull-requests-and-commits) are left out. The text has none of this, and the rest is as it was.

**New in 0.20.0: when the device was restarted.** In `now.json`, each device in `roomForNewWorker` has `restartedAt`, which
is `null` for every one but the device Bot Trace runs on. The reason in the text says it for half an hour.

**Changed in 0.21.0: which bots are idle.** In `now.json`, `idle` now also has the idle bots that have a stuck worker
too, and so has the line in the text. They are the bots that **idle** counts in the Circle while no server or bot is
picked above it.

**New in 0.21.1: when a number is only the start value.** In `now.json`, `how` in `oneWorker` can also be `few`: the start
value, as too few workers ran there to learn more. The text says it in words.

**New in 0.23.0: how busy each server is.** In the text, each line of the block begins with it: how busy the server would be
with one more worker, and what that is by. The
least busy server is first now, where it was the one with the most room. In `now.json`, each server in `roomForNewWorker` has
`busyWithOneMore`, with `percent` and `by`, or `null` where it is not known, and never 0. To keep the lines as short as before,
two things are gone from them: "0 started or opened again in the last 15 minutes", which now stands there only if there are
some, and what ends the room, as in "limit: memory". Both are still in `now.json`, as `startedLately` and in `more`.

**New in 0.22.0: how many workers rest.** In the text, the line of a server says "6 open workers, 2 at rest" if some do, and
"with 0 to 6 workers at work" where it said "with 0 to 6 workers". In `now.json`, each server in `roomForNewWorker` has
`atRest`, and `workersSeen` has `which`: `at work`, or `open` where only the memory was learned.

**Changed in 0.24.0: the same numbers on every device.** The number of a server is now by its **real use**, its **load** or
its **memory**: in the text, "75% busy with one more (real use)", and in `now.json`, `by` in `busyWithOneMore`, where the
first two were `processors`. Where only the load is known, the text says "at most" before the number and "maybe" before
"busy" or "full". In `now.json` that is `atMost` in `busyWithOneMore`, and `maybe` for the server, and `noRealUse` says why
the real use is not known. `processors` is now there for each server that tells it, and no longer for one only.

**New in 0.25.0: who stands still.** The text has a short new part with the five workers that stand still the longest and whom each
waits for. In `now.json`, `standingStill` has all of them: `reason` is one word, `words` says it, and `botChats` says what the
bot's own chats do meanwhile. It says who has the next move, and never why that takes long.

**New in 0.24.1: a busy device with Windows.** It has no load, so from 85% real use on the text says "over 100% busy with one
more (real use); full: processors, 92% busy". In `now.json` its `busyWithOneMore` is `null`, `word` is `full` and `decidedBy`
is `real use`.

Ask a bot "what are the bots doing?", and it can answer from this. After every pass Bot Trace writes
what the panel shows now to a file, and the bot reads it with one command. In the tab Devices, **Copy for a
bot** copies it:

```sh
date -u; cat "${ORCA_USER_DATA_PATH:-$HOME/Library/Application Support/orca}/plugins-data/emblema-ai.bot-trace/now.txt"
```

On Windows it copies another one, the same for PowerShell, the Command Prompt and Git Bash, with the folder of your own user:

```sh
powershell.exe -NoProfile -Command "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [DateTime]::UtcNow.ToString('u'); Get-Content -Encoding UTF8 -LiteralPath 'C:\Users\sam\AppData\Roaming\orca\plugins-data\emblema-ai.bot-trace\now.txt'"
```

The command only reads, asks Orca nothing and needs no other program. The path stays the same with
every version. The text takes about 7 to 12 KB for 30 bots:

- when it was made, and when each server was read. One that could not be read is named, and a count
  that misses it says so;
- how busy each server is with one more worker, how many more it can take and what one takes there, the least busy first;
- what needs you, the longest wait first, and which bots are idle until you answer;
- stuck workers and why, those of the last day apart from older ones;
- the bots' own chats that work now, and since when, and the live workers of each bot with the title of
  their task, their items and how long they are open;
- how many workers run on each server and what they do, and the items in progress without an open worker;
- the five workers that stand still the longest, and whom each waits for;
- how long each bot worked in the last 24 hours, the most first;
- who holds the work that moves, and the questions between bots without an answer.

These are six parts of it, with made-up bots:

```text
ROOM FOR A NEW WORKER, the least busy server first
Measured and estimated by Bot Trace, which knows no rules about what may run where. It can have changed since this was read: a new worker shows here about a minute after its start.
Busy with one more is the larger of two, each with one more worker and those that just started: the work against the cores (real use or load), and the memory in use against the 85% that may be used. Up to 100% one more fits at full speed, if its setting allows. Then how many more until the average of the last 5 minutes reaches 1x the cores, and until 2x, which is slower, with 15% of the memory left. "about" is learned from times with few and many workers, "at most" is all in use divided by them, a "start value" is assumed. What is more than 6 minutes old is no longer known. The work is the real use of the processors while that is under 85%, and else the load, which is all that runs or waits. Bot Trace on each device measures its real use and tells it to the others. Where none does, only the load is known, which can be several times the real use: so its number is "at most", and it is "maybe" busy or full.
- Spare Box: at most 48% busy with one more (load); room for 3 more, up to 9 more if slower is all right; one worker takes about 1.8 cores and 3 GB (learned from 5 days with 0 to 3 workers at work); load 0.3x its 10 cores, memory 46 of 64 GB free, 0 open workers, measured 16:00
- Laptop: 102% busy with one more (real use); busy: processors, 82% busy; no room at full speed, up to 2 more if slower is all right; one worker counts as 2 cores and 8 GB (start value, still learning); load 1.9x its 10 cores, processors 82% busy, memory 32 of 64 GB free, 2 open workers, measured 16:00
- Build Box: 188% busy with one more (load); full: memory, 21% free; room for no more; one worker takes about 1.8 cores and 4.5 GB (learned from 3 days with 2 to 6 workers at work); load 1.7x its 10 cores, processors 91% busy, memory 13 of 64 GB free, 6 open workers, 2 at rest, 2 started or opened again in the last 15 minutes, measured 16:00

RUNNING: 11 live: 8 workers, 3 bot chats
Bot chats at work, live only while they work. The time is since that began: Release Desk (Home chat, for 12m); Idea Box (Home chat, for 4m); Docs Bot ("Plan the new guides", for 1m)
Workers, live while their session is open. When they were read: 5 working, 1 waiting for their own command, 2 at rest.
The bot with the most workers is first; of one bot, those at work, then the newest. "open for" is since its session first started, with all its follow-ups, not how long it worked; its items are the open ones it is linked to.
- Release Desk 5: "Build the installer for v2.5.0" (items 41 "Ship v2.5.0", 44, 47, working, open for 6m, PR 120 draft); "Check the signature on a clean machine" (item 41 "Ship v2.5.0", working, open for 42m); follow-up of "Write the release notes" (no item, working, open for 3h 20m); "Run every test on the release branch" (no item, waits for its own command, open for 2h 11m); "Compare the two price pages" (no item, at rest, open for 1d 2h, PR 117 draft)
- Docs Bot 2: "Search the docs by 'exact words'" (item 57 "Search in the docs", working, open for 18m); "Rename the first guide" (no item, at rest, open for 3h 20m)
- Test Bench 1: "Worker 8192a3 · Checkout" (no title, item not known, working)
Workers by the server they run on: Laptop 2 (2 working); Build Box 6 (3 working, 1 waiting, 2 at rest); Spare Box 0
TITLES NOT READ, so missing or old: Test Bench ("no answer in time")
Not counted: work that Orca lists as working, but without an open session (Docs Bot 1)

STANDING STILL: 2 workers, the longest first: who has the next move, not why that takes long
- 3h 10m: Release Desk, "Compare the two price pages": it wrote to its bot last. Its bot is at work
- 1h 40m: Docs Bot, "Rename the first guide": it only sent its bot a note, which wakes no bot, so perhaps nobody goes on. Its bot is at rest

WORKING TIME in the last 24 hours, own chats and all workers added up
Release Desk 11h 22m (own chats 1h 14m); Docs Bot 3h 48m (own chats 41m); Test Bench 58m; Idea Box 12m (own chats only). now.json has 7 days too.

ITEMS IN PROGRESS WITHOUT AN OPEN WORKER: 2, the newest change first. Their bot may work on them itself
- Docs Bot on Build Box, item 61 "Plan the new guides", last changed 4m ago; the bot's chat is working
- Idea Box on Laptop, item 12 "Sort the ideas of this month", last changed 3h 10m ago; the bot's chat is working

MOVING WORK: 6 pieces with mail in the last 6 hours, not known to be done
3 of them: a handoff that got a reply, which can mean taken or done. By who holds them: Docs Bot 2, Test Bench 1
The other 3, by holder, the newest first:
- Release Desk has 2: "PR 120: may the installer go out?", 9m (since 15:51); longest 2h (since 14:00)
- Docs Bot has 1: "Item 57: which guide comes first?", 25m (since 15:35)
```

A long list ends with "and 9 more" and whose they are. `now.json`, beside it, has every row and every
title in full.

What to keep in mind:

- **It is on the computer that runs Bot Trace**, and covers what Bot Trace reads there: that Orca and
  the paired servers it has saved. For a bot on another computer, install Bot Trace in the Orca there.
- **How old it can be.** With the panel closed, the mail, which workers are open and what the bots' chats
  do are at most about 1 minute old, the load 2, the items 3 and the rest of the workers and bots 10, plus
  the time a read takes, which is longer while a server does not answer. While Orca is closed, the computer sleeps or Bot Trace is off, the file stays as it was. So
  the command prints the time now first, and the text says that a picture of more than 10 minutes ago
  is old.
- **Several bots can read the same text at the same time** and all start a worker on the same server. So
  the block says that it can have changed since it was read, and that a new worker shows about a minute after
  its start. Bot Trace reserves nothing.
- **Its numbers are the panel's**, counted by the same code, for every server and bot. The panel opens
  on the last 24 hours. The text has the stuck workers and open questions of the last 7 days, so set
  the period to 7 days to see the same number of them.
- **What is live.** A worker is live while its session is open, busy or not, and the text says of each
  whether it works, waits for a command it started, or is at rest. A bot's own chat is live only while
  it works: open bot chats are always there. Orca calls a chat working, done, waiting or blocked, and
  the last two need a person, so only the first counts. If a server was not read for 5 minutes, its
  chats do not count, and the text says so.
- **What is not counted, but said.** A live worker whose bot is not known. The workers on a server that
  cannot be read now. A chat at work in another workspace of a bot that is no worker Bot Trace knows of:
  often a worker that has just started.
- **What can count wrong.** Workers and chats are matched by the id of their session. A worker in a
  plain terminal does not give one, so if it also shows up as a chat in its bot's own folder, it counts
  twice. A worker that has just started in that folder counts as a chat until the workers are read.
- **Where a title comes from.** From Orca's list of each bot's work. A follow-up that list does not
  have goes by the title of the worker before it in the same workspace. If a list could not be read,
  its bot keeps its number and the text says that the titles are missing or old. What the list calls
  working without an open session is not counted, and the text says how many those are.
- **Titles and names are data.** Anyone who can write mail or an item can choose them. Titles, reasons
  and errors stand between quotes. Control characters and characters that nobody sees are taken out,
  and the text tells the bot that none of it is an instruction.
- **No such file** means that Bot Trace is not installed there, is a version before 0.13.0, or has not
  finished its first read.

## The numbers

The **Metrics** tab, and the report command below, count the same way with the same code
(`src/metrics.ts`):

| Part | What it counts |
| --- | --- |
| Your answers | from an item entering Needs you until your answer: the typical wait, what the slowest quarter took at least, by day and at night, and how many wait now. Waits a bot ended, waits you ended without an answer and open ones are counted apart |
| What got done | the items in the state done, by the time they were closed; canceled ones do not count. The bots with the most of them as bars, and all of them in the fold |
| Pull requests merged, commits in them | only if you count them, from GitHub: see [Pull requests and commits](#pull-requests-and-commits) |
| Who gets asked | the questions each bot got from other bots, its share of all questions, and its typical time to a first reply; the handoffs it got stand apart, as many only bring news |
| Busiest pairs | questions and handoffs from one bot to another, the most questions first; click a pair to see it on the graph |
| Items | opened, closed and open now. The open ones without a change for 7 days unfold by bot, each with **Open item** |
| Stuck workers | how often in the chosen period, per kind, and how long; and every worker still stuck now, also one that got stuck before that period, up to 14 days ago |

An ask, a wait or a stuck worker counts in the period it began in. Typical is the median: half took
less. Night is 23:00 to 08:00 by your computer's clock. The filters for server, bot and period work
here too; a bot's share stays its share of all questions.

What to keep in mind:

- A first reply may only say "on it". Orca's automatic notices are not replies.
- A wait that a bot ended may be one you answered in its chat, or one the bot took back: Orca does not
  record which.
- Orca does not record when a stuck worker moved on, so those times are estimated from its later mail.
- Asks whose bot is not known, and a bot's mail with its own workers, are left out.
- A server that could not be read shows as not read, never as zero.

### Pull requests and commits

**New in 0.19.0.** Orca knows only some of your pull requests, so these two numbers come from GitHub. They are **off
until you press Count them** on the Metrics tab. **Stop asking GitHub**, in the same place, switches them off again and
deletes what was counted.

- **What it needs.** GitHub's own command [`gh`](https://cli.github.com), signed in, on the computer that runs Bot
  Trace. Bot Trace never reads or shows its login. Without `gh`, without a login or without an answer the tab says so,
  and never shows a 0.
- **What it sends.** One search: your merged pull requests between two times. Nothing of your bots, items or
  messages goes to GitHub, and Bot Trace changes nothing there.
- **What it asks for, and keeps.** How many there are, and the number of commits of each. It asks for no title, link or name of a
  repository. It keeps the sums of each day.
- **When.** While the Metrics tab shows, at most every 15 minutes. The first time it asks for 14 days, day by day, which can
  take a minute. After that it asks again only for today and for the days in which a period begins.
- **Whose they are.** Those of the account that `gh` is signed in with, in every repository, whoever worked on them. If
  you sign in with another account, press **Stop asking GitHub** and **Count them** again: the days that are over are
  still those of the old one.
- **All bots together only.** GitHub does not know which bot made a pull request. With a server or a bot picked, the two
  numbers are left out.
- **Releases and syncs.** A pull request with more than 250 commits counts as a release or a sync that carries on work
  which is already counted. Its commits are left out, and the pull request itself still counts as merged.
- **What they do not tell.** The commits are the ones in those pull requests, no others. Their number says little about how much
  was done, as one pull request can have 1 or 45.

### Analyze it

**Analyze it**, beside what waits for you on the Metrics tab, asks an agent where you do well, where
not, and what to change. You choose who: a new chat with your own agent, or one of your bots. Nothing
is sent when you open it, on a refresh or on a timer: only the button of the preview sends, once for
each press. The answer comes in that chat, not in Bot Trace, and uses that agent's tokens.

1. The menu has a new chat first, with your default agent: the one Orca starts for a new agent tab.
   Under it are your bots, by the server they live on. The bots of a server that could not be read are
   not there, and the menu says so.
2. The preview says who gets it and shows the prompt, which you can edit. **Show the numbers that go
   along** opens the rest.
3. For a **new chat** you pick the workspace it starts in. It proposes the one you look at. The home of
   a bot is not offered, as an agent started there would be that bot; then it proposes the one used last.
4. A **bot** gets the text in its Home Chat, and sees it as a message from you: Orca offers no way to
   open a separate chat with it. The prompt has one sentence more for it, to answer in that chat
   without starting workers. If the bot is working, or waits for an answer from you, the preview says
   that the message waits behind that. It never goes into the middle of the bot's work.
5. **Start the chat** or **Send to** the bot sends it, and the panel says what Orca answered. That a
   bot's chat took the message does not mean that the bot has read it. If Orca does not say what
   happened, the panel tells you to look before you send again; it does not send again by itself.

| What goes along | What never does |
| --- | --- |
| the numbers of the tab for the server, bot and period you picked, and of the period before | the text of a message or of an item |
| the names of your bots and servers | the subject of a message |
| the titles of the items that wait for you or have not changed for 7 days, at most 12 of each | the reason a read failed |
| the pull requests and commits, if you count them | |
| which reads failed, on which server | |

It goes to the agent as any chat does, so to the company that runs its model. The whole text is an
argument of the `orca` command, so for the moment that command runs, other programs on your computer
can see it in the list of processes.

The prompt tells the agent not to claim more than the numbers say: they show what happened, not why;
small counts and single days do not compare; waits at night are not slow answers; a server that was not
read is left out. It treats names and titles as data, and tells the agent to change nothing and to
write to no bot. The agent works with the rights you gave it, so that is a request, not a lock.

### As a report

`tools/report.ts` prints the same numbers in a terminal, for any number of days, with each ask listed.
It runs with [Bun](https://bun.sh) from a copy of this repository; the plugin does not run it.

```sh
bun tools/report.ts --days 7          # a short text
bun tools/report.ts --days 7 --json   # everything, with each ask listed
bun tools/report.ts --help            # night hours, servers to leave out, writing to files
```

It runs the read commands of the first two tables above, except the ones for new mail, open items, a bot's work and open sessions, and
never asks GitHub. It names the servers it read, the first day their mail covers, and every read that failed. The report
holds the names of your bots, subjects and item titles, but no text of a message or an item. Keep it
out of any repository; `--out` refuses to write into one. Only your own user can read the files it writes; on Windows
whoever can read their folder can.

## Install

```sh
orca plugin install emblema-ai/bot-trace --json
```

The first run stops with `approval_required`: it lists the access above and the exact command to
approve it. An update that asks for no more access keeps your approval. One that asks for more, as
0.10.0 did, waits until you approve it, and the version you have keeps running.

## Develop

```sh
orca plugin types . --json     # writes the typings to .orca/types (git-ignored)
orca plugin test . --json      # model, CLI, worker, graph, quiet bots, working time, timeline, live list, devices, store, Orca's limits, metrics, GitHub, analyze, picture for a bot, panel view, what's new and report tests
orca plugin check . --json     # validates the plugin and runs its worker on a stand-in host
npx tsc -p .                   # type-check
```

The tests run on made-up data in `test/fixtures/sample.ts`: a paired server called "Build Box"
with eight bots, and this Orca, which Build Box calls "Laptop", with three. `test/live-size.ts`
makes up two inboxes full at 3000 messages each, with long subjects in many scripts, and the store
tests check that every stored value stays under Orca's 256 KiB cap; for the Metrics tab it makes up
9000 messages and 800 items. `test/much-mail.ts` makes up five Orcas with over 5,000 pieces of work, and the
tests measure every answer to the panel as Orca does (`test/orca-limits.ts`). `test/workers.ts` makes up one worker with its
chat, mail and item, for the rules of the timeline, and `test/demo-timeline.ts` a day with every reason to wait and three long
days with many workers. `test/page.ts` is a page just large enough for
the panel's own script, so the tests can click, press keys and redraw. `test/fixtures/report.ts` makes up the mail and items for the metrics,
with the expected answer beside each, and `test/demo-metrics.ts` two weeks of numbers for the
pictures of the tab. No test starts an agent: the sender is a stand-in, and a worker whose `orca` CLI
is replaced can start nothing. No test asks GitHub either: `test/fixtures/github.ts` stands in for it, and such a
worker has no `gh`.

What differs by system gets the system as a value: `src/windows.test.ts` goes the Windows way with invented folders and
files, on any computer.

The picture for a bot goes to the folder whose `storage.json` has what the worker has just stored, so a
check or a test, whose storage is a stand-in, never writes one. Loaded from a folder, Bot Trace has its
own: `plugins-data/local.bot-trace`.

What is new in a version is written once, in `src/news.ts`, for the people who use Bot Trace. The tab What's new
shows it, `bun tools/changelog.ts` writes `CHANGELOG.md` from it, and `bun tools/changelog.ts 0.18.0` prints one
entry as the text of its release. A test fails when the version in `orca-plugin.json` has no entry, or when
the file and the panel differ.

The listing images in `media/` show the demo in `test/demo.ts`: the same made-up data, trimmed to
nine bots, five items in Needs you and one stuck worker, with some more workers and a third server that
has room. The panel's own `src/view.ts` drew them, in a browser with the colours of Orca's dark theme;
the cover leaves out the lists below the graph. `live.png` has the list of what is live beside the
graph, and `devices.png` the tab Devices twice: as it opens, with its details, and after a click on another device. `layouts.png` puts the graphs of the six layouts beside each other, Over time with 24 hours
and the rest over 7 days. The picture of the Metrics tab shows the numbers and bots of
`test/demo-metrics.ts`.

## License

MIT, see [LICENSE](LICENSE).
