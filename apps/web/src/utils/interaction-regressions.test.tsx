import { expect, test } from "bun:test";

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { assert, asyncProperty, integer, string } from "fast-check";
import { Window } from "happy-dom";
import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

import type { ShelfPeek } from "../components/library-home/use-shelf-swipe";
import { useShelfSwipe } from "../components/library-home/use-shelf-swipe";
import { MethodPicker } from "../components/title-page/method-picker";
import { WatchDateField } from "../components/title-page/watch-date-field";
import { I18nProvider } from "../i18n/i18n";
import type { LibraryStatus } from "./media";
import { useTmdbSearchInput } from "./use-tmdb-search-input";

const SearchForm = ({ request }: { request: (query: string) => string }) => {
  const { fieldProps, onSubmit, query } = useTmdbSearchInput();
  const { onValueChange, ...inputProps } = fieldProps;
  useQuery({
    enabled: query !== "",
    notifyOnChangeProps: [],
    queryFn: () => request(query),
    queryKey: ["tmdb", query],
  });
  return (
    <form onSubmit={onSubmit}>
      <input
        aria-label="Search"
        {...inputProps}
        onInput={(event) => onValueChange(event.currentTarget.value)}
      />
    </form>
  );
};

const ShelfSwipeHarness = ({ enabled = true }: { enabled?: boolean }) => {
  const [status, setStatus] = useState<LibraryStatus>("want");
  const [peek, setPeek] = useState<ShelfPeek | null>(null);
  const [clicks, setClicks] = useState(0);
  const shelf = useRef<HTMLDivElement>(null);
  const swipe = useShelfSwipe({
    enabled,
    onPeek: setPeek,
    onStatusChange: setStatus,
    shelfRef: shelf,
    status,
  });

  return (
    <div data-shelf ref={shelf} {...swipe}>
      <button data-card type="button" onClick={() => setClicks((count) => count + 1)}>
        Card
      </button>
      <output data-clicks>{clicks}</output>
      <output data-peek>{peek === null ? "none" : `${peek.side}:${peek.status}`}</output>
      <output data-status>{status}</output>
    </div>
  );
};

const withWindow = async (run: (window: Window) => Promise<void>) => {
  const window = new Window();
  const globals = {
    IS_REACT_ACT_ENVIRONMENT: true,
    MutationObserver: window.MutationObserver,
    ResizeObserver: window.ResizeObserver,
    SVGElement: window.SVGElement,
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    document: window.document,
    getComputedStyle: window.getComputedStyle.bind(window),
    matchMedia: window.matchMedia.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    window,
  };
  const previous = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  Object.assign(globalThis, globals);
  try {
    await run(window);
  } finally {
    await window.happyDOM.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  }
};

test("does not search while typing and submits each distinct query once", async () => {
  await withWindow(async (window) => {
    await assert(
      asyncProperty(
        string({ maxLength: 15, minLength: 1, unit: "grapheme-ascii" }),
        async (term) => {
          const queries: string[] = [];
          const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
          const container = window.document.createElement("div");
          const root = createRoot(container as unknown as HTMLElement);
          await act(() =>
            root.render(
              <QueryClientProvider client={client}>
                <SearchForm
                  request={(query) => {
                    queries.push(query);
                    return query;
                  }}
                />
              </QueryClientProvider>,
            ),
          );
          // The React root is detached; events still bubble to its containing element.
          const form = container.querySelector("form");
          const input = container.querySelector("input");
          if (!form || !input) {
            throw new Error("Search form did not mount");
          }
          const type = (value: string) =>
            act(() => {
              input.value = value;
              input.dispatchEvent(new window.Event("input", { bubbles: true }));
            });
          const submit = () =>
            act(() => {
              form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
            });
          const query = `title-${term.trimEnd()}`;
          try {
            await type(` ${query} `);
            await act(async () => {
              await Bun.sleep(325);
            });
            expect(queries).toEqual([]);
            await submit();
            await submit();
            expect(queries).toEqual([query]);
            await type(`${query} sequel`);
            expect(queries).toEqual([query]);
            await submit();
            expect(queries).toEqual([query, `${query} sequel`]);
          } finally {
            await act(() => root.unmount());
            client.clear();
          }
        },
      ),
      { numRuns: 6 },
    );
  });
});

