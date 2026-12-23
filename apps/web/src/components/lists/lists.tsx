import type { ListSummary } from "@reelory/api/routers/lists";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListVideo } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { Link } from "react-router";

import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { Dialog, DialogContent } from "@/components/arc/dialog/dialog";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { PageIntro } from "@/components/page-intro";
import { useI18n } from "@/i18n/i18n";
import type { Locale } from "@/i18n/locale";
import { translate } from "@/i18n/messages";
import { tmdbImageUrl } from "@/utils/media";
import { orpc } from "@/utils/orpc";

import { ListNameForm } from "./list-name-form";
import type { ListTitle } from "./use-list-titles";
import { listTitleKey, useListTitles } from "./use-list-titles";

import styles from "./lists.module.css";

export const countLabel = (count: number, locale: Locale) =>
  count === 0 ? translate(locale, "count.noTitles") : translate(locale, "count.titles", { count });

const Collage = ({
  preview,
  titles,
}: {
  preview: ListSummary["preview"];
  titles: Map<string, ListTitle | null>;
}) => {
  if (preview.length === 0) {
    return (
      <div aria-hidden="true" className={styles.collageEmpty}>
        <ListVideo size={24} strokeWidth={1.5} />
      </div>
    );
  }

  const posters = Array.from({ length: 4 }, (_, index) => {
    const ref = preview[index];
    return ref === undefined
      ? null
      : tmdbImageUrl(titles.get(listTitleKey(ref))?.posterPath ?? null, "w185");
  });

  return (
    <div aria-hidden="true" className={styles.collage}>
      {posters.map((src, index) => (
        <span className={styles.collageTile} key={index}>
          {src === null ? null : <img alt="" draggable={false} src={src} />}
        </span>
      ))}
    </div>
  );
};

interface ListDrag {
  hintId: string;
  onClickCapture: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLAnchorElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLSpanElement>) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLSpanElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLSpanElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLSpanElement>) => void;
}

const ListCard = ({
  drag,
  list,
  titles,
}: {
  drag: ListDrag;
  list: ListSummary;
  titles: Map<string, ListTitle | null>;
}) => {
  const { locale } = useI18n();

  return (
    <Link
      aria-describedby={drag.hintId}
      className={styles.listCard}
      draggable={false}
      to={`/lists/${list.id}`}
      onClickCapture={drag.onClickCapture}
      onKeyDown={drag.onKeyDown}
    >
      <span
        className={styles.cover}
        onPointerCancel={drag.onPointerCancel}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
      >
        <Collage preview={list.preview} titles={titles} />
      </span>
      <span className={styles.listCardCopy}>
        <span className={styles.listCardName}>{list.name}</span>
        <span className={styles.meta}>{countLabel(list.itemCount, locale)}</span>
      </span>
    </Link>
  );
};

interface DragState {
  from: number;
  listId: string;
  over: number;
  pointerId: number;
  rects: DOMRect[];
  startX: number;
  startY: number;
  x: number;
  y: number;
}

interface PendingDrag {
  index: number;
  pointerId: number;
  startX: number;
  startY: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** A mouse has to move this far before the press becomes a drag instead of a click. */
const DRAG_THRESHOLD_PX = 5;
/** On touch, a still finger starts a reorder after this long; a moving finger scrolls. */
const HOLD_TO_DRAG_MS = 250;
const TOUCH_SCROLL_SLOP_PX = 8;
/** A press that reordered the lists still emits a click; ignore that click for a moment. */
const CLICK_SUPPRESS_MS = 500;

/** The card nearest the pointer, measured from the grid as it was when the drag began. */
const nearestIndex = (rects: DOMRect[], x: number, y: number) => {
  let nearest = 0;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const [index, rect] of rects.entries()) {
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    const distance = dx * dx + dy * dy;
    if (distance < nearestDistance) {
      nearest = index;
      nearestDistance = distance;
    }
  }
  return nearest;
};

