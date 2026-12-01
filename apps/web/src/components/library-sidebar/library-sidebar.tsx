import type { ListSummary } from "@reelory/api/routers/lists";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router";

import { useI18n } from "@/i18n/i18n";
import { LIBRARY_STATUSES, isLibraryStatus, libraryStatusLabel } from "@/utils/media";
import { orpc } from "@/utils/orpc";

import styles from "./library-sidebar.module.css";

/** The library's own navigation: watch statuses for Records, then every list, in the order the Lists page shows them. */
export function LibrarySidebar() {
  const { locale, t } = useI18n();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const rawStatus = searchParams.get("status");
  const status = isLibraryStatus(rawStatus) ? rawStatus : "want";
  const onRecords = pathname === "/";
  const library = useQuery(orpc.library.overview.queryOptions());
  const lists = useQuery(orpc.lists.overview.queryOptions());
  const counts = library.data?.counts;
  const total = counts === undefined ? null : counts.want + counts.watching + counts.watched;
  const listRows: ListSummary[] = lists.data ?? [];

  return (
    <aside className={styles.sidebar} aria-label={t("shell.library")}>
      <div className={styles.inner}>
        <div className={styles.headingRow}>
          <h2 className={styles.heading}>{t("shell.library")}</h2>
          {total === null ? null : (
            <span className={styles.meta}>{t("count.titles", { count: total })}</span>
          )}
        </div>
        <ul className={styles.group}>
          {LIBRARY_STATUSES.map((value) => (
            <li key={value}>
              <Link
                className={styles.link}
                to={`/?status=${value}`}
                aria-current={onRecords && status === value ? "page" : undefined}
              >
                <span aria-hidden="true" className={styles.dot} data-status={value} />
                <span>{libraryStatusLabel(value, locale)}</span>
                {counts === undefined ? null : (
                  <>
                    <span aria-hidden="true" className={styles.count}>
                      {counts[value]}
                    </span>
                    <span className={styles.srOnly}>
                      {t("count.titles", { count: counts[value] })}
                    </span>
                  </>
                )}
              </Link>
            </li>
          ))}
        </ul>
        {listRows.length === 0 ? null : (
          <>
            <div className={styles.headingRow}>
              <h2 className={styles.heading}>{t("lists.title")}</h2>
              <span className={styles.meta}>{listRows.length}</span>
            </div>
            <ul className={styles.group}>
              {listRows.map((list) => (
                <li key={list.id}>
                  <Link
                    className={styles.link}
                    to={`/lists/${list.id}`}
                    aria-current={pathname === `/lists/${list.id}` ? "page" : undefined}
                  >
                    <span>{list.name}</span>
                    <span aria-hidden="true" className={styles.count}>
                      {list.itemCount}
                    </span>
                    <span className={styles.srOnly}>
                      {t("count.titles", { count: list.itemCount })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