test("Escape reaches the dialog only after the watch calendar closes", async () => {
  await withWindow(async (window) => {
    await assert(
      asyncProperty(integer({ max: 28, min: 1 }), async (day) => {
        const container = window.document.createElement("div");
        window.document.body.append(container);
        const root = createRoot(container as unknown as HTMLElement);
        const router = createMemoryRouter([
          {
            element: (
              <I18nProvider locale="en">
                <WatchDateField
                  label="Watch date"
                  placeholder="Choose a day"
                  value={new Date(2026, 10, day)}
                  onChange={() => {}}
                />
              </I18nProvider>
            ),
            path: "/",
          },
        ]);
        let dialogEscapes = 0;
        // The dialog receives Escape on document capture, before React's handlers.
        const onDialogKey = (event: { key: string }) => {
          if (event.key === "Escape") {
            dialogEscapes += 1;
          }
        };
        window.document.addEventListener("keydown", onDialogKey, true);
        try {
          await act(() => root.render(<RouterProvider router={router} />));
          const trigger = container.querySelector("button[aria-expanded]");
          if (!trigger) {
            throw new Error("Watch date did not mount");
          }
          await act(() => {
            trigger.click();
          });
          expect(trigger.getAttribute("aria-expanded")).toBe("true");
          const escape = () =>
            act(() => {
              trigger.dispatchEvent(
                new window.KeyboardEvent("keydown", {
                  bubbles: true,
                  cancelable: true,
                  key: "Escape",
                }),
              );
            });
          await escape();
          expect(dialogEscapes).toBe(0);
          expect(trigger.getAttribute("aria-expanded")).toBe("false");
          await escape();
          expect(dialogEscapes).toBe(1);
        } finally {
          window.document.removeEventListener("keydown", onDialogKey, true);
          await act(() => root.unmount());
          router.dispose();
          container.remove();
        }
      }),
      { numRuns: 10 },
    );
  });
});

test("a horizontal drag moves the shelf while taps and vertical drags leave it", async () => {
  await withWindow(async (window) => {
    const media = window.matchMedia.bind(window);
    // The slide itself is visual; reduced motion keeps this test on the shared gesture rules.
    window.matchMedia = (query: string) =>
      query === "(prefers-reduced-motion: reduce)"
        ? ({ matches: true } as MediaQueryList)
        : media(query);
    const container = window.document.createElement("div");
    window.document.body.append(container);
    const root = createRoot(container as unknown as HTMLElement);
    try {
      await act(() => root.render(<ShelfSwipeHarness />));
      const surface = container.querySelector("[data-shelf]");
      const card = container.querySelector("[data-card]");
      if (!surface || !card) {
        throw new Error("Shelf swipe did not mount");
      }
      const status = () => container.querySelector("[data-status]")?.textContent;
      const clicks = () => container.querySelector("[data-clicks]")?.textContent;
      const peek = () => container.querySelector("[data-peek]")?.textContent;
      const offset = () =>
        Number.parseFloat(surface.style.transform.match(/\((-?[\d.]+)px/)?.[1] ?? "0");
      const pointer = async (type: string, x: number, y: number) => {
        await act(() => {
          surface.dispatchEvent(
            new window.PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: y,
              isPrimary: true,
              pointerId: 1,
            }),
          );
        });
      };
      const gesture = async (from: [number, number], to: [number, number]) => {
        await pointer("pointerdown", ...from);
        await pointer("pointermove", ...to);
        await pointer("pointerup", ...to);
      };
      const click = (detail = 1) =>
        act(() => {
          card.dispatchEvent(
            new window.MouseEvent("click", { bubbles: true, cancelable: true, detail }),
          );
        });

      // The shelf travels with the finger, then the resting shelf gives no more room back.
      await pointer("pointerdown", 300, 200);
      await pointer("pointermove", 220, 200);
      expect(offset()).toBe(-80);
      expect(peek()).toBe("after:watching");
      await pointer("pointerup", 220, 200);
      expect(status()).toBe("watching");
      expect(offset()).toBe(0);
      expect(peek()).toBe("none");

      await gesture([150, 200], [300, 190]);
      expect(status()).toBe("want");

      // Past the first shelf the finger still moves it, but less than it travels.
      await pointer("pointerdown", 200, 200);
      await pointer("pointermove", 320, 200);
      expect(offset()).toBeGreaterThan(0);
      expect(offset()).toBeLessThan(120);
      expect(peek()).toBe("none");
      await pointer("pointerup", 320, 200);
      expect(status()).toBe("want");
      expect(offset()).toBe(0);
      expect(peek()).toBe("none");
      await click();

      // A long vertical drag is a scroll, not a shelf change, and its press is a tap.
      await gesture([300, 200], [306, 60]);
      expect(status()).toBe("want");
      expect(offset()).toBe(0);
      await click();
      expect(clicks()).toBe("1");

      // Short horizontal travel keeps the shelf, and its release still leaves the card alone.
      await pointer("pointerdown", 300, 200);
      await pointer("pointermove", 260, 200);
      expect(peek()).toBe("after:watching");
      await pointer("pointerup", 260, 200);
      expect(status()).toBe("want");
      expect(offset()).toBe(0);
      expect(peek()).toBe("none");
      await click();
      expect(clicks()).toBe("1");

      await gesture([300, 200], [150, 200]);
      expect(status()).toBe("watching");
      // The release that closed the swipe must not also press the card it started on.
      await click();
      expect(clicks()).toBe("1");
      await click();
      expect(clicks()).toBe("2");

      // A keyboard activation right after a swipe keeps its own action.
      await gesture([300, 200], [150, 200]);
      expect(status()).toBe("watched");
      await click(0);
      expect(clicks()).toBe("3");

      await gesture([150, 200], [300, 200]);
      await gesture([300, 200], [150, 200]);
      expect(status()).toBe("watched");

      // Nothing sits past the last shelf either, so a left drag only stretches it.
      await pointer("pointerdown", 300, 200);
      await pointer("pointermove", 180, 200);
      expect(offset()).toBeLessThan(0);
      expect(offset()).toBeGreaterThan(-120);
      expect(peek()).toBe("none");
      await pointer("pointerup", 180, 200);
      expect(status()).toBe("watched");
      expect(offset()).toBe(0);
      expect(peek()).toBe("none");

      // A drag back from the last shelf reveals the shelf before it.
      await pointer("pointerdown", 120, 200);
      await pointer("pointermove", 240, 200);
      expect(peek()).toBe("before:watching");
      await pointer("pointerup", 240, 200);
      expect(status()).toBe("watching");
      expect(peek()).toBe("none");

      // Wide screens keep their own navigation and never move the shelf.
      await act(() => root.render(<ShelfSwipeHarness enabled={false} />));
      await pointer("pointerdown", 300, 200);
      await pointer("pointermove", 150, 200);
      expect(offset()).toBe(0);
      await pointer("pointerup", 150, 200);
      expect(status()).toBe("watching");
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  });
});

