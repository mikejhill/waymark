/** @file What the signed-in user's server can do for the screens. */

import type { PushDevice } from "../push/index.ts";
import type { SyncEngine, Transport } from "../sync/index.ts";
import type {
  FeedActions,
  MailActions,
  MailInActions,
  PeopleActions,
  SecurityActions,
  Services,
  SharingActions,
  TokenActions,
  WebhookActions,
} from "./Controller.tsx";
import type { DataActions } from "./DataSettings.tsx";

/** What the services work with. */
interface AccountServicesDependencies {
  readonly transport: Transport;
  readonly engine: SyncEngine;
  readonly push: PushDevice;
}

/** Offers the server's functions to the screens, by what they are about. */
export class AccountServices implements Services {
  readonly push: PushDevice;
  readonly upload: Services["upload"];
  readonly history: Services["history"];
  readonly completions: Services["completions"];
  readonly mail: MailActions;
  readonly feed: FeedActions;
  readonly tokens: TokenActions;
  readonly mailIn: MailInActions;
  readonly webhooks: WebhookActions;
  readonly assist: Services["assist"];
  readonly security: SecurityActions;
  readonly people: PeopleActions;
  readonly sharing: SharingActions;
  /** Taking everything out, and putting it back. */
  readonly data: DataActions;
  readonly #transport: Transport;
  readonly #engine: SyncEngine;

  constructor({ transport, engine, push }: AccountServicesDependencies) {
    this.#transport = transport;
    this.#engine = engine;
    this.push = push;
    this.upload = async (file) => transport.data.upload(file, file.name);
    this.history = async (filter) => transport.data.history(filter);
    this.completions = async () => transport.data.completions();
    this.mail = {
      configured: async () => transport.push.mailConfigured(),
      test: async () => transport.push.mailTest(),
    };
    this.feed = {
      active: async () => transport.integrations.feedActive(),
      create: async () => transport.integrations.feedCreate(),
      remove: async () => transport.integrations.feedRemove(),
    };
    this.tokens = {
      list: async () => transport.integrations.tokens(),
      create: async (name, access, days) =>
        transport.integrations.createToken(name, access, days),
      rotate: async (id) => transport.integrations.rotateToken(id),
      revoke: async (id) => transport.integrations.revokeToken(id),
    };
    this.webhooks = {
      list: async () => transport.integrations.webhooks(),
      create: async (url, topics) =>
        transport.integrations.createWebhook(url, topics),
      act: async (id, action) =>
        transport.integrations.webhookAction(id, action),
    };
    this.assist = transport.assist;
    this.people = {
      list: async () => transport.people.people(),
      add: async (name) => transport.people.addPerson(name),
      tie: async (id, homeAssistantId) =>
        transport.people.tiePerson(id, homeAssistantId),
      invite: async (id) => transport.people.invite(id),
      turnOffTwoStep: async (id) => transport.people.turnOffTwoStepFor(id),
      makeReset: async (id) => transport.people.makeReset(id),
      remove: async (id) => transport.people.removePerson(id),
    };
    this.mailIn = this.#mailInActions();
    this.security = this.#securityActions();
    this.sharing = this.#sharingActions();
    this.data = this.#dataActions();
  }

  /** The addresses that turn email into tasks. */
  #mailInActions(): MailInActions {
    const transport = this.#transport;
    return {
      list: async () => transport.integrations.mailAddresses(),
      create: async (projectId) =>
        transport.integrations.createMailAddress(projectId),
      remove: async (address) =>
        transport.integrations.removeMailAddress(address),
      check: async () => {
        await transport.integrations.checkMail();
        await this.#engine.sync();
      },
    };
  }

  /** What protects the account. */
  #securityActions(): SecurityActions {
    const transport = this.#transport;
    return {
      report: async () => transport.account.security(),
      confirm: async (password) => transport.account.confirmPassword(password),
      changePassword: async (current, next) =>
        transport.account.changePassword(current, next),
      startTwoStep: async () => transport.account.startTwoStep(),
      turnOnTwoStep: async (code) => transport.account.turnOnTwoStep(code),
      renewRecoveryCodes: async () => transport.account.renewRecoveryCodes(),
      turnOffTwoStep: async () => transport.account.turnOffTwoStep(),
      proposeRecoveryEmail: async (address) =>
        transport.account.proposeRecoveryEmail(address),
      acceptRecoveryEmail: async (code) =>
        transport.account.acceptRecoveryEmail(code),
      removeRecoveryEmail: async () => transport.account.removeRecoveryEmail(),
      endSession: async (id) => transport.account.endSession(id),
      endOthers: async () => transport.account.endOtherSessions(),
    };
  }

  /** Who shares each project; each change is there once its promise resolves. */
  #sharingActions(): SharingActions {
    const transport = this.#transport;
    return {
      add: async (projectId, userId, role) => {
        await transport.people.addMember(projectId, userId, role);
        await this.#syncAfterChange();
      },
      setRole: async (projectId, userId, role) => {
        await transport.people.setRole(projectId, userId, role);
        await this.#syncAfterChange();
      },
      remove: async (projectId, userId) => {
        await transport.people.removeMember(projectId, userId);
        await this.#syncAfterChange();
      },
    };
  }

  /** Imports and backups. */
  #dataActions(): DataActions {
    const transport = this.#transport;
    return {
      import: async (file) => {
        const added = await transport.data.importArchive(file);
        await this.#syncAfterChange();
        return added;
      },
      backups: async () => transport.data.backups(),
      makeBackup: async () => transport.data.makeBackup(),
    };
  }

  /** Read what the server changed by itself. A sync already running may have read it before, so run one more. */
  async #syncAfterChange(): Promise<void> {
    await this.#engine.sync();
    await this.#engine.sync();
  }
}
