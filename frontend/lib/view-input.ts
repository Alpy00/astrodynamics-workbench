// Shared pointer, wheel and pinch handling for every interactive view.

export interface ViewActions {
  /** Pixels dragged. */
  turn?: (dx: number, dy: number) => void;
  move?: (dx: number, dy: number) => void;
  /** Factor above 1 zooms in. The point under the cursor should stay where it is. */
  zoom?: (factor: number, x: number, y: number) => void;
  /** A press without a drag. */
  press?: (x: number, y: number) => void;
}

// A wheel gesture belongs to whatever was under the cursor when it began. Scrolling the page past a view
// therefore keeps scrolling, and a gesture that starts on the view zooms without moving the page.
let gestureOwner: EventTarget | null = null;
let gestureTime = 0;
let watching = false;
function watchWheel() {
  if (watching) return;
  watching = true;
  window.addEventListener("wheel", (event) => {
    if (event.timeStamp - gestureTime > 240) gestureOwner = event.target;
    gestureTime = event.timeStamp;
  }, { capture: true, passive: true });
}

/** Attach the controls to a canvas. Returns the clean-up function. */
export function attachView(element: HTMLElement, actions: ViewActions): () => void {
  watchWheel();
  const pointers = new Map<number, { x: number; y: number }>();
  let travelled = 0;
  let sliding = false;
  const local = (event: { clientX: number; clientY: number }) => {
    const box = element.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top] as const;
  };
  const wheel = (event: WheelEvent) => {
    if (gestureOwner !== element && !event.ctrlKey && !element.closest("[data-expanded]")) return;
    if (!actions.zoom) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? 300 : 1);
    // Trackpad pinches arrive as small wheel steps with the control key set.
    const factor = Math.exp(-Math.max(-160, Math.min(160, pixels)) * (event.ctrlKey ? 0.011 : 0.0022));
    actions.zoom(factor, ...local(event));
  };
  const down = (event: PointerEvent) => {
    if (event.button > 2) return;
    if (!pointers.size) travelled = 0;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    sliding = event.button !== 0 || event.shiftKey;
    element.setPointerCapture(event.pointerId);
    element.dataset.dragging = sliding ? "move" : "turn";
  };
  const drag = (event: PointerEvent) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    const [dx, dy] = [event.clientX - last.x, event.clientY - last.y];
    travelled += Math.hypot(dx, dy);
    if (pointers.size === 1) {
      if (sliding || !actions.turn) actions.move?.(dx, dy);
      else actions.turn(dx, dy);
    } else {
      const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(last.x - other.x, last.y - other.y), after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
        const [x, y] = local({ clientX: (event.clientX + other.x) / 2, clientY: (event.clientY + other.y) / 2 });
        if (before > 8) actions.zoom?.(after / before, x, y);
        actions.move?.(dx / 2, dy / 2);
      }
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  const up = (event: PointerEvent) => {
    const known = pointers.delete(event.pointerId);
    if (!pointers.size) delete element.dataset.dragging;
    if (known && event.type === "pointerup" && travelled < 5 && !sliding) actions.press?.(...local(event));
  };
  const menu = (event: Event) => event.preventDefault();
  element.addEventListener("wheel", wheel, { passive: false });
  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", drag);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
  element.addEventListener("contextmenu", menu);
  return () => {
    element.removeEventListener("wheel", wheel);
    element.removeEventListener("pointerdown", down);
    element.removeEventListener("pointermove", drag);
    element.removeEventListener("pointerup", up);
    element.removeEventListener("pointercancel", up);
    element.removeEventListener("contextmenu", menu);
  };
}
