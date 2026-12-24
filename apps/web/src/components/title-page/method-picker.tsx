/* oxlint-disable jsx-a11y/prefer-tag-over-role -- Custom listbox roles live on interactive elements, not native options. */
import { Button, Glass } from "glisse";
import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, KeyboardEvent } from "react";

import styles from "./method-picker.module.css";

export interface MethodOption {
  disabled?: boolean;
  label: string;
  value: string;
}

interface MethodPickerProps {
  id?: string;
  items: readonly MethodOption[];
  label: string;
  value: string;
  onChange: (value: string) => void;
}

const enabledIndex = (items: readonly MethodOption[], direction: 1 | -1) => {
  if (direction === 1) {
    return items.findIndex((item) => !item.disabled);
  }
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (!items[index]?.disabled) {
      return index;
    }
  }
  return -1;
};

const moveIndex = (items: readonly MethodOption[], from: number, direction: 1 | -1) => {
  if (from < 0) {
    return enabledIndex(items, direction);
  }
  for (let step = 1; step <= items.length; step += 1) {
    const index = (from + step * direction + items.length) % items.length;
    if (!items[index]?.disabled) {
      return index;
    }
  }
  return from;
};

/** A glass select whose menu opens in place instead of the browser's native list. */
export const MethodPicker = ({ id, items, label, value, onChange }: MethodPickerProps) => {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const labelId = `${controlId}-label`;
  const valueId = `${controlId}-value`;
  const panelId = `${controlId}-panel`;
  const optionId = (index: number) => `${controlId}-option-${index}`;
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const selected = items.find((item) => item.value === value);
  const selectedLabel = selected?.label ?? "";

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const openMenu = (direction: 1 | -1) => {
    const rect = triggerRef.current?.getBoundingClientRect();
    setDropUp(rect !== undefined && window.innerHeight - rect.bottom < 340);
    const selectedIndex = items.findIndex((item) => item.value === value);
    const start =
      selectedIndex !== -1 && !items[selectedIndex]?.disabled
        ? selectedIndex
        : enabledIndex(items, direction);
    setActiveIndex(start);
    setOpen(true);
  };

  const choose = (item: MethodOption) => {
    if (item.disabled) {
      return;
    }
    if (item.value !== value) {
      onChange(item.value);
    }
    close(true);
  };

  const chooseActive = () => {
    const item = items[activeIndex];
    if (item !== undefined) {
      choose(item);
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      close(true);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [open, close]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || activeIndex < 0) {
      return;
    }
    panelRef.current
      ?.querySelector<HTMLElement>("[data-active]")
      ?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (open && next !== null && !rootRef.current?.contains(next)) {
      setOpen(false);
    }
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      if (open) {
        setActiveIndex((index) => moveIndex(items, index, direction));
      } else {
        openMenu(direction);
      }
      return;
    }
    if (!open) {
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActiveIndex(enabledIndex(items, event.key === "Home" ? 1 : -1));
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      chooseActive();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className={styles.field} ref={rootRef} onBlur={onBlur}>
      <label className={styles.label} htmlFor={controlId} id={labelId}>
        {label}
      </label>
      <div className={styles.anchor}>
        <Button
          ref={triggerRef}
          aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          aria-controls={open ? panelId : undefined}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-labelledby={`${labelId} ${valueId}`}
          className={styles.trigger}
          id={controlId}
          role="combobox"
          type="button"
          onClick={() => {
            if (open) {
              setOpen(false);
              return;
            }
            openMenu(1);
          }}
          onKeyDown={onTriggerKeyDown}
        >
          <span className={styles.value} id={valueId}>
            <span>{selectedLabel}</span>
            <ChevronDown
              aria-hidden="true"
              className={styles.chevron}
              size={16}
              strokeWidth={1.75}
            />
          </span>
        </Button>
        {open ? (
          <div
            className={styles.popover}
            data-glisse-refraction="off"
            data-side={dropUp ? "top" : undefined}
          >
            <Glass
              ref={panelRef}
              aria-labelledby={labelId}
              className={styles.panel}
              id={panelId}
              role="listbox"
              style={
                {
                  "--lg-blur": "24px",
                  "--lg-glass": "var(--surface-raised)",
                } as CSSProperties
              }
              variant="regular"
            >
              {items.map((item, index) => {
                const active = index === activeIndex;
                const isSelected = item.value === value;
                return (
                  <button
                    key={item.value}
                    aria-disabled={item.disabled ? true : undefined}
                    aria-selected={isSelected}
                    className={styles.option}
                    data-active={active ? "" : undefined}
                    disabled={item.disabled}
                    id={optionId(index)}
                    role="option"
                    tabIndex={-1}
                    type="button"
                    onClick={() => choose(item)}
                    onPointerEnter={(event) => {
                      if (event.pointerType !== "touch" && !item.disabled) {
                        setActiveIndex(index);
                      }
                    }}
                    onPointerMove={(event) => {
                      if (event.pointerType !== "touch" && !item.disabled) {
                        setActiveIndex(index);
                      }
                    }}
                  >
                    <span className={styles.optionLabel}>{item.label}</span>
                    {isSelected ? (
                      <Check
                        aria-hidden="true"
                        className={styles.check}
                        size={16}
                        strokeWidth={2}
                      />
                    ) : null}
                  </button>
                );
              })}
            </Glass>
          </div>
        ) : null}
      </div>
    </div>
  );
};
