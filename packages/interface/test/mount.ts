import { type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, vi } from 'vitest'

// The in-memory elements React needs for mounting, text changes and delegated clicks.
class Element {
  nodeType = 1
  namespaceURI = 'http://www.w3.org/1999/xhtml'
  tagName: string
  nodeName: string
  ownerDocument = globalThis.document
  clientWidth = 1200
  get options() { return this.children }
  style = { setProperty() {} }
  parentNode?: Element
  children: Element[] = []
  attributes = new Map<string, string>()
  listeners = new Map<string, EventListener>()
  nodeValue = ''

  constructor(name: string) {
    this.nodeName = this.tagName = name.toUpperCase()
  }
  setAttribute(key: string, value: string) { this.attributes.set(key, value) }
  removeAttribute(key: string) { this.attributes.delete(key) }
  addEventListener(key: string, listener: EventListener, capture?: boolean) {
    if (!capture) this.listeners.set(key, listener)
  }
  appendChild(child: Element) {
    child.parentNode = this
    this.children.push(child)
  }
  removeChild(child: Element) { this.children.splice(this.children.indexOf(child), 1) }
  insertBefore(child: Element, before: Element) {
    child.parentNode = this
    this.children.splice(this.children.indexOf(before), 0, child)
  }
  get textContent(): string {
    return this.nodeValue + this.children.map((node) => node.textContent).join('')
  }
  set textContent(value: string) {
    this.children = []
    this.nodeValue = value
  }
  all(): Element[] { return [this, ...this.children.flatMap((child) => child.all())] }
  querySelector() { return null }
  showModal() {}
  focus() {}
}

export function mount(content: ReactNode, hash = '') {
  const document = {
    nodeType: 9,
    addEventListener() {},
    head: new Element('head'),
    createElement: (name: string) => new Element(name),
    createElementNS: (_: string, name: string) => new Element(name),
    createTextNode: (nodeValue: string) => Object.assign(new Element('#text'), { nodeType: 3, nodeValue }),
    querySelector() { return null },
    querySelectorAll() { return [] },
    getElementById() { return null },
    getElementsByTagName() { return [] },
  }

  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', document)
  vi.stubGlobal('HTMLIFrameElement', class {})

  const events = new EventTarget()
  vi.stubGlobal('location', { hash })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callback(0))
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events))

  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal('ResizeObserver', class {
    observe = vi.fn()
    disconnect = vi.fn()
  })

  const container = globalThis.document.createElement('div') as HTMLDivElement & Element
  const root = createRoot(container, {
    onUncaughtError(error) { throw error },
  })
  root.render(content)

  return {
    leave: () => root.unmount(),
    text: () => container.textContent,
    find: (tag: string, text: string) =>
      container.all().find((node) => node.tagName === tag.toUpperCase() && node.textContent === text),
    click(button: string) {
      const target = this.find('button', button) ?? container.all().find((node) =>
        node.tagName === 'BUTTON' && node.attributes.get('aria-label') === button,
      )
      if (!target) throw new Error(`No button named ${button}`)
      const event = Object.assign(new Event('click'), { button: 0 })
      Object.defineProperty(event, 'target', { value: target })
      container.listeners.get('click')!(event)
    },
    go(hash: string) {
      location.hash = hash
      events.dispatchEvent(new Event('hashchange'))
    },
  }
}

afterEach(async () => {
  await new Promise<void>((resolve) => setImmediate(resolve))
  vi.unstubAllGlobals()
})
