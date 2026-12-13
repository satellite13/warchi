import type { InputEvent, NavigationManager } from '@ngroznykh/papirus'

// Сдвиг меньше этого — клик (контекстное меню), больше — панорамирование.
// На тачпаде Mac двухпальцевый тап слегка двигает курсор; 3px превращали его в пан
// ещё до того, как жест успевал считаться кликом.
const DRAG_THRESHOLD_PX = 8

// Правая кнопка: удержание со сдвигом панорамирует диаграмму (как в Miro).
// Короткий клик — в том числе двумя пальцами на тачпаде Mac — открывает контекстное меню.
// На macOS `contextmenu` приходит на нажатии, пока кнопка ещё зажата, поэтому раннее
// событие гасим и открываем меню сами на отпускании, если указатель не сдвинулся.
// Mousedown ловится в capture-фазе контейнера (до собственных обработчиков papirus),
// чтобы правая кнопка не запускала drag оверлеев/скроллбаров. Пока указатель над
// canvas, после порога сдвига papirus сам гоняет pan по своим mousemove; вне canvas
// движение ведём сами.
export function installRightButtonPan(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  navigation: NavigationManager
): () => void {
  let armed = false
  let panActive = false
  let panMoved = false
  let startedOnCanvas = false
  let suppressNextContextMenu = false
  let allowContextMenu = false
  let startX = 0
  let startY = 0

  const toInputEvent = (event: MouseEvent): InputEvent => ({
    screenX: event.clientX,
    screenY: event.clientY,
    worldX: 0,
    worldY: 0,
    button: 2,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
    originalEvent: event,
  })

  const isOnCanvas = (target: EventTarget | null): boolean =>
    target === canvas || (target instanceof Node && canvas.contains(target))

  const setPanCursor = (active: boolean): void => {
    const cursor = active ? 'grabbing' : ''
    if (container.style.cursor !== cursor) container.style.cursor = cursor
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor
  }

  const openContextMenu = (clientX: number, clientY: number): void => {
    allowContextMenu = true
    canvas.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX,
        clientY,
        view: window,
      })
    )
    allowContextMenu = false
  }

  const onContainerMouseDown = (event: MouseEvent): void => {
    if (event.button !== 2 || armed || navigation.panning) return
    event.preventDefault()
    event.stopPropagation()
    armed = true
    panActive = false
    panMoved = false
    startedOnCanvas = isOnCanvas(event.target)
    startX = event.clientX
    startY = event.clientY
  }

  const onWindowMouseMove = (event: MouseEvent): void => {
    if (!armed) return
    if (panActive && !navigation.panning) {
      armed = false
      panActive = false
      setPanCursor(false)
      return
    }
    if (
      !panActive &&
      Math.hypot(event.clientX - startX, event.clientY - startY) > DRAG_THRESHOLD_PX
    ) {
      panActive = true
      panMoved = true
      setPanCursor(true)
      // Точка отсчёта — текущая позиция, иначе холст прыгает на величину порога.
      navigation.startPan(toInputEvent(event))
      return
    }
    if (!panActive || isOnCanvas(event.target)) return
    navigation.handleMouseMove(toInputEvent(event))
  }

  const onWindowMouseUp = (event: MouseEvent): void => {
    if (!armed) return
    const openMenu = startedOnCanvas && !panMoved
    const dragged = panMoved
    armed = false
    panMoved = false
    setPanCursor(false)
    if (panActive && navigation.panning) navigation.handleMouseUp(toInputEvent(event))
    panActive = false
    // Свой contextmenu на клике и нативный следом за mouseup не должны открыть меню дважды.
    // После драга нативное меню тоже гасим.
    if (dragged || openMenu) suppressNextContextMenu = true
    if (openMenu) openContextMenu(event.clientX, event.clientY)
  }

  // Canvas: papirus сам гасит нативное меню и рисует своё. HUD-оверлеи вне canvas:
  // нативное меню подавляем всегда.
  const onContextMenu = (event: MouseEvent): void => {
    if (allowContextMenu) return
    if (armed || panMoved || suppressNextContextMenu) {
      event.preventDefault()
      event.stopPropagation()
      suppressNextContextMenu = false
      return
    }
    if (!isOnCanvas(event.target)) event.preventDefault()
  }

  container.addEventListener('mousedown', onContainerMouseDown, true)
  container.addEventListener('contextmenu', onContextMenu, true)
  window.addEventListener('mousemove', onWindowMouseMove)
  window.addEventListener('mouseup', onWindowMouseUp)
  return () => {
    container.removeEventListener('mousedown', onContainerMouseDown, true)
    container.removeEventListener('contextmenu', onContextMenu, true)
    window.removeEventListener('mousemove', onWindowMouseMove)
    window.removeEventListener('mouseup', onWindowMouseUp)
    setPanCursor(false)
  }
}