test("viewing method menu selects from the keyboard and closes before its dialog", async () => {
  await withWindow(async (window) => {
    const container = window.document.createElement("div");
    window.document.body.append(container);
    const root = createRoot(container as unknown as HTMLElement);
    const changes: string[] = [];
    const Harness = () => {
      const [value, setValue] = useState("none");
      return (
        <MethodPicker
          id="method"
          items={[
            { label: "Not specified", value: "none" },
            { label: "Cinema", value: "cinema" },
            { label: "Streaming", value: "streaming" },
            { disabled: true, label: "Other", value: "other" },
          ]}
          label="Viewing method"
          value={value}
          onChange={(next) => {
            changes.push(next);
            setValue(next);
          }}
        />
      );
    };
    let dialogEscapes = 0;
    const onDialogKey = (event: { key: string }) => {
      if (event.key === "Escape") {
        dialogEscapes += 1;
      }
    };
    window.document.addEventListener("keydown", onDialogKey, true);
    try {
      await act(() => root.render(<Harness />));
      const trigger = container.querySelector<HTMLButtonElement>("#method");
      if (!trigger) {
        throw new Error("Viewing method picker did not mount");
      }
      const key = (name: string) =>
        act(() => {
          trigger.dispatchEvent(
            new window.KeyboardEvent("keydown", {
              bubbles: true,
              cancelable: true,
              key: name,
            }),
          );
        });

      await act(() => {
        trigger.click();
      });
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(container.querySelector('[role="listbox"]')).not.toBeNull();
      expect(container.querySelector("[data-active]")?.textContent).toBe("Not specified");

      await key("ArrowDown");
      expect(container.querySelector("[data-active]")?.textContent).toBe("Cinema");
      await key("End");
      expect(container.querySelector("[data-active]")?.textContent).toBe("Streaming");
      await key("Enter");
      expect(changes).toEqual(["streaming"]);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(trigger.textContent).toContain("Streaming");

      await act(() => {
        trigger.click();
      });
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      await key("Escape");
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(dialogEscapes).toBe(0);
      await key("Escape");
      expect(dialogEscapes).toBe(1);
    } finally {
      window.document.removeEventListener("keydown", onDialogKey, true);
      await act(() => root.unmount());
      container.remove();
    }
  });
});