const moveId = (ids: string[], from: number, to: number): string[] | null => {
  const moved = ids[from];
  if (moved === undefined || from === to) {
    return null;
  }
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

/**
 * The lists in the order the user sees them, arranged with a pointer or the arrow
 * keys. A press on a cover only becomes a drag once the pointer travels, so a plain
 * tap still opens the list, and on touch a held finger drags while a swipe scrolls.
 */
const ListGrid = ({
  lists,
  onReorder,
  titles,
}: {
  lists: ListSummary[];
  onReorder: (ids: string[]) => void;
  titles: Map<string, ListTitle | null>;
}) => {
  const { t } = useI18n();
  const grid = useRef<HTMLUListElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const pendingRef = useRef<PendingDrag | null>(null);
  const suppressClickUntil = useRef(0);
  const touchMoveGuard = useRef<((event: TouchEvent) => void) | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const hintId = useId();
  const ids = lists.map((list) => list.id);

  const setDragState = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const clearPending = () => {
    const { current } = pendingRef;
    if (current !== null && current.timer !== null) {
      clearTimeout(current.timer);
    }
    pendingRef.current = null;
  };

  const stopTouchGuard = () => {
    if (touchMoveGuard.current !== null) {
      document.removeEventListener("touchmove", touchMoveGuard.current);
      touchMoveGuard.current = null;
    }
  };

  useEffect(
    () => () => {
      const { current } = pendingRef;
      if (current !== null && current.timer !== null) {
        clearTimeout(current.timer);
      }
      stopTouchGuard();
    },
    [],
  );

  const move = (from: number, to: number) => {
    const next = moveId(ids, from, to);
    if (next === null) {
      return;
    }
    const moved = lists[from];
    if (moved !== undefined) {
      setAnnouncement(
        t("lists.movedList", { count: lists.length, name: moved.name, position: to + 1 }),
      );
    }
    onReorder(next);
  };

  const beginDrag = (index: number, pointerId: number, x: number, y: number, touch: boolean) => {
    const list = lists[index];
    const cards = grid.current?.children;
    if (list === undefined || cards === undefined) {
      return;
    }
    const rects = Array.from(cards, (card) => card.getBoundingClientRect());
    setDragState({
      from: index,
      listId: list.id,
      over: index,
      pointerId,
      rects,
      startX: x,
      startY: y,
      x,
      y,
    });
    if (touch) {
      // The finger held still, so the page must not start scrolling under the drag.
      const guard = (event: TouchEvent) => event.preventDefault();
      touchMoveGuard.current = guard;
      document.addEventListener("touchmove", guard, { passive: false });
    }
  };

  const pointerDown = (event: ReactPointerEvent<HTMLSpanElement>, index: number) => {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    if (pendingRef.current !== null || dragRef.current !== null) {
      return;
    }
    const { pointerId } = event;
    const pending: PendingDrag = {
      index,
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      timer: null,
    };
    if (event.pointerType === "mouse") {
      try {
        event.currentTarget.setPointerCapture(pointerId);
      } catch {
        // Without capture the drag still follows the pointer over the cover.
      }
      pendingRef.current = pending;
      return;
    }
    pending.timer = setTimeout(() => {
      const { current } = pendingRef;
      if (current === null || current.pointerId !== pointerId) {
        return;
      }
      pendingRef.current = null;
      beginDrag(current.index, current.pointerId, current.startX, current.startY, true);
    }, HOLD_TO_DRAG_MS);
    pendingRef.current = pending;
  };

  const pointerMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const active = dragRef.current;
    if (active !== null) {
      if (active.pointerId !== event.pointerId) {
        return;
      }
      setDragState({
        ...active,
        over: nearestIndex(active.rects, event.clientX, event.clientY),
        x: event.clientX,
        y: event.clientY,
      });
      return;
    }
    const waiting = pendingRef.current;
    if (waiting === null || waiting.pointerId !== event.pointerId) {
      return;
    }
    const distance = Math.hypot(event.clientX - waiting.startX, event.clientY - waiting.startY);
    if (event.pointerType === "touch") {
      // A finger that moves is scrolling the page; only a held finger reorders.
      if (distance > TOUCH_SCROLL_SLOP_PX) {
        clearPending();
      }
      return;
    }
    if (distance < DRAG_THRESHOLD_PX) {
      return;
    }
    const { index, pointerId } = waiting;
    clearPending();
    beginDrag(index, pointerId, event.clientX, event.clientY, false);
  };

  const pointerUp = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const waiting = pendingRef.current;
    if (waiting !== null && waiting.pointerId === event.pointerId) {
      clearPending();
    }
    const active = dragRef.current;
    if (active === null || active.pointerId !== event.pointerId) {
      return;
    }
    setDragState(null);
    stopTouchGuard();
    suppressClickUntil.current = performance.now() + CLICK_SUPPRESS_MS;
    move(active.from, active.over);
  };

  const pointerCancel = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const waiting = pendingRef.current;
    if (waiting !== null && waiting.pointerId === event.pointerId) {
      clearPending();
    }
    const active = dragRef.current;
    if (active === null || active.pointerId !== event.pointerId) {
      return;
    }
    setDragState(null);
    stopTouchGuard();
    suppressClickUntil.current = performance.now() + CLICK_SUPPRESS_MS;
  };

  const clickCapture = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (performance.now() >= suppressClickUntil.current) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    suppressClickUntil.current = 0;
  };

  // Arrow keys walk the reading order, so a keyboard user reorders without a pointer.
  const reorderWithKeys = (event: ReactKeyboardEvent<HTMLAnchorElement>, index: number) => {
    let step = 0;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      step = -1;
    } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      step = 1;
    }
    if (step === 0) {
      return;
    }
    event.preventDefault();
    move(index, Math.min(ids.length - 1, Math.max(0, index + step)));
  };

  return (
    <>
      <p className="sr-only" id={hintId}>
        {t("lists.reorderListsHint")}
      </p>
      <output aria-live="polite" className="sr-only">
        {announcement}
      </output>
      <ul
        className={styles.listGrid}
        data-reordering={drag === null ? undefined : "true"}
        ref={grid}
      >
        {lists.map((list, index) => {
          const dragging = drag?.listId === list.id;
          const target = drag !== null && drag.over === index && drag.over !== drag.from;
          return (
            <li
              data-dragging={dragging ? "true" : undefined}
              data-target={target ? "true" : undefined}
              key={list.id}
              style={
                {
                  "--stagger-index": Math.min(index, 8),
                  ...(drag !== null && dragging
                    ? {
                        transform: `translate3d(${drag.x - drag.startX}px, ${drag.y - drag.startY}px, 0)`,
                      }
                    : {}),
                } as CSSProperties
              }
            >
              <ListCard
                drag={{
                  hintId,
                  onClickCapture: clickCapture,
                  onKeyDown: (event) => reorderWithKeys(event, index),
                  onPointerCancel: pointerCancel,
                  onPointerDown: (event) => pointerDown(event, index),
                  onPointerMove: pointerMove,
                  onPointerUp: pointerUp,
                }}
                list={list}
                titles={titles}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
};

export const Lists = () => {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [orderError, setOrderError] = useState(false);
  const listsQuery = useQuery(orpc.lists.overview.queryOptions());
  const lists: ListSummary[] = listsQuery.data ?? [];
  const titles = useListTitles(lists.flatMap((list) => list.preview));
  const reorderLists = useMutation(orpc.lists.reorderLists.mutationOptions());
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const queuedOrder = useRef<string[] | null>(null);

  // The new order shows at once. Saves run one after another and send only the
  // latest order, so quick arrow presses cannot race or get dropped.
  const reorderOverview = (ids: string[]) => {
    const { queryKey } = orpc.lists.overview.queryOptions();
    const current = queryClient.getQueryData(queryKey);
    if (current === undefined) {
      return;
    }
    setOrderError(false);
    const byId = new Map(current.map((list) => [list.id, list]));
    queryClient.setQueryData(
      queryKey,
      ids.flatMap((id) => {
        const list = byId.get(id);
        return list === undefined ? [] : [list];
      }),
    );
    queuedOrder.current = ids;
    saveQueue.current = saveQueue.current.then(async () => {
      const next = queuedOrder.current;
      if (next === null) {
        return;
      }
      queuedOrder.current = null;
      try {
        await reorderLists.mutateAsync({ ids: next });
      } catch {
        setOrderError(true);
      }
      if (queuedOrder.current === null) {
        // A failed save leaves the server's order in place, so read it back.
        await queryClient.invalidateQueries({ queryKey });
      }
    });
  };

  const header = (
    <header className={styles.pageHeader}>
      <PageIntro description={t("lists.description")} title={t("lists.title")} />
      <Button type="button" onClick={() => setCreateOpen(true)}>
        {t("lists.new")}
      </Button>
    </header>
  );

  let body: ReactNode;
  if (listsQuery.isError) {
    body = (
      <Alert title={t("lists.loadError")} tone="danger">
        <Button type="button" variant="secondary" onClick={() => listsQuery.refetch()}>
          {t("common.tryAgain")}
        </Button>
      </Alert>
    );
  } else if (listsQuery.isPending) {
    body = <Skeleton label={t("lists.loading")} lines={6} />;
  } else if (lists.length === 0) {
    body = (
      <EmptyState
        description={t("lists.emptyDescription")}
        icon={<ListVideo aria-hidden="true" size={20} />}
        title={t("lists.emptyTitle")}
      />
    );
  } else {
    body = (
      <>
        {lists.length > 1 ? <p className={styles.note}>{t("lists.reorderListsNote")}</p> : null}
        <ListGrid lists={lists} titles={titles} onReorder={reorderOverview} />
        {orderError ? (
          <p className={styles.formError} role="alert">
            {t("lists.reorderListsError")}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <div className={styles.page}>
      {header}
      {body}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          closeLabel={t("arc.dialog.close")}
          description={t("lists.createDescription")}
          title={t("lists.createTitle")}
        >
          <ListNameForm
            onCreated={() => {
              setCreateOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
};
