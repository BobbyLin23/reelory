import { useRef, useState } from "react";
import type { KeyboardEvent, SubmitEvent } from "react";

const trimQuery = (value: string) => value.trim();

export const useTmdbSearchInput = (normalize = trimQuery) => {
  const [value, setValue] = useState("");
  const [query, setQuery] = useState("");
  const composing = useRef(false);

  const changeValue = (next: string) => {
    setValue(next);
    if (normalize(next) === "") {
      setQuery("");
    }
  };

  return {
    fieldProps: {
      enterKeyHint: "search" as const,
      onCompositionEnd: () => {
        composing.current = false;
      },
      onCompositionStart: () => {
        composing.current = true;
      },
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        // Safari may report CompositionEnd before the Enter that confirmed the candidate.
        if (event.key === "Enter" && event.keyCode === 229 && !composing.current) {
          event.preventDefault();
        }
      },
      onValueChange: changeValue,
      value,
    },
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!composing.current) {
        setQuery(normalize(value));
      }
    },
    query,
    reset: () => {
      changeValue("");
      composing.current = false;
    },
  };
};
