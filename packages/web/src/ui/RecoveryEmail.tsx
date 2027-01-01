/** @file The setting for where a link that sets a new password is emailed. */

import {
  useRef,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import type { RecoveryEmailStatus } from "../sync/index.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { EndButton, IntegrationSection } from "./IntegrationParts.tsx";

/** What is being done. */
type Step =
  | { readonly kind: "none" }
  | { readonly kind: "address" }
  | { readonly kind: "code"; readonly address: string };

/** One field with its buttons: the address, or the code that was sent there. */
function StepForm(props: {
  readonly label: string;
  readonly hint: string;
  readonly action: string;
  readonly isCode: boolean;
  readonly onSubmit: (value: string) => Promise<void>;
  readonly onCancel: () => void;
}): ReactElement {
  const { isCode, onCancel } = props;
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useFocusOnMount<HTMLInputElement>();
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setBusy(true);
    void props.onSubmit(value.trim()).finally(() => {
      setBusy(false);
      input.current?.select();
    });
  };
  return (
    <form aria-label="Recovery Email" onSubmit={submit}>
      <label className={isCode ? "field code-field" : "field"}>
        <span>{props.label}</span>
        <input
          ref={input}
          type={isCode ? "text" : "email"}
          inputMode={isCode ? "numeric" : "email"}
          autoComplete={isCode ? "one-time-code" : "email"}
          value={value}
          required
          onChange={(event) => {
            setValue(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              // A right code that is on its way would still set the address.
              if (!busy) {
                onCancel();
              }
            }
          }}
        />
      </label>
      <p className="hint">{props.hint}</p>
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          {props.action}
        </button>
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Says where a link goes. */
class RecoveryText {
  /** Where a link goes, in words. */
  static of({ available, address }: RecoveryEmailStatus): string {
    if (address === null) {
      return "If you forget your password, a link that sets a new one can go to your email.";
    }
    return available
      ? `If you forget your password, a link that sets a new one goes to ${address}.`
      : `This server cannot send email now. When it can, a link that sets a new password goes to ${address}.`;
  }
}

/** Set, change, or remove the address. */
export function RecoveryEmail(props: {
  readonly status: RecoveryEmailStatus;
  /** Called with how it is now. */
  readonly onChange: (status: RecoveryEmailStatus) => void;
}): ReactElement {
  const { security, notify } = useController();
  const { confirmed, form } = useConfirmation();
  const { status, onChange } = props;
  const [step, setStep] = useState<Step>({ kind: "none" });
  const [error, setError] = useState<string | null>(null);
  const start = useRef<HTMLButtonElement>(null);
  const run = async (work: () => Promise<void>): Promise<void> => {
    setError(null);
    try {
      await confirmed(work);
    } catch (error_: unknown) {
      setError(CanceledError.textOf(error_));
    }
  };
  const stop = (): void => {
    setStep({ kind: "none" });
    setError(null);
    setTimeout(() => start.current?.focus(), 0);
  };
  const { address } = status;
  if (!status.available && address === null) {
    return (
      <IntegrationSection title="Recovery Email" error={null} list={null}>
        <p className="hint">
          This server cannot email password links yet. It needs a mail server
          and a web address first. Until then, the server's owner can create a
          link for you.
        </p>
      </IntegrationSection>
    );
  }
  return (
    <IntegrationSection title="Recovery Email" error={error} list={null}>
      {form}
      {step.kind === "none" ? (
        <>
          <p className="hint">{RecoveryText.of(status)}</p>
          <div className="form-actions">
            {status.available ? (
              <button
                ref={start}
                type="button"
                onClick={() => {
                  setStep({ kind: "address" });
                }}
              >
                {address === null ? "Add Recovery Email" : "Change Address"}
              </button>
            ) : null}
            {address === null ? null : (
              <EndButton
                verb="Remove"
                name="Recovery Email"
                effect="You can no longer set a new password by email."
                icon="trash"
                onEnd={() => {
                  void run(async () => {
                    await security.removeRecoveryEmail();
                    notify("Removed your recovery email");
                    onChange({ ...status, address: null });
                  });
                }}
              />
            )}
          </div>
        </>
      ) : null}
      {step.kind === "address" ? (
        <StepForm
          key="address"
          label="Email Address"
          hint="Anyone who can read this mailbox can reset your password. A code is sent there first to confirm that it is yours."
          action="Send Code"
          isCode={false}
          onCancel={stop}
          onSubmit={async (value) =>
            run(async () => {
              await security.proposeRecoveryEmail(value);
              setStep({ kind: "code", address: value });
            })
          }
        />
      ) : null}
      {step.kind === "code" ? (
        <StepForm
          key="code"
          label="Code"
          hint={`Enter the code that was sent to ${step.address}. It works for 10 minutes.`}
          action="Save Address"
          isCode
          onCancel={stop}
          onSubmit={async (value) =>
            run(async () => {
              const next = await security.acceptRecoveryEmail(value);
              notify(`Your recovery email is ${next}`);
              stop();
              onChange({ ...status, address: next });
            })
          }
        />
      ) : null}
    </IntegrationSection>
  );
}
