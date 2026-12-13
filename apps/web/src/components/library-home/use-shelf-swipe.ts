import { useRef } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";

import type { LibraryStatus } from "@/utils/media";
import { LIBRARY_STATUSES } from "@/utils/media";

/** Horizontal travel, in px, that changes the shelf. */
const SWIPE_DISTANCE = 48;
/** Movement before a press is read as a swipe instead of a tap. */
const SWIPE_SLOP = 8;
/** Share of the finger's travel the shelf gives past the first or last one, so the drag stays springy. */
const EDGE_GIVE = 0.3;
/** Milliseconds for a released shelf to slide to the next one, or to return where it was. */
const SLIDE = 300;
const SNAP_BACK = 200;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** The slide carries a few pixels past its landing before settling, so the shelf arrives with a soft spring. */
const LAND = "cubic-bezier(0.22, 1.25, 0.36, 1)";

/** The shelf a drag is bringing in: the next one after the current, or the one before it. */
export interface ShelfPeek {
  side: "after" | "before";
  status: LibraryStatus;
}

interface ShelfDrag {
  element: HTMLDivElement;
  from: { x: number; y: number };
  locked: "x" | "y" | null;
  offset: number;
  pointerId: number;
  surface: HTMLDivElement;
  width: number;
}

/** The shelf a swipe lands on: dragging left moves forward, dragging right moves back. */
const swipeTarget = (status: LibraryStatus, dx: number, dy: number) => {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) <= Math.abs(dy)) {
    return null;
  }
  const index = LIBRARY_STATUSES.indexOf(status);
  return LIBRARY_STATUSES[index + (dx < 0 ? 1 : -1)] ?? null;
};

/** The shelf the drag reveals, so the space beside the current one holds its cards, not the page background. */
const peekFor = (status: LibraryStatus, dx: number): ShelfPeek | null => {
  const forward = dx < 0;
  const index = LIBRARY_STATUSES.indexOf(status);
  const neighbor = LIBRARY_STATUSES[index + (forward ? 1 : -1)];
  return neighbor === undefined ? null : { side: forward ? "after" : "before", status: neighbor };
};

const translate = (px: number) => `translate3d(${px}px, 0, 0)`;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Handles for a container whose horizontal drag carries the shelf with the finger, reveals
 * the neighbouring shelf beside it, and settles on release by sliding that shelf in. Vertical
 * drags stay with the page scroll, taps keep their own click, and the release that closes a
 * horizontal drag never presses the card it started on.
 */
