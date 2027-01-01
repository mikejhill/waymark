/** @file Makes the services of a running server from its settings, and connects them. */

import path from "node:path";

import { ApiService } from "../api/index.ts";
import { ArchiveService } from "../archive/index.ts";
import { AssistService, HttpModels, SecretBox } from "../assist/index.ts";
import { AuthService } from "../auth/index.ts";
import { BackupService } from "../backups/index.ts";
import { FeedService } from "../feed/index.ts";
import { DiskBlobs, FileService } from "../files/index.ts";
import { HistoryService } from "../history/index.ts";
import { WaymarkApp, type ApiCertificate, type App } from "../http/index.ts";
import { ImapMailbox, InboundService } from "../inbound/index.ts";
import { MailService, SmtpSender } from "../mail/index.ts";
import { PeopleService } from "../people/index.ts";
import { PushService, WebPushSender } from "../push/index.ts";
import { PhoneReminders, ReminderService } from "../reminders/index.ts";
import type { Clock } from "../shared/clock.ts";
import type { ServerConfig } from "../shared/config.ts";
import type { Logger } from "../shared/logger.ts";
import { SharingService } from "../sharing/index.ts";
import { SqliteStore } from "../store/index.ts";
import { TlsFiles } from "../tls/index.ts";
import { TokenService } from "../tokens/index.ts";
import { HttpWebhookSender, WebhookService } from "../webhooks/index.ts";
import { WorkspaceService } from "../workspace/index.ts";
import { Notifier } from "./notifier.ts";

/** What `Services` works with. */
export interface ServicesDependencies {
  readonly config: ServerConfig;
  readonly clock: Clock;
  readonly logger: Logger;
}

/** Every service of one server, connected to the others. */
export class Services {
  static readonly #projectUrl = "https://github.com/mikejhill/waymark";

  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly webhooks: WebhookService;
  readonly files: FileService;
  readonly backups: BackupService;
  readonly auth: AuthService;
  readonly reminders: ReminderService;
  readonly inbound: InboundService;

  readonly #config: ServerConfig;
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #push: PushService;
  readonly #mail: MailService;
  readonly #api: ApiService;
  readonly #tokens: TokenService;

