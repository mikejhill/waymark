/** @file The routes behind an account's Security page: its devices, its password, and what happened. */

import type { AuthService, NewSession } from "../auth/index.js";

import { jsonBody, stringField, type App, type AppContext } from "./request.js";

/** Where these routes are. */
export const ACCOUNT_PATH = "/api/account";
/** Where two-step sign-in is turned on and off; all of it needs the password again. */
export const TWO_STEP_PATH = `${ACCOUNT_PATH}/two-step`;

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
