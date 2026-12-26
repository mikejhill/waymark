/** @file The routes behind an account's Security page: its devices, its password, and what happened. */

import type { AuthService, NewSession } from "../auth/index.ts";
import { Requests, type App, type AppContext } from "./request.ts";

/** Where these routes are. */
export const ACCOUNT_PATH = "/api/account";

/** Where two-step sign-in is turned on and off; all of it needs the password again. */
export const TWO_STEP_PATH = `${ACCOUNT_PATH}/two-step`;
/** Where the address that gets password links is changed; that needs the password again too. */
export const RECOVERY_EMAIL_PATH = `${ACCOUNT_PATH}/recovery-email`;

/** The routes for a new password, when the old one is forgotten. */
export class ResetRoutes {
  static readonly #resetPath = "/api/reset";

  readonly #app: App;
  readonly #auth: AuthService;

  constructor(app: App, auth: AuthService) {
    this.#app = app;
    this.#auth = auth;
  }

  /** Add the routes for someone who forgot their password, which need no session. */
  add(): void {
    this.#app.post(`${ResetRoutes.#resetPath}/ask`, async (context) => {
      const name = Requests.stringField(
        await Requests.jsonBody(context),
        "name",
      );
      this.#auth.recovery.ask(name, context.get("place"));
      return context.json({ asked: true });
    });

    this.#app.post(`${ResetRoutes.#resetPath}/check`, async (context) => {
      const token = Requests.stringField(
        await Requests.jsonBody(context),
        "token",
      );
      return context.json({ name: this.#auth.recovery.nameFor(token) });
    });

    this.#app.post(ResetRoutes.#resetPath, async (context) => {
      const body = await Requests.jsonBody(context);
      await this.#auth.recovery.setPassword(
        Requests.stringField(body, "token"),
        Requests.stringField(body, "password"),
        context.get("place"),
      );
      return context.json({ reset: true });
    });
  }
}

/** The routes for someone's own account. */
export class AccountRoutes {
  readonly #app: App;
  readonly #auth: AuthService;

  constructor(app: App, auth: AuthService) {
    this.#app = app;
    this.#auth = auth;
  }

  /** Add the routes that show and change how an account is protected. */
  add(setSession: (context: AppContext, session: NewSession) => void): void {
    this.#app.get(`${ACCOUNT_PATH}/security`, (context) =>
      context.json(this.#auth.report(context.get("signedIn"))),
    );

    this.#app.post(`${ACCOUNT_PATH}/confirm`, async (context) => {
      const password = Requests.stringField(
        await Requests.jsonBody(context),
        "password",
      );
      await this.#auth.password.confirm(context.get("signedIn"), password);
      return context.json({ confirmed: true });
    });

    this.#app.post(`${ACCOUNT_PATH}/password`, async (context) => {
      const body = await Requests.jsonBody(context);
      const session = await this.#auth.password.change(
        context.get("signedIn"),
        Requests.stringField(body, "current"),
        Requests.stringField(body, "next"),
        context.get("place"),
      );
      setSession(context, session);
      return context.json({ ended: session.ended });
    });

    this.#app.post(`${TWO_STEP_PATH}/start`, (context) =>
      context.json(this.#auth.twoStepSettings.start(context.get("signedIn"))),
    );

    this.#app.post(`${TWO_STEP_PATH}/on`, async (context) => {
      const code = Requests.stringField(
        await Requests.jsonBody(context),
        "code",
      );
      return context.json({
        codes: this.#auth.twoStepSettings.turnOn(
          context.get("signedIn"),
          code,
          context.get("place"),
        ),
      });
    });

    this.#app.post(`${TWO_STEP_PATH}/codes`, (context) =>
      context.json({
        codes: this.#auth.twoStepSettings.renewCodes(
          context.get("signedIn"),
          context.get("place"),
        ),
      }),
    );

    this.#app.post(`${TWO_STEP_PATH}/off`, (context) => {
      const signedIn = context.get("signedIn");
      this.#auth.twoStepSettings.turnOff(
        signedIn,
        signedIn.user.id,
        context.get("place"),
      );
      return context.json({ on: false });
    });

    this.#app.post(`${RECOVERY_EMAIL_PATH}/propose`, async (context) => {
      const address = Requests.stringField(
        await Requests.jsonBody(context),
        "address",
      );
      await this.#auth.recovery.proposeEmail(context.get("signedIn"), address);
      return context.json({ sent: true });
    });

    this.#app.post(`${RECOVERY_EMAIL_PATH}/accept`, async (context) => {
      const code = Requests.stringField(
        await Requests.jsonBody(context),
        "code",
      );
      return context.json({
        address: this.#auth.recovery.acceptEmail(
          context.get("signedIn"),
          code,
          context.get("place"),
        ),
      });
    });

    this.#app.post(`${RECOVERY_EMAIL_PATH}/remove`, (context) => {
      this.#auth.recovery.removeEmail(
        context.get("signedIn"),
        context.get("place"),
      );
      return context.json({ address: null });
    });

    this.#app.post(`${ACCOUNT_PATH}/sessions/end`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      this.#auth.endDevice(context.get("signedIn"), id);
      return context.json({ ended: 1 });
    });

    this.#app.post(`${ACCOUNT_PATH}/sessions/end-others`, (context) => {
      const session = this.#auth.endOthers(
        context.get("signedIn"),
        context.get("place"),
      );
      setSession(context, session);
      return context.json({ ended: session.ended });
    });
  }
}
