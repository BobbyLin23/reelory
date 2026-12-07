import type { AppRouterClient } from "@reelory/api/routers/index";
import { Button, Glass, RadioGroup } from "glisse";
import { ChevronDown, Cloud, Globe } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, ReactNode } from "react";

import { useI18n } from "@/i18n/i18n";

import styles from "./provider-picker.module.css";

export type ViewingProvider = NonNullable<
  Awaited<ReturnType<AppRouterClient["watch"]["list"]>>[number]["viewingProvider"]
>;

const none = "none";

const darkInkProviders = new Set<string>(["apple-tv-plus", "disney-plus", "hbo-max"]);

const providers = [
  { label: "Netflix", value: "netflix" },
  { label: "Disney+", value: "disney-plus" },
  { label: "Amazon Prime Video", value: "prime-video" },
  { label: "Apple TV+", value: "apple-tv-plus" },
  { label: "HBO Max", value: "hbo-max" },
  { label: "Bilibili", value: "bilibili" },
  { label: "YouTube", value: "youtube" },
  { icon: Globe, label: "log.viewingProviderWebsite", value: "video-website" },
  { icon: Cloud, label: "log.viewingProviderCloud", value: "cloud-storage" },
] as const satisfies readonly { icon?: typeof Globe; label: string; value: ViewingProvider }[];

interface ProviderPickerProps {
  label: string;
  value: ViewingProvider | null;
  onChange: (value: ViewingProvider | null) => void;
}

/** A glass select for streaming providers. Glisse's Select takes text-only items, so the popup lists the logos as radios. */
export const ProviderPicker = ({ label, value, onChange }: ProviderPickerProps) => {
  const { t } = useI18n();
  const labelId = useId();
  const valueId = `${labelId}-value`;
  const panelId = `${labelId}-panel`;
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const keyboardOpen = useRef(false);
  const items: { label: ReactNode; value: ViewingProvider | typeof none }[] = [
    { label: t("log.viewingMethodNone"), value: none },
    ...providers.map((provider) => {
      if ("icon" in provider) {
        const Icon = provider.icon;
        return {
          label: (
            <span className={styles.option}>
              <Icon aria-hidden="true" />
              <span>{t(provider.label)}</span>
            </span>
          ),
          value: provider.value,
        };
      }
      return {
        label: (
          <span className={styles.option}>
            <img
              alt=""
              data-ink={darkInkProviders.has(provider.value) ? "dark" : undefined}
              src={`/viewing-providers/${provider.value}.svg`}
            />
            <span>{provider.label}</span>
          </span>
        ),
        value: provider.value,
      };
    }),
  ];
  const selected = value === null ? undefined : providers.find((item) => item.value === value);
  let selectedLabel = t("log.viewingMethodNone");
  let selectedIcon: ReactNode;
  if (selected !== undefined) {
    if ("icon" in selected) {
      const Icon = selected.icon;
      selectedLabel = t(selected.label);
      selectedIcon = <Icon aria-hidden="true" />;
    } else {
      selectedLabel = selected.label;
      selectedIcon = (
        <img
          alt=""
          className={styles.selectedLogo}
          data-ink={darkInkProviders.has(selected.value) ? "dark" : undefined}
          src={`/viewing-providers/${selected.value}.svg`}
        />
      );
    }
  }

  const close = useCallback(() => {
    const inside = panelRef.current?.contains(document.activeElement) ?? false;
    setOpen(false);
    if (inside) {
      requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const openPicker = (keyboard: boolean) => {
    const rect = triggerRef.current?.getBoundingClientRect();
    setDropUp(rect !== undefined && window.innerHeight - rect.bottom < 340);
    keyboardOpen.current = keyboard;
    setOpen(true);
  };

  /** A keyboard open lands on the chosen radio; a pointer open leaves focus on the field. */
  useEffect(() => {
    if (!open) {
      return;
    }
    if (keyboardOpen.current) {
      requestAnimationFrame(() => {
        const panel = panelRef.current;
        const checked = panel?.querySelector<HTMLInputElement>('input[type="radio"]:checked');
        (checked ?? panel?.querySelector<HTMLInputElement>('input[type="radio"]'))?.focus({
          preventScroll: true,
        });
      });
    } else {
      requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, [open]);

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

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (open && next !== null && !rootRef.current?.contains(next)) {
      setOpen(false);
    }
  };

  return (
    <div className={styles.field} ref={rootRef} onBlur={onBlur}>
      <span className={styles.label} id={labelId}>
        {label}
      </span>
      <div className={styles.anchor}>
        <Button
          ref={triggerRef}
          aria-controls={open ? panelId : undefined}
          aria-expanded={open}
          aria-labelledby={`${labelId} ${valueId}`}
          className={styles.trigger}
          icon={selectedIcon}
          type="button"
          onClick={(event) => {
            if (open) {
              close();
              return;
            }
            openPicker(event.detail === 0);
          }}
          onKeyDown={(event) => {
            if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              openPicker(true);
              return;
            }
            if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              const panel = panelRef.current;
              const checked = panel?.querySelector<HTMLInputElement>('input[type="radio"]:checked');
              (checked ?? panel?.querySelector<HTMLInputElement>('input[type="radio"]'))?.focus({
                preventScroll: true,
              });
            }
          }}
        >
          <span className={styles.value} id={valueId}>
            <span>{selectedLabel}</span>
            <ChevronDown aria-hidden="true" className={styles.chevron} />
          </span>
        </Button>
        {open ? (
          <div
            ref={panelRef}
            className={styles.popover}
            data-glisse-refraction="off"
            data-side={dropUp ? "top" : undefined}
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
              <RadioGroup
                aria-labelledby={labelId}
                className={styles.grid}
                items={items}
                value={value ?? none}
                onValueChange={(next) => {
                  const provider = providers.find((item) => item.value === next);
                  onChange(provider?.value ?? null);
                  close();
                }}
              />
            </Glass>
          </div>
        ) : null}
      </div>
    </div>
  );
};
