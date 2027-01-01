/** @file Deleting a place, which asks first. */

import type { Command } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import { Deletions } from "../workspace/index.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { useController } from "./Controller.tsx";

/** A button that deletes something once it has asked. */
export function DeleteItem(props: {
  /** What the button says. */
  readonly label: string;
  readonly name: string;
  readonly id: string;
  readonly commands: () => readonly Command[];
  /** What to say about it, when the commands do not show it. */
  readonly effect?: string;
  /** Set outside a menu: how the button looks there. */
  readonly className?: string;
  /** Set in a menu, which shuts on a no as well. */
  readonly onKeep?: () => void;
  readonly onDelete: (byKeys: boolean) => void;
}): ReactElement {
  const controller = useController();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        type="button"
        className={props.className ?? "menu-item danger"}
        data-item="delete"
        onClick={() => {
          setAsking(true);
        }}
      >
        {props.label}
      </button>
      {asking ? (
        <ConfirmDialog
          question={`Delete ${props.name}?`}
          effect={
            props.effect ??
            new Deletions(controller.context().state).effectOf(
              props.commands(),
              [props.id],
            )
          }
          verb="Delete"
          onCancel={() => {
            setAsking(false);
            props.onKeep?.();
          }}
          onConfirm={(byKeys) => {
            setAsking(false);
            props.onDelete(byKeys);
          }}
        />
      ) : null}
    </>
  );
}