  constructor({ config, clock, logger }: ServicesDependencies) {
    this.#config = config;
    this.#clock = clock;
    this.#logger = logger;
    this.store = new SqliteStore(config.dataDir);
    this.workspace = new WorkspaceService(this.store, clock);
    this.#push = this.#makePush();
    this.#mail = this.#makeMail();
    this.webhooks = new WebhookService({
      store: this.store,
      workspace: this.workspace,
      sender: new HttpWebhookSender(),
      clock,
    });
    const notifier = new Notifier({
      push: this.#push,
      mail: this.#mail,
      store: this.store,
      logger,
    });
    this.reminders = this.#makeReminders(notifier);
    const filesDir = path.join(config.dataDir, "files");
    this.files = new FileService({
      store: this.store,
      blobs: new DiskBlobs(filesDir),
      clock,
    });
    this.backups = this.#makeBackups(filesDir);
    this.auth = this.#makeAuth(notifier);
    this.#api = new ApiService({
      store: this.store,
      workspace: this.workspace,
      files: this.files,
      clock,
    });
    this.#tokens = new TokenService(this.store, clock);
    this.inbound = this.#makeInbound();
    this.workspace.transactions.onActivity((actorId, entries) => {
      this.webhooks.happened(actorId, entries);
    });
    this.workspace.transactions.onNews((userId, notifications) => {
      notifier.deliver(userId, notifications);
    });
  }

  /** The web server's routes on top of these services. */
  app(version: string): App {
    const history = new HistoryService(this.store, this.workspace);
    const sharing = new SharingService({
      store: this.store,
      workspace: this.workspace,
      clock: this.#clock,
    });
    return WaymarkApp.create({
      history,
      api: this.#api,
      inbound: this.inbound,
      tokens: this.#tokens,
      webhooks: this.webhooks,
      archive: new ArchiveService({
        store: this.store,
        workspace: this.workspace,
        files: this.files,
        history,
        clock: this.#clock,
      }),
      assist: new AssistService({
        store: this.store,
        workspace: this.workspace,
        models: new HttpModels(),
        secrets: new SecretBox(this.#config.dataDir),
      }),
      backups: this.backups,
      auth: this.auth,
      workspace: this.workspace,
      files: this.files,
      push: this.#push,
      mail: this.#mail,
      phoneReminders: new PhoneReminders(
        this.workspace,
        this.reminders,
        this.#clock,
      ),
      feed: new FeedService({
        store: this.store,
        workspace: this.workspace,
        clock: this.#clock,
        publicUrl: this.#config.publicUrl,
      }),
      people: new PeopleService({
        store: this.store,
        workspace: this.workspace,
        files: this.files,
        sharing,
        clock: this.#clock,
      }),
      sharing,
      logger: this.#logger,
      webDir: this.#config.webDir,
      secureCookies: this.#config.secureCookies,
      behindProxy: this.#config.behindProxy,
      homeAssistantProxy: this.#config.homeAssistantProxy,
      // Not with a certificate of its own making, which would bind every other site on the same host
      // to HTTPS; and behind a proxy, that is for the proxy to say.
      strictTransport: this.#config.tls?.kind === "files",
      apiCertificate: () => this.#apiCertificate(),
      version,
    });
  }

  /** The public API alone, for a port of its own. */
  apiApp(version: string): App {
    return WaymarkApp.createApi({
      api: this.#api,
      tokens: this.#tokens,
      logger: this.#logger,
      version,
    });
  }

  /** What a program needs to know about the API's certificate. */
  #apiCertificate(): ApiCertificate {
    const tls = this.#config.api?.tls ?? this.#config.tls;
    if (tls === null) {
      return { fingerprint: null, names: [] };
    }
    const files = new TlsFiles(tls, this.#clock);
    return { fingerprint: files.madeFingerprint(), names: files.ownNames() };
  }

  /** Push notifications, with an address that push services can reach someone at. */
  #makePush(): PushService {
    const { publicUrl } = this.#config;
    // Push services accept only an https contact, so a plain http address cannot be used.
    const contact =
      publicUrl?.startsWith("https:") === true
        ? publicUrl
        : Services.#projectUrl;
    return new PushService({
      store: this.store,
      sender: new WebPushSender(contact),
      clock: this.#clock,
    });
  }

  /** Email, when a mail server is set. */
  #makeMail(): MailService {
    const { smtp, publicUrl } = this.#config;
    return new MailService({
      sender: smtp === null ? null : new SmtpSender(smtp),
      workspace: this.workspace,
      clock: this.#clock,
      publicUrl,
      onError: (error) => {
        this.#logger.failed("Could not send email", error);
      },
    });
  }

  /** Reminders, which also go to webhooks. */
  #makeReminders(notifier: Notifier): ReminderService {
    return new ReminderService({
      store: this.store,
      workspace: this.workspace,
      clock: this.#clock,
      deliver: (userId, notifications) => {
        notifier.deliver(userId, notifications);
        this.webhooks.reminded(userId, notifications);
      },
    });
  }

  /** Daily backups. */
  #makeBackups(filesDir: string): BackupService {
    return new BackupService({
      store: this.store,
      options: { filesDir, ...this.#config.backups },
      clock: this.#clock,
      onMissing: (files) => {
        this.#logger.log(
          "error",
          "Attached files are missing from the backup",
          {
            files,
          },
        );
      },
    });
  }

  /** Accounts, with alerts for their owners. */
  #makeAuth(notifier: Notifier): AuthService {
    return new AuthService({
      store: this.store,
      clock: this.#clock,
      options: {
        initialize: (userId) => {
          this.workspace.initialize(userId);
        },
        overHttps: this.#config.secureCookies,
        recoveryMail: this.#mail,
        onError: (error) => {
          notifier.alertFailed(error);
        },
        sendAlert: (...alert) => {
          notifier.alert(...alert);
        },
      },
    });
  }

  /** Tasks from email, when a mailbox is set. */
  #makeInbound(): InboundService {
    const { inbound } = this.#config;
    return new InboundService({
      store: this.store,
      workspace: this.workspace,
      api: this.#api,
      files: this.files,
      clock: this.#clock,
      mail:
        inbound === null
          ? null
          : { mailbox: new ImapMailbox(inbound), pattern: inbound.pattern },
      onError: (error) => {
        this.#logger.failed("Could not add a task from an email", error);
      },
    });
  }
}
