import { vi } from 'vitest'

/** Supply a real observer target with synthetic geometry in happy-dom. */
export function mockElementWidth() {
  const observers = new Map<Element, ResizeObserverCallback>()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback
      }
      observe(target: Element) {
        observers.set(target, this.callback)
      }
      disconnect() {
        for (const [target, callback] of observers) {
          if (callback === this.callback) observers.delete(target)
        }
      }
    }
  )
  return (target: Element, width: number) => {
    const callback = observers.get(target)
    if (!callback) throw new Error('Expected element to be observed')
    const contentRect = new DOMRect(0, 0, width, 40)
    target.getBoundingClientRect = () => contentRect
    callback([{ target, contentRect } as ResizeObserverEntry], {} as ResizeObserver)
  }
}
