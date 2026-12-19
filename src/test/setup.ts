import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
// Real translations in every test. The tests read Norwegian, whatever language jsdom reports.
import i18n from '../i18n'

void i18n.changeLanguage('nb')

// React Router's data routers build fetch Requests with jsdom's AbortSignal, which Node's
// own Request (undici) rejects ("Expected signal to be an instance of AbortSignal").
// Tests never need to cancel those requests, so drop a foreign signal.
if (typeof window !== 'undefined' && typeof globalThis.Request === 'function') {
  const NodeRequest = globalThis.Request
  class TestRequest extends NodeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      if (init?.signal) {
        const { signal: _signal, ...rest } = init
        super(input, rest)
      } else {
        super(input, init)
      }
    }
  }
  globalThis.Request = TestRequest as typeof Request
}

// jsdom has no <dialog> modal API. Real browsers set the open attribute on
// showModal() and remove it on close(); the shared Dialog component relies on that.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.show = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}

// jsdom has no PointerEvent. Defaults match a primary mouse pointer.
if (typeof window !== 'undefined' && typeof window.PointerEvent === 'undefined') {
  type PointerInit = MouseEventInit & { pointerId?: number; pointerType?: string; isPrimary?: boolean }
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number
    pointerType: string
    isPrimary: boolean
    constructor(type: string, init: PointerInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 1
      this.pointerType = init.pointerType ?? 'mouse'
      this.isPrimary = init.isPrimary ?? true
    }
  }
  ;(window as unknown as { PointerEvent: typeof PointerEventPolyfill }).PointerEvent = PointerEventPolyfill
}

afterEach(async () => {
  cleanup()
  // A test that switches language must not leave it switched for the next.
  if (typeof localStorage !== 'undefined') localStorage.removeItem('lang')
  await i18n.changeLanguage('nb')
})
