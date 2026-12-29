/** @file What is typed in a field that saves itself, kept until it is saved. */

import { useState } from "react";

import { useController } from "./Controller.tsx";

/** Text typed in a field and not saved yet. */
export interface FieldDraft {
  readonly draft: string | null;
  readonly setDraft: (draft: string) => void;
  /** Forget the draft once saved, or keep it, even after the field is gone. */
  readonly settle: (saved: boolean) => void;
}

/**
 * What is typed in a field and not saved. What was refused waits there to be put right.
 * @param key - What the field is for, the same each time it is shown.
 */
export function useFieldDraft(key: string): FieldDraft {
  const { drafts } = useController();
  const [draft, showDraft] = useState(() => {
    const { text } = drafts.of(key);
    return text === "" ? null : text;
  });
  const setDraft = (text: string): void => {
    showDraft(text);
    // Kept from the first letter on: a change made elsewhere can take the field away at any time.
    drafts.keep(key, { text, disabled: [] });
  };
  const settle = (saved: boolean): void => {
    drafts.keep(key, { text: saved ? "" : (draft ?? ""), disabled: [] });
    if (saved) {
      showDraft(null);
    }
  };
  return { draft, setDraft, settle };
}
