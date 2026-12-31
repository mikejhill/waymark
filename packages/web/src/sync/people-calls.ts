/** @file Works with the others who have an account, over HTTP. */

import type { Role } from "@waymark/core";

import type { HttpClient } from "./http-client.ts";
import type { PeopleApi, Person } from "./ports.ts";

/** Works with the others who have an account. */
export class PeopleCalls implements PeopleApi {
  readonly #client: HttpClient;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** Everyone with an account. */
  async people(): Promise<readonly Person[]> {
    return (
      await this.#client.request<{ people: Person[] }>("GET", "/api/people")
    ).people;
  }

  /** Add someone before they come in; returns their id. */
  async addPerson(name: string): Promise<string> {
    return (
      await this.#client.request<{ person: Person }>(
        "POST",
        "/api/people/add",
        { name },
      )
    ).person.id;
  }

  /** Say which Home Assistant user someone who has not come in yet is. */
  async tiePerson(id: string, homeAssistantId: string): Promise<void> {
    await this.#client.request("POST", "/api/people/home-assistant", {
      id,
      homeAssistantId,
    });
  }

  /** Make an invite, to the account of someone who was added or to a new one; returns its secret. */
  async invite(id?: string): Promise<string> {
    return (
      await this.#client.request<{ token: string }>(
        "POST",
        "/api/people/invite",
        id === undefined ? {} : { id },
      )
    ).token;
  }

  /** Make a link that sets someone's password; returns its secret. */
  async makeReset(id: string): Promise<string> {
    return (
      await this.#client.request<{ token: string }>(
        "POST",
        "/api/people/reset",
        {
          id,
        },
      )
    ).token;
  }

  /** Remove a person and everything in their account. */
  async removePerson(id: string): Promise<void> {
    await this.#client.request("POST", "/api/people/remove", { id });
  }

  /** Stop asking someone else for a code. */
  async turnOffTwoStepFor(id: string): Promise<void> {
    await this.#client.request("POST", "/api/people/two-step-off", { id });
  }

  /** Share a project with someone. */
  async addMember(
    projectId: string,
    userId: string,
    role: Role,
  ): Promise<void> {
    await this.#client.request("POST", "/api/members/add", {
      projectId,
      userId,
      role,
    });
  }

  /** Change someone's role in a project. */
  async setRole(projectId: string, userId: string, role: Role): Promise<void> {
    await this.#client.request("POST", "/api/members/role", {
      projectId,
      userId,
      role,
    });
  }

  /** Take a project away from someone, or leave it. */
  async removeMember(projectId: string, userId: string): Promise<void> {
    await this.#client.request("POST", "/api/members/remove", {
      projectId,
      userId,
    });
  }
}
