/** @file The routes behind an account's Security page: its devices, its password, and what happened. */

import type { AuthService, NewSession } from "../auth/index.js";

import { jsonBody, stringField, type App, type AppContext } from "./request.js";

/** Where these routes are. */
export const ACCOUNT_PATH = "/api/account";
const RESET_PATH = "/api/reset";
/** Where two-step sign-in is turned on and off; all of it needs the password again. */
export const TWO_STEP_PATH = `${ACCOUNT_PATH}/two-step`;
/** Where the address that gets password links is changed; that needs the password again too. */
export const RECOVERY_EMAIL_PATH = `${ACCOUNT_PATH}/recovery-email`;

/** Add the routes for someone who forgot their password, which need no session. */
export function resetRoutes(app: App, auth: AuthService): void {
  app.post(`${RESET_PATH}/ask`, async (context) => {
    const name = stringField(await jsonBody(context), "name");
    auth.askForReset(name, context.get("place"));
    return context.json({ asked: true });
  });

  app.post(`${RESET_PATH}/check`, async (context) => {
    const token = stringField(await jsonBody(context), "token");
    return context.json({ name: auth.resetName(token) });
  });

  app.post(RESET_PATH, async (context) => {
    const body = await jsonBody(context);
    await auth.resetPassword(
      stringField(body, "token"),
      stringField(body, "password"),
      context.get("place"),
    );
    return context.json({ reset: true });
  });
}

/** Add the routes that show and change how an account is protected. */
export function accountRoutes(
  app: App,
  auth: AuthService,
  setSession: (context: AppContext, session: NewSession) => void,
): void {
  app.get(`${ACCOUNT_PATH}/security`, (context) =>
    context.json(auth.report(context.get("signedIn"))),
  );

  app.post(`${ACCOUNT_PATH}/confirm`, async (context) => {
    const password = stringField(await jsonBody(context), "password");
    await auth.confirm(context.get("signedIn"), password);
    return context.json({ confirmed: true });
  });

  app.post(`${ACCOUNT_PATH}/password`, async (context) => {
    const body = await jsonBody(context);
    const session = await auth.changePassword(
      context.get("signedIn"),
      stringField(body, "current"),
      stringField(body, "next"),
      context.get("place"),
    );
    setSession(context, session);
    return context.json({ ended: session.ended });
  });

  app.post(`${TWO_STEP_PATH}/start`, (context) =>
    context.json(auth.startTwoStep(context.get("signedIn"))),
  );

  app.post(`${TWO_STEP_PATH}/on`, async (context) => {
    const code = stringField(await jsonBody(context), "code");
    return context.json({
      codes: auth.turnOnTwoStep(
        context.get("signedIn"),
        code,
        context.get("place"),
      ),
    });
  });

  app.post(`${TWO_STEP_PATH}/codes`, (context) =>
    context.json({
      codes: auth.renewRecoveryCodes(
        context.get("signedIn"),
        context.get("place"),
      ),
    }),
  );

  app.post(`${TWO_STEP_PATH}/off`, (context) => {
    const signedIn = context.get("signedIn");
    auth.turnOffTwoStep(signedIn, signedIn.user.id, context.get("place"));
    return context.json({ on: false });
  });

  app.post(`${RECOVERY_EMAIL_PATH}/propose`, async (context) => {
    const address = stringField(await jsonBody(context), "address");
    await auth.proposeRecoveryEmail(context.get("signedIn"), address);
    return context.json({ sent: true });
  });

  app.post(`${RECOVERY_EMAIL_PATH}/accept`, async (context) => {
    const code = stringField(await jsonBody(context), "code");
    return context.json({
      address: auth.acceptRecoveryEmail(
        context.get("signedIn"),
        code,
        context.get("place"),
      ),
    });
  });

  app.post(`${RECOVERY_EMAIL_PATH}/remove`, (context) => {
    auth.removeRecoveryEmail(context.get("signedIn"), context.get("place"));
    return context.json({ address: null });
  });

  app.post(`${ACCOUNT_PATH}/sessions/end`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    auth.endDevice(context.get("signedIn"), id);
    return context.json({ ended: 1 });
  });

  app.post(`${ACCOUNT_PATH}/sessions/end-others`, (context) => {
    const session = auth.endOthers(
      context.get("signedIn"),
      context.get("place"),
    );
    setSession(context, session);
    return context.json({ ended: session.ended });
  });
}