export const useShelfSwipe = ({
  enabled,
  shelfRef,
  status,
  onPeek,
  onStatusChange,
}: {
  enabled: boolean;
  /** The shelf that slides; the handles are spread on the page around it, so the empty space below it swipes too. */
  shelfRef: RefObject<HTMLDivElement | null>;
  status: LibraryStatus;
  onPeek: (peek: ShelfPeek | null) => void;
  onStatusChange: (status: LibraryStatus) => void;
}) => {
  const swipe = useRef<ShelfDrag | null>(null);
  const swallowClick = useRef(false);
  const running = useRef<Animation | null>(null);
  const gesture = useRef(0);
  const peeked = useRef<ShelfPeek | null>(null);

  const stop = () => {
    running.current?.cancel();
    running.current = null;
  };

  const showPeek = (next: ShelfPeek | null) => {
    const current = peeked.current;
    if (current?.side === next?.side && current?.status === next?.status) {
      return;
    }
    peeked.current = next;
    onPeek(next);
  };

  const reset = (element: HTMLDivElement) => {
    element.style.transform = "";
  };

  const animateTo = (
    element: HTMLDivElement,
    from: number,
    to: number,
    duration: number,
    easing = EASE,
  ) => {
    stop();
    element.style.transform = from === 0 ? "" : translate(from);
    const animation = element.animate(
      [{ transform: translate(from) }, { transform: translate(to) }],
      { duration, easing, fill: "forwards" },
    );
    running.current = animation;
    return animation.finished.then(
      () => {
        if (running.current !== animation) {
          return;
        }
        running.current = null;
        element.style.transform = to === 0 ? "" : translate(to);
        // A filled animation would keep the shelf pinned and outrank the next drag.
        animation.cancel();
      },
      () => {},
    );
  };

  const snapBack = (drag: ShelfDrag, id: number) => {
    if (drag.offset === 0 || reducedMotion()) {
      reset(drag.element);
      showPeek(null);
      return;
    }
    void animateTo(drag.element, drag.offset, 0, SNAP_BACK).then(() => {
      if (gesture.current === id) {
        showPeek(null);
      }
    });
  };

  // The arriving shelf must be the new one, so the hand-off waits for React to paint it.
  const shelfRendered = (element: HTMLDivElement, next: LibraryStatus) =>
    new Promise<void>((resolve) => {
      let frames = 0;
      const check = () => {
        frames += 1;
        if (element.dataset.status === next || frames > 60) {
          resolve();
          return;
        }
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    });

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    gesture.current += 1;
    stop();
    swallowClick.current = false;
    const element = shelfRef.current;
    if (element === null) {
      swipe.current = null;
      return;
    }
    reset(element);
    // Desktop keeps its own navigation, so the gesture only tracks on the phone layout.
    swipe.current =
      enabled && event.isPrimary
        ? {
            element,
            from: { x: event.clientX, y: event.clientY },
            locked: null,
            offset: 0,
            pointerId: event.pointerId,
            surface: event.currentTarget,
            width: element.getBoundingClientRect().width || window.innerWidth,
          }
        : null;
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = swipe.current;
    if (drag === null || drag.pointerId !== event.pointerId || drag.locked === "y") {
      return;
    }
    const dx = event.clientX - drag.from.x;
    const dy = event.clientY - drag.from.y;
    if (drag.locked === null) {
      if (Math.abs(dx) < SWIPE_SLOP && Math.abs(dy) < SWIPE_SLOP) {
        return;
      }
      if (Math.abs(dx) <= Math.abs(dy)) {
        drag.locked = "y";
        return;
      }
      drag.locked = "x";
      drag.surface.setPointerCapture(event.pointerId);
    }
    showPeek(peekFor(status, dx));
    const index = LIBRARY_STATUSES.indexOf(status);
    const pastEnd = dx < 0 ? index === LIBRARY_STATUSES.length - 1 : index === 0;
    drag.offset = pastEnd ? dx * EDGE_GIVE : dx;
    drag.element.style.transform = translate(drag.offset);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = swipe.current;
    swipe.current = null;
    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - drag.from.x;
    const dy = event.clientY - drag.from.y;
    const next = swipeTarget(status, dx, dy);
    const id = gesture.current;
    if (drag.locked === "x") {
      // A horizontal drag is a shelf gesture, so even a short one must not press a card.
      swallowClick.current = true;
    }
    if (next === null) {
      snapBack(drag, id);
      return;
    }
    if (reducedMotion()) {
      reset(drag.element);
      onStatusChange(next);
      showPeek(null);
      return;
    }
    void (async () => {
      await animateTo(drag.element, drag.offset, dx < 0 ? -drag.width : drag.width, SLIDE, LAND);
      // A new press takes over the shelf, so its own drag decides where it settles.
      if (gesture.current !== id) {
        return;
      }
      onStatusChange(next);
      await shelfRendered(drag.element, next);
      if (gesture.current !== id) {
        return;
      }
      // The shelf that slid in is now the current one at rest, so the same cards stay put.
      reset(drag.element);
      showPeek(null);
    })();
  };

  const onPointerCancel = () => {
    const drag = swipe.current;
    swipe.current = null;
    if (drag !== null) {
      snapBack(drag, gesture.current);
    }
  };

  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!swallowClick.current) {
      return;
    }
    swallowClick.current = false;
    // A press synthesizes a click with a click count; a keyboard activation has none and keeps its own action.
    if (event.detail === 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return { onClickCapture, onPointerCancel, onPointerDown, onPointerMove, onPointerUp };
};
