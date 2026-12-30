// A page just large enough for the panel's own script (src/panel.ts): what it draws can be found, clicked and
// focused, Orca answers with the made-up bots of demo.ts, and the clock stands still. A test looks at what the script
// does with a click, a key, a redraw and what it stored; how a page looks only a browser can tell.
import { packer } from '../src/pieces'
import type { ListAnswer } from '../src/protocol'
import { timelineData } from '../src/timeline'
import { DEMO_NOW } from './demo'
import { madeTimeline } from './demo-timeline'

type Listener = (event: never) => void
/** The real one, for the test: the script gets one of the page. */
const soon = setTimeout
/** One element of what was drawn. Only the tags count: a test reads texts in the HTML. */
class El {
  parent: El | null = null
  style: Record<string, string> = {}
  constructor(
    readonly page: Page,
    readonly tagName: string,
    readonly attrs: Map<string, string>
  ) {}
  get attributes() {
    return [...this.attrs].map(([name, value]) => ({ name, value }))
  }
  get dataset(): Record<string, string | undefined> {
    return Object.fromEntries([...this.attrs].filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), v]))
  }
  matches(selector: string): boolean {
    return selector.split(/,(?![^[]*\])/).some((one) => {
      const parts = one.trim().match(/(?:\[[^\]]*\]|[^\s[])+/g) ?? []
      const fits = (el: El, part: string) =>
        (part.match(/\[[^\]]*\]|[.:]?[\w-]+/g) ?? []).every((p) => {
          if (p.startsWith('[')) {
            const [, name, value] = /^\[([\w-]+)(?:="(.*)")?\]$/.exec(p)!
            return el.attrs.has(name) && (value === undefined || el.attrs.get(name) === value)
          }
          if (p.startsWith('.')) return (el.attrs.get('class') ?? '').split(' ').includes(p.slice(1))
          return !p.startsWith(':') && el.tagName === p.toUpperCase()
        })
      if (!fits(this, parts.at(-1)!)) return false
      let up = this.parent
      for (const part of parts.slice(0, -1).reverse()) {
        while (up && !fits(up, part)) up = up.parent
        if (!up) return false
        up = up.parent
      }
      return true
    })
  }
  closest(selector: string): El | null {
    for (let el: El | null = this; el; el = el.parent) if (el.matches(selector)) return el
    return null
  }
  getBoundingClientRect = () => ({ width: 0, top: 0 })
  focus(how?: { preventScroll?: boolean }) {
    this.page.document.activeElement = this
    if (!how?.preventScroll) this.page.moved++
  }
  scrollIntoView() {
    this.page.moved++
  }
}

