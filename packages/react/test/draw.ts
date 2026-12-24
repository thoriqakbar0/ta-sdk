import { createRequire } from 'node:module'
import { createElement, type FunctionComponent } from 'react'

/** Just enough of a browser for React to run components that draw nothing. */
const emptyPage = () => {
  const node = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' }
  const quiet = { addEventListener: () => {}, removeEventListener: () => {} }
  const page = { nodeType: 9, nodeName: '#document', activeElement: null, ...quiet }
  return { ...node, ...quiet, ownerDocument: page, textContent: '' }
}

/**
 * Runs a component as a browser does, so its effects run and it is drawn again when something changes.
 * It must return `null`: a test looks at what its hooks gave.
 */
export const draw = (component: FunctionComponent) => {
  const container = emptyPage()
  const HTMLIFrameElement = class {}
  Object.assign(globalThis, { window: globalThis, document: container.ownerDocument, HTMLIFrameElement })
  // React looks for a browser when it is loaded, so not before there is one.
  const { createRoot } = createRequire(import.meta.url)('react-dom/client') as typeof import('react-dom/client')
  const root = createRoot(container as unknown as Element)
  root.render(createElement(component))
  return { leave: () => root.unmount() }
}
