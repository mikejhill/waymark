/** @file The routes for the people with an account here. */

import type { AuthService } from "../auth/index.ts";
import type { PeopleService } from "../people/index.ts";
import { PEOPLE_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** What `PeopleRoutes` works with. */
export interface PeopleRoutesDependencies {
  readonly app: App;
  readonly people: PeopleService;
  readonly auth: AuthService;
}

/** The routes for the people with an account here. */
export class PeopleRoutes {
  readonly #app: App;
  readonly #people: PeopleService;
  readonly #auth: AuthService;

  constructor({ app, people, auth }: PeopleRoutesDependencies) {
    this.#app = app;
    this.#people = people;
    this.#auth = auth;
  }

  /** Add the routes that list, add, invite, and remove people. */
  add(): void {
    this.#app.get(PEOPLE_PATH, (context) =>
      context.json({ people: this.#people.list(context.get("user").id) }),
    );

    this.#app.post(`${PEOPLE_PATH}/two-step-off`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      this.#auth.twoStepSettings.turnOff(
        context.get("signedIn"),
        id,
        context.get("place"),
      );
      return context.json({ on: false });
    });

    this.#app.post(`${PEOPLE_PATH}/reset`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      return context.json({
        token: this.#auth.recovery.makeLink(
          context.get("signedIn"),
          id,
          context.get("place"),
        ),
      });
    });

    this.#app.post(`${PEOPLE_PATH}/invite`, async (context) => {
      const id = Requests.optionalField(await Requests.jsonBody(context), "id");
      return context.json({
        token: this.#people.invite(context.get("user").id, id),
      });
    });

    this.#app.post(`${PEOPLE_PATH}/add`, async (context) => {
      const name = Requests.stringField(
        await Requests.jsonBody(context),
        "name",
      );
      return context.json({
        person: this.#people.add(context.get("user").id, name),
      });
    });

    this.#app.post(`${PEOPLE_PATH}/home-assistant`, async (context) => {
      const body = await Requests.jsonBody(context);
      this.#people.tie(
        context.get("user").id,
        Requests.stringField(body, "id"),
        Requests.stringField(body, "homeAssistantId").trim(),
      );
      return context.json({ tied: true });
    });

    this.#app.post(`${PEOPLE_PATH}/remove`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      await this.#people.remove(context.get("user").id, id);
      return context.json({ removed: true });
    });
  }
}
