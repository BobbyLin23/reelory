import { useEffect, useState } from "react";
import type { CompositionEvent, KeyboardEvent, SubmitEvent } from "react";

const SEARCH_DEBOUNCE_MS = 300;
const trimQuery = (value: string) => value.trim();

export const useTmdbSearchInput = (normalize = trimQuery) => {
  const [value, setValue] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const [composing, setComposing] = useState(false);
  const query = normalize(value);
  const waiting = composing || query !== settledQuery;

  useEffect(() => {
    if (composing || query === "" || query === settledQuery) {
      return;
    }
    const timer = setTimeout(() => setSettledQuery(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [composing, query, settledQuery]);

  const changeValue = (next: string) => {
    setValue(next);
    if (normalize(next) === "") {
      setSettledQuery("");
    }
  };

  return {
    fieldProps: {
      enterKeyHint: "search" as const,
      onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => {
        changeValue(event.currentTarget.value);
        setComposing(false);
      },
      onCompositionStart: () => setComposing(true),
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        // Safari may report CompositionEnd before the Enter that confirmed the candidate.
        if (event.key === "Enter" && event.keyCode === 229 && !composing) {
          event.preventDefault();
        }
      },
      onValueChange: changeValue,
      value,
    },
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!composing) {
        setSettledQuery(query);
      }
    },
    query,
    reset: () => {
      changeValue("");
      setComposing(false);
    },
    settledQuery,
    waiting,
  };
};
