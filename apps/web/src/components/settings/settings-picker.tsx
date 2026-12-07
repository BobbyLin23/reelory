import { Button, Sheet } from "glisse";
import { ChevronRight, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { useI18n } from "@/i18n/i18n";

import styles from "./settings.module.css";

export const SettingsPicker = ({
  children,
  compact,
  icon: Icon,
  title,
  value,
}: {
  children: ReactNode;
  compact: boolean;
  icon: LucideIcon;
  title: string;
  value?: string;
}) => {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);

  if (!compact) {
    return (
      <section aria-labelledby={id} className={styles.section}>
        <h3 className={styles.heading} id={id}>
          {title}
        </h3>
        {children}
      </section>
    );
  }

  return (
    <div className={styles.rowBlock}>
      <button
        aria-haspopup="dialog"
        className={styles.row}
        onClick={() => setOpen(true)}
        type="button"
      >
        <Icon aria-hidden="true" size={21} />
        <span>{title}</span>
        {value ? <span className={styles.rowValue}>{value}</span> : null}
        <ChevronRight aria-hidden="true" className={styles.chevron} size={16} />
      </button>
      <Sheet
        action={
          <Button
            aria-label={t("arc.dialog.close")}
            icon={<X aria-hidden="true" />}
            onClick={() => setOpen(false)}
            type="button"
          />
        }
        className={styles.sheet}
        closeButton={false}
        onOpenChange={setOpen}
        open={open}
        title={title}
      >
        <div className={styles.sheetContent}>{children}</div>
      </Sheet>
    </div>
  );
};
