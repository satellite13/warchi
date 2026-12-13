import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installRightButtonPan } from './rightButtonPan'
import type { InputEvent, NavigationManager } from '@ngroznykh/papirus'

function createNavigationMock() {
  const nav = {
    panning: false,
    lastInput: null as InputEvent | null,
    startPan: undefined as unknown as (event: InputEvent) => void,
    handleMouseMove: vi.fn(),
    handleMouseUp: vi.fn(),
  }
  nav.startPan = vi.fn((event: InputEvent) => {
    nav.lastInput = event
    nav.panning = true
  })
  nav.handleMouseUp.mockImplementation(() => {
    nav.panning = false
  })
  return nav
}

type NavMock = ReturnType<typeof createNavigationMock>

describe('installRightButtonPan', () => {
  let container: HTMLElement
  let canvas: HTMLElement
  let navigation: NavMock
  let cleanup: (() => void) | null

  const fireMouseDown = (target: HTMLElement): MouseEvent => {
    const event = new MouseEvent('mousedown', {
      button: 2,
      clientX: 100,
      clientY: 100,
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(event, 'target', { value: target })
    target.dispatchEvent(event)
    return event
  }

  const fireMouseMove = (clientX: number, clientY: number, target: HTMLElement): MouseEvent => {
    const event = new MouseEvent('mousemove', {
      clientX,
      clientY,
      bubbles: true,
    })
    Object.defineProperty(event, 'target', { value: target })
    window.dispatchEvent(event)
    return event
  }

  const fireMouseUp = (target: HTMLElement, clientX = 100, clientY = 100): MouseEvent => {
    const event = new MouseEvent('mouseup', {
      button: 2,
      clientX,
      clientY,
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(event, 'target', { value: target })
    window.dispatchEvent(event)
    return event
  }

  const fireContextMenu = (target: HTMLElement): MouseEvent => {
    const event = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true })
    Object.defineProperty(event, 'target', { value: target })
    container.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    document.body.innerHTML = ''
    container = document.createElement('div')
    canvas = document.createElement('canvas')
    container.appendChild(canvas)
    document.body.appendChild(container)
    navigation = createNavigationMock()
    cleanup = installRightButtonPan(container, canvas, navigation as unknown as NavigationManager)
  })

  afterEach(() => {
    cleanup?.()
    cleanup = null
  })

  it('does not start pan on right mousedown', () => {
    const event = fireMouseDown(canvas)

    expect(event.defaultPrevented).toBe(true)
    expect(navigation.startPan).not.toHaveBeenCalled()
    expect(canvas.style.cursor).toBe('')
  })

  it('starts pan only after the pointer moves past the click slop, using viewport coordinates', () => {
    fireMouseDown(canvas)
    fireMouseMove(104, 100, canvas)

    expect(navigation.startPan).not.toHaveBeenCalled()

    fireMouseMove(120, 108, canvas)

    expect(navigation.startPan).toHaveBeenCalledTimes(1)
    expect(navigation.lastInput?.screenX).toBe(120)
    expect(navigation.lastInput?.screenY).toBe(108)
    expect(navigation.lastInput?.button).toBe(2)
    expect(canvas.style.cursor).toBe('grabbing')
    // Над canvas сдвиг после порога ведёт сам papirus.
    expect(navigation.handleMouseMove).not.toHaveBeenCalled()
  })

  it('pans off-canvas movement while right button is held', () => {
    fireMouseDown(canvas)
    fireMouseMove(120, 100, document.body)
    expect(navigation.startPan).toHaveBeenCalledTimes(1)

    fireMouseMove(160, 100, document.body)
    expect(navigation.handleMouseMove).toHaveBeenCalledTimes(1)
  })

  it('suppresses context menu after a right-button drag', () => {
    const opened: MouseEvent[] = []
    canvas.addEventListener('contextmenu', event => opened.push(event))

    fireMouseDown(canvas)
    fireMouseMove(120, 100, canvas)
    fireMouseUp(canvas, 120, 100)

    expect(opened).toHaveLength(0)
    const menuEvent = fireContextMenu(canvas)
    expect(menuEvent.defaultPrevented).toBe(true)
  })

  it('opens context menu on right click without movement', () => {
    const opened: MouseEvent[] = []
    canvas.addEventListener('contextmenu', event => opened.push(event))

    fireMouseDown(canvas)
    fireMouseMove(101, 100, canvas)
    fireMouseUp(canvas, 101, 100)

    expect(navigation.startPan).not.toHaveBeenCalled()
    expect(opened).toHaveLength(1)
    expect(opened[0]?.button).toBe(2)
    expect(opened[0]?.clientX).toBe(101)
    expect(opened[0]?.defaultPrevented).toBe(false)
  })

  it('opens the menu for a mac two-finger click whose contextmenu arrives before mouseup', () => {
    const opened: MouseEvent[] = []
    canvas.addEventListener('contextmenu', event => opened.push(event))

    fireMouseDown(canvas)
    const early = fireContextMenu(canvas)
    expect(early.defaultPrevented).toBe(true)
    expect(opened).toHaveLength(0)
    expect(navigation.startPan).not.toHaveBeenCalled()

    fireMouseUp(canvas, 100, 100)

    expect(opened).toHaveLength(1)
    expect(opened[0]?.button).toBe(2)
    expect(opened[0]?.defaultPrevented).toBe(false)

    const trailing = fireContextMenu(canvas)
    expect(trailing.defaultPrevented).toBe(true)
    expect(opened).toHaveLength(1)
  })

  it('suppresses native context menu on HUD overlays outside canvas', () => {
    const hud = document.createElement('div')
    container.appendChild(hud)
    const opened: MouseEvent[] = []
    canvas.addEventListener('contextmenu', event => opened.push(event))

    fireMouseDown(hud)
    fireMouseUp(hud)

    expect(opened).toHaveLength(0)
    const menuEvent = fireContextMenu(hud)
    expect(menuEvent.defaultPrevented).toBe(true)
  })

  it('stops panning when pan ends mid-drag', () => {
    fireMouseDown(canvas)
    fireMouseMove(130, 100, document.body)
    fireMouseMove(140, 100, document.body)
    expect(navigation.handleMouseMove).toHaveBeenCalledTimes(1)

    navigation.panning = false
    fireMouseMove(150, 100, document.body)
    expect(navigation.handleMouseMove).toHaveBeenCalledTimes(1)
  })

  it('uninstall removes listeners', () => {
    cleanup?.()
    cleanup = null

    fireMouseDown(canvas)
    fireMouseMove(130, 100, canvas)
    expect(navigation.startPan).not.toHaveBeenCalled()
  })
})