const unescape = (text: string) => text.replace(/&(amp|lt|gt|quot|#39);/g, (_, c: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[c]!)
const EMPTY = new Set(['INPUT', 'BR', 'IMG'])

export class Page {
  elements: El[] = []
  html = ''
  draws = 0
  /** How often the script moved the page, or let the focus move it. */
  moved = 0
  now: number
  /** The panel's width; 0 while Orca hides it. */
  width = 400
  stored: Record<string, unknown>
  /** The periods the Timeline asked for. */
  asked: number[] = []
  private listeners = new Map<string, Listener[]>()
  private events = new Map<string, Listener[]>()
  private timers: (() => void)[] = []
  readonly root = this.makeRoot()
  readonly document = {
    activeElement: null as unknown,
    visibilityState: 'visible',
    documentElement: { clientWidth: 400 },
    head: { appendChild: () => undefined },
    body: { appendChild: () => undefined },
    createElement: (tag: string) => (tag === 'div' ? this.root : { textContent: '' }),
    addEventListener: (name: string, fn: Listener) => this.listen(`document ${name}`, fn)
  }

  constructor(answer: ListAnswer, now: number, ui: unknown) {
    this.now = now
    this.stored = ui === undefined ? {} : { ui }
    const { pack } = packer()
    const list = () => ({ ...answer, snapshot: answer.snapshot && pack(answer.snapshot) })
    const day = ({ hours }: { hours: number }) => (this.asked.push(hours), pack(timelineData(madeTimeline(), hours, DEMO_NOW)))
    const answers: Record<string, (input: never) => unknown> = { 'timeline.get': day, 'trace.list': list, 'trace.refresh': list, 'trace.detail': () => null, 'panel.seen': () => ({ open: true }) }
    Object.assign(globalThis, {
      document: this.document,
      window: { innerWidth: 400, addEventListener: () => undefined, matchMedia: () => ({ matches: true }) },
      HTMLTextAreaElement: class {},
      CSS: { escape: (text: string) => text },
      ResizeObserver: undefined,
      setInterval: () => 0,
      clearTimeout: () => undefined,
      setTimeout: (fn: () => void) => this.timers.push(fn),
      orca: {
        storage: { get: async (key: string) => this.stored[key] ?? null, set: async (key: string, value: unknown) => void (this.stored[key] = JSON.parse(JSON.stringify(value))) },
        plugin: {
          request: async (name: string, input: never) => {
            if (!answers[name]) throw new Error(`${name} is not there`)
            return answers[name](input)
          },
          on: (name: string, fn: Listener) => this.events.set(name, [...(this.events.get(name) ?? []), fn])
        }
      }
    })
    Date.now = () => this.now
  }

  private listen(name: string, fn: Listener): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), fn])
  }

  /** The element the script draws into. */
  private makeRoot() {
    const page = this
    return {
      contains: (el: unknown) => page.elements.includes(el as El),
      getBoundingClientRect: () => ({ width: page.width, top: 0 }),
      querySelectorAll: (selector: string) => page.elements.filter((el) => el.matches(selector)),
      querySelector: (selector: string) => page.elements.find((el) => el.matches(selector)) ?? null,
      addEventListener: (name: string, fn: Listener) => page.listen(name, fn),
      set innerHTML(html: string) {
        page.draw(html)
      }
    }
  }

  private draw(html: string): void {
    this.html = html
    this.draws++
    this.elements = []
    // What had the focus is gone with the old page.
    this.document.activeElement = this.document.body
    let open = null as El | null
    for (const [, end, tag, attrs, alone] of html.matchAll(/<(\/?)([a-z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*(\/?)>/gi)) {
      if (end) {
        open = open?.parent ?? null
        continue
      }
      const el = new El(this, tag.toUpperCase(), new Map([...attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((m) => [m[1], unescape(m[2] ?? '')])))
      el.parent = open
      this.elements.push(el)
      if (!alone && !EMPTY.has(el.tagName)) open = el
    }
  }

  /** What was asked for and answered since, and the timers that waited, are done. */
  async settle(): Promise<void> {
    await new Promise((done) => soon(done, 5))
    for (const fn of this.timers.splice(0)) fn()
    await new Promise((done) => soon(done, 1))
  }

  find(selector: string): El {
    const el = this.root.querySelector(selector)
    if (!el) throw new Error(`${selector} is not on the page`)
    return el
  }

  get focused(): El {
    return this.document.activeElement as El
  }

  private fire(name: string, event: object): void {
    for (const fn of this.listeners.get(name) ?? []) fn(event as never)
  }

  async click(selector: string): Promise<void> {
    const target = this.find(selector)
    target.focus()
    this.fire('click', { target, detail: 1 })
    await this.settle()
  }

  /** A key on what has the focus. A button answers Enter with a click by itself, as in a browser. */
  async press(key: string): Promise<void> {
    const target = this.focused
    let taken = false
    this.fire('keydown', { target, key, preventDefault: () => (taken = true) })
    if (key === 'Enter' && !taken && target.tagName === 'BUTTON') this.fire('click', { target, detail: 0 })
    await this.settle()
  }

  /** Another choice in a menu, or a tick. */
  async change(selector: string, to: string | boolean): Promise<void> {
    const target = this.find(selector)
    this.fire('change', { target: Object.assign(target, typeof to === 'string' ? { value: to } : { checked: to }) })
    await this.settle()
  }

  /** What the worker tells the panel after each pass, some time later: the panel draws itself anew. */
  async pass(minutes: number): Promise<void> {
    this.now += minutes * 60_000
    for (const fn of this.events.get('trace.updated') ?? []) (fn as (e: object) => void)({ generatedAt: this.now, changed: false })
    await this.settle()
  }

  /** Orca hides the panel or shows it again, or its whole window. */
  async show(of: { panel?: boolean; window?: boolean }): Promise<void> {
    if (of.panel !== undefined) this.width = of.panel ? 400 : 0
    if (of.window !== undefined) this.document.visibilityState = of.window ? 'visible' : 'hidden'
    this.fire('document visibilitychange', {})
    await this.settle()
  }
}

let opened = 0
/** The panel as it opens with what it had stored: a script of its own each time, as after a restart. */
export async function openPanel(answer: ListAnswer, now: number, ui?: unknown, how: { panel?: boolean; window?: boolean } = {}): Promise<Page> {
  const page = new Page(answer, now, ui)
  if (how.panel === false) page.width = 0
  if (how.window === false) page.document.visibilityState = 'hidden'
  await import(`../src/panel?${++opened}`)
  await page.settle()
  return page
}
