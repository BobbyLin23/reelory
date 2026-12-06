import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, useSyncExternalStore } from "react";

import { BottomSheet } from "@/components/arc/bottom-sheet/bottom-sheet";
import { Button } from "@/components/arc/button/button";
import { Dialog, DialogContent } from "@/components/arc/dialog/dialog";
import { useI18n } from "@/i18n/i18n";
import type { MediaType } from "@/utils/media";
import { orpc } from "@/utils/orpc";

import styles from "./unwatch-dialog.module.css";

const compactQuery = "(max-width: 639px)";
const subscribeCompact = (change: () => void) => {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

interface UnwatchDialogProps {
  mediaType: MediaType;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  title: string;
  tmdbId: number;
}

/** Confirming clears the Watched shelf entry only; the watch log and lists stay. */
export const UnwatchDialog = ({
  mediaType,
  onOpenChange,
  open,
  title,
  tmdbId,
}: UnwatchDialogProps) => {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  const unwatch = useMutation(orpc.library.unwatch.mutationOptions());
  const compact = useSyncExternalStore(
    subscribeCompact,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );

  const close = (next: boolean) => {
    if (!next) {
      setError(null);
    }
    onOpenChange(next);
  };

  const handleUnwatch = async () => {
    setError(null);
    try {
      await unwatch.mutateAsync({ mediaType, tmdbId });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.library.list.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.library.overview.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.lists.get.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.stats.monthly.key() }),
      ]);
      close(false);
    } catch {
      setError(t("title.unwatchError"));
    }
  };

  const body = (
    <div className={compact ? `${styles.dialogBody} ${styles.sheetBody}` : styles.dialogBody}>
      {error === null ? null : (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={compact ? `${styles.actions} ${styles.sheetActions}` : styles.actions}>
        <Button ref={cancelRef} type="button" variant="secondary" onClick={() => close(false)}>
          {t("common.cancel")}
        </Button>
        <Button loading={unwatch.isPending} type="button" variant="danger" onClick={handleUnwatch}>
          {t("title.unwatchConfirm")}
        </Button>
      </div>
    </div>
  );

  if (compact) {
    return (
      <BottomSheet
        closeLabel={t("arc.dialog.close")}
        description={t("title.unwatchDescription", { title })}
        detents={[0.45]}
        open={open}
        title={t("title.unwatchTitle")}
        onOpenChange={close}
      >
        {body}
      </BottomSheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        closeLabel={t("arc.dialog.close")}
        description={t("title.unwatchDescription", { title })}
        title={t("title.unwatchTitle")}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        {body}
      </DialogContent>
    </Dialog>
  );
};
