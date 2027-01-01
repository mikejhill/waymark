/** @file Two-step sign-in in Security settings: turning it on with an authenticator app, and off. */

import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { encode } from "uqr";

import type { TwoStepSetup, TwoStepStatus } from "../sync/index.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { Downloads } from "./downloads.ts";
import { useFocusOnMount } from "./Focus.tsx";
import {
  EndButton,
  IntegrationSection,
  SecretField,
} from "./IntegrationParts.tsx";

/** A QR code, always dark on light, as cameras read it. */
function QrCode(props: { readonly text: string }): ReactElement {
  const { data, size } = encode(props.text, { border: 4 });
  const path = data
    .flatMap((row, y) =>
      row.map((dark, x) => (dark ? `M${String(x)} ${String(y)}h1v1h-1z` : "")),
    )
    .join("");
  return (
    <svg
      className="qr-code"
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      role="img"
      aria-label="QR code for your authenticator app"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

/** The step that adds this account to an authenticator app and proves it with a code. */
function SetUpApp(props: {
  readonly setup: TwoStepSetup;
  readonly onCode: (code: string) => Promise<void>;
  readonly onCancel: () => void;
}): ReactElement {
  const { setup, onCode, onCancel } = props;
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // On a phone the keyboard would cover what has to be opened or scanned first.
    if (!window.matchMedia("(pointer: coarse)").matches) {
      input.current?.focus();
    }
  }, []);
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setBusy(true);
    onCode(code).catch((error_: unknown) => {
      setError(CanceledError.textOf(error_));
      setBusy(false);
      input.current?.focus();
    });
  };
  return (
    <form aria-label="Turn On Two-Step Sign-In" onSubmit={submit}>
      <p className="hint">
        Scan this with an authenticator app, or{" "}
        <a href={setup.address}>open the app on this device</a>. Then enter the
        code it shows.
      </p>
      <QrCode text={setup.address} />
      <SecretField
        label="Setup Key"
        value={setup.secret}
        hint="For apps that cannot scan. Whoever has it can make your codes."
      />
      <label className="field code-field">
        <span>Code</span>
        <input
          ref={input}
          value={code}
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          onChange={(event) => {
            setCode(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              // A right code that is on its way would still turn it on.
              if (!busy) {
                onCancel();
              }
            }
          }}
        />
      </label>
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          Turn On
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

/** The recovery codes, which are shown once. */
function RecoveryCodes(props: {
  readonly codes: readonly string[];
  readonly onDone: () => void;
}): ReactElement {
  const { user, notify } = useController();
  const text = props.codes.join("\n");
  const list = useFocusOnMount<HTMLTextAreaElement>();
  return (
    <div className="recovery-codes">
      <label className="field secret">
        <span>Recovery Codes</span>
        <textarea
          ref={list}
          readOnly
          rows={props.codes.length}
          value={text}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
      </label>
      <p className="hint">
        Each signs you in once when you do not have your app. Keep them
        somewhere other than this device: they are not shown again.
      </p>
      <div className="form-actions">
        <button
          type="button"
          onClick={() => {
            Downloads.text(
              "Waymark recovery codes.txt",
              "text/plain",
              `Recovery codes for ${user.name} on ${window.location.host}\n\n${text}\n`,
            );
            notify("Saved your recovery codes");
          }}
        >
          Save as File
        </button>
        <button type="button" className="quiet" onClick={props.onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

/** What is shown while it is on. */
function WhenOn(props: {
  readonly codesLeft: number;
  readonly onRenew: () => void;
  readonly onEnd: () => void;
}): ReactElement {
  const { codesLeft } = props;
  return (
    <>
      <p className="hint">
        On. Signing in takes your password and a code from your authenticator
        app.{" "}
        {codesLeft === 1
          ? "1 recovery code is left."
          : `${String(codesLeft)} recovery codes are left.`}
      </p>
      <div className="form-actions">
        <button type="button" className="small" onClick={props.onRenew}>
          Create New Recovery Codes
        </button>
        <EndButton
          verb="Turn Off"
          name="Two-Step Sign-In"
          effect="Your password alone is enough to sign in then. Your recovery codes stop working."
          onEnd={props.onEnd}
        />
      </div>
    </>
  );
}

/** Where someone is with it. */
type Stage =
  | { readonly kind: "idle" }
  | { readonly kind: "setUp"; readonly setup: TwoStepSetup }
  | { readonly kind: "codes"; readonly codes: readonly string[] };

const IDLE: Stage = { kind: "idle" };

/** Two-step sign-in. */
export function TwoStepSettings(props: {
  readonly status: TwoStepStatus;
  /** Called with how it is now. */
  readonly onChange: (status: TwoStepStatus) => void;
}): ReactElement {
  const { status, onChange } = props;
  const { security, notify } = useController();
  const { confirmed, form } = useConfirmation();
  const [stage, setStage] = useState<Stage>(IDLE);
  const [error, setError] = useState<string | null>(null);

  const busy = useRef(false);
  /** Do a step that needs the password, one at a time, and say what went wrong. */
  const run = (work: () => Promise<void>): void => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setError(null);
    confirmed(work)
      .catch((error_: unknown) => {
        setError(CanceledError.textOf(error_));
      })
      .finally(() => {
        busy.current = false;
      });
  };
  const showCodes = (codes: readonly string[], said: string): void => {
    setStage({ kind: "codes", codes });
    notify(said);
    onChange({ on: true, codesLeft: codes.length });
  };

  /** What the stage has to show. */
  const body = (): ReactNode => {
    if (stage.kind === "setUp") {
      return (
        <SetUpApp
          setup={stage.setup}
          onCode={async (code) => {
            showCodes(
              await confirmed(async () => security.turnOnTwoStep(code)),
              "Two-step sign-in is on",
            );
          }}
          onCancel={() => {
            setStage(IDLE);
          }}
        />
      );
    }
    if (stage.kind === "codes") {
      return (
        <RecoveryCodes
          codes={stage.codes}
          onDone={() => {
            setStage(IDLE);
          }}
        />
      );
    }
    return status.on ? (
      <WhenOn
        codesLeft={status.codesLeft}
        onRenew={() => {
          run(async () => {
            showCodes(
              await security.renewRecoveryCodes(),
              "The old recovery codes no longer work",
            );
          });
        }}
        onEnd={() => {
          run(async () => {
            await security.turnOffTwoStep();
            notify("Two-step sign-in is off");
            onChange({ on: false, codesLeft: 0 });
          });
        }}
      />
    ) : (
      <>
        <p className="hint">
          Signing in also asks for a code from an app on your phone, so your
          password alone is not enough.
        </p>
        <button
          type="button"
          onClick={() => {
            run(async () => {
              setStage({ kind: "setUp", setup: await security.startTwoStep() });
            });
          }}
        >
          Turn On Two-Step Sign-In
        </button>
      </>
    );
  };
  return (
    <IntegrationSection title="Two-Step Sign-In" error={error} list={null}>
      {body()}
      {form}
    </IntegrationSection>
  );
}
