import { Button, Glass } from "glisse";
import { CalendarDays } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, KeyboardEvent } from "react";

import { Calendar } from "@/components/arc/calendar/calendar";
import { useI18n } from "@/i18n/i18n";

import styles from "./watch-date-field.module.css";

interface WatchDateFieldProps {
  description?: string;
  label: string;
  placeholder: string;
  /** The chosen day, or undefined when the watch has no known date. */
  value?: Date;
  onChange: (date?: Date) => void;
}

const monthStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);

/**
 * The watch date as a glass field that opens the app's calendar in place.
 * The calendar keeps its own roving focus and arrow keys, so a keyboard user
 * lands on the chosen day and moves by day, week, and month from there.
 */
export const WatchDateField = ({
  description,
  label,
  placeholder,
  value,
  onChange,
}: WatchDateFieldProps) => {
  const { locale, t } = useI18n();
  const controlId = useId();
  const labelId = `${controlId}-label`;
  const valueId = `${controlId}-value`;
  const panelId = `${controlId}-panel`;
  const descriptionId = `${controlId}-description`;
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date>();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const keyboardOpen = useRef(false);
  const shown =
    value === undefined
      ? placeholder
      : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(value);
  const dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: "full" });

  /** Closing hands focus back to the field when the calendar had it, so Tab never lands on the page body. */
  const close = useCallback(() => {
    const inside = panelRef.current?.contains(document.activeElement) ?? false;
    setOpen(false);
    if (inside) {
      requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const openCalendar = () => {
    setMonth(monthStart(value ?? new Date()));
    setOpen(true);
  };

  const clear = () => {
    onChange();
    close();
  };

  /** Focus lands on the day that owns the tab stop, so arrows work at once after a keyboard open. */
  const focusDay = useCallback(() => {
    requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLButtonElement>('[data-present] [data-date][tabindex="0"]')
        ?.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (keyboardOpen.current) {
      focusDay();
    } else {
      requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, [open, focusDay]);

  /** Escape belongs to the calendar while it is open; the dialog behind it stays up. */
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
      close();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [open, close]);

  /** A press anywhere else, such as another field, puts the calendar away. */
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

  /** Tabbing out of the field and its calendar closes it. */
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (open && next !== null && !rootRef.current?.contains(next)) {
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
          aria-describedby={description === undefined ? undefined : descriptionId}
          aria-controls={open ? panelId : undefined}
          aria-expanded={open}
          aria-labelledby={`${labelId} ${valueId}`}
          className={styles.trigger}
          icon={<CalendarDays aria-hidden="true" />}
          id={controlId}
          type="button"
          onClick={(event) => {
            if (open) {
              close();
              return;
            }
            keyboardOpen.current = event.detail === 0;
            openCalendar();
          }}
          onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
            if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              focusDay();
            }
          }}
        >
          <span className={value === undefined ? styles.placeholder : undefined} id={valueId}>
            {shown}
          </span>
        </Button>
        {open ? (
          <section
            ref={panelRef}
            aria-label={t("arc.date.calendar", { label })}
            className={styles.popover}
            data-glisse-refraction="off"
            id={panelId}
          >
            <Glass
              className={styles.panel}
              style={
                {
                  "--lg-blur": "24px",
                  "--lg-glass": "var(--surface-raised)",
                } as CSSProperties
              }
              variant="regular"
            >
              <Calendar
                labels={{
                  nextMonth: t("arc.calendar.nextMonth"),
                  previousMonth: t("arc.calendar.previousMonth"),
                  today: t("arc.calendar.today"),
                  todayFull: t("arc.calendar.todayFull"),
                }}
                locale={locale}
                month={month}
                showToday
                value={value}
                onChange={(date) => {
                  onChange(date);
                  close();
                }}
                onMonthChange={(next) => setMonth(monthStart(next))}
              />
              <div className={styles.footer}>
                <span className={styles.footerLabel}>
                  {value === undefined
                    ? t("arc.date.chooseDay")
                    : t("arc.date.selected", { date: dateFormatter.format(value) })}
                </span>
                <Button disabled={value === undefined} size="sm" type="button" onClick={clear}>
                  {t("common.clear")}
                </Button>
              </div>
            </Glass>
          </section>
        ) : null}
      </div>
      {description === undefined ? null : (
        <span className={styles.description} id={descriptionId}>
          {description}
        </span>
      )}
    </div>
  );
};
