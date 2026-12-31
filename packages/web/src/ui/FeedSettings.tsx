/** @file The calendar feed setting: a secret link that shows dated tasks in another calendar app. */

import { useEffect, useState, type ReactElement } from "react";

import { AppAddress } from "../shared/app-address.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";

/** Make, copy, replace, or turn off the feed link. */
export function FeedSettings(): ReactElement | null {
  const { feed, notify } = useController();
  const { confirmed, form } = useConfirmation();
  const [active, setActive] = useState<boolean | null>(null);
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    feed.active().then(setActive, () => {
      setActive(null);
    });
  }, [feed]);
  const run = (work: Promise<string | null>): void => {
    work.then(
      (path) => {
        setLink(path === null ? null : `${window.location.origin}${path}`);
        setActive(path !== null);
      },
      (error: unknown) => {
        if (error instanceof CanceledError) {
          return;
        }
        notify(
          `Couldn't change the feed: ${error instanceof Error ? error.message : "try again"}`,
        );
      },
    );
  };
  // Calendar apps cannot sign in to Home Assistant, so a link would lead nowhere.
  if (active === null || AppAddress.inHomeAssistant) {
    return null;
  }
  return (
    <details className="feed">
      <summary>Calendar Feed</summary>
      <p className="hint">
        {active
          ? "Your dated tasks can be read through a secret link. Anyone who has it can see them."
          : "Make a secret link to see your dated tasks in another calendar app. It is read-only."}
      </p>
      {link === null ? null : (
        <label className="field">
          <span>Link</span>
          <input
            readOnly
            value={link}
            onFocus={(event) => {
              event.currentTarget.select();
            }}
          />
        </label>
      )}
      {link === null ? null : (
        <p className="hint">Copy it now. It is not shown again.</p>
      )}
      <div className="notification-actions">
        <button
          type="button"
          className="small"
          onClick={() => {
            run(confirmed(feed.create));
          }}
        >
          {active ? "Replace Link" : "Create Link"}
        </button>
        {active ? (
          <button
            type="button"
            className="quiet small"
            onClick={() => {
              run(feed.remove().then(() => null));
            }}
          >
            Turn Off
          </button>
        ) : null}
      </div>
      {form}
    </details>
  );
}
