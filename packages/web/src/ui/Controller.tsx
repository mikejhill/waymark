/** @file What the workspace screen offers its children: run commands, navigate, and select tasks. */

import type {
  Attachment,
  DayTally,
  HistoryFilter,
  HistoryPage,
  Role,
  Task,
} from "@waymark/core";
import type { Command } from "@waymark/sync";
import { createContext, useContext } from "react";

import type { PushDevice } from "../push/index.ts";
import type {
  ApiToken,
  AssistApi,
  MailAddresses,
  NewToken,
  Person,
  SecurityReport,
  SessionUser,
  TokenScope,
  TwoStepSetup,
  Webhook,
  WebhookAction,
} from "../sync/index.ts";
import type { ActionContext, ViewRef } from "../workspace/index.ts";
import type { Drafts } from "./drafts.ts";
import type { RowWork } from "./RowWork.tsx";

/** How a command run is announced. */
export interface RunOptions {
  /** Skip the undo toast, for frequent actions such as adding a task. */
  readonly silent?: boolean;
}

/** What the app can ask about the server's email. */
export interface MailActions {
  /** Whether the server can send email. */
  readonly configured: () => Promise<boolean>;
  /** Email a test message to the account's address. */
  readonly test: () => Promise<void>;
}

/** What the app can do with the calendar feed link. */
export interface FeedActions {
  /** Whether a link works now. */
  readonly active: () => Promise<boolean>;
  /** Make a link, replacing any earlier one; returns its path. */
  readonly create: () => Promise<string>;
  /** Stop the link from working. */
  readonly remove: () => Promise<void>;
}

/** What the app can do with the tokens other programs use. */
export interface TokenActions {
  /** The account's tokens, oldest first. */
  readonly list: () => Promise<readonly ApiToken[]>;
  /** Make a token. */
  readonly create: (
    name: string,
    scopes: readonly TokenScope[],
    days: number | null,
  ) => Promise<NewToken>;
  /** Give a token another secret, which stops the earlier one. */
  readonly rotate: (id: string) => Promise<NewToken>;
  /** Stop a token from working. */
  readonly revoke: (id: string) => Promise<void>;
}

/** What the app can do with the addresses that turn email into tasks. */
export interface MailInActions {
  /** The addresses, and whether there is a mailbox at all. */
  readonly list: () => Promise<MailAddresses>;
  /** Make an address that adds tasks to a project. */
  readonly create: (projectId: string) => Promise<void>;
  /** Stop an address from adding tasks. */
  readonly remove: (address: string) => Promise<void>;
  /** Look for new email now. */
  readonly check: () => Promise<void>;
}

/** What the app can do with the addresses that are told what happens. */
export interface WebhookActions {
  /** The account's webhooks, oldest first. */
  readonly list: () => Promise<readonly Webhook[]>;
  /** Make a webhook; returns the secret that signs its messages. */
  readonly create: (url: string, topics: readonly string[]) => Promise<string>;
  /** Remove a webhook, turn it back on, or post a test message to it. */
  readonly act: (id: string, action: WebhookAction) => Promise<void>;
}

/** What the app can do to protect the account. */
export interface SecurityActions {
  /** The devices that are signed in, and what happened lately. */
  readonly report: () => Promise<SecurityReport>;
  /** Give the password again, before a step that needs it. */
  readonly confirm: (password: string) => Promise<void>;
  /** Change the password; returns how many other devices that signed out. */
  readonly changePassword: (current: string, next: string) => Promise<number>;
  /** Make a secret for an authenticator app, which a code then has to prove. */
  readonly startTwoStep: () => Promise<TwoStepSetup>;
  /** Ask for a code from now on; returns the recovery codes. */
  readonly turnOnTwoStep: (code: string) => Promise<readonly string[]>;
  /** Replace the recovery codes; returns the new ones. */
  readonly renewRecoveryCodes: () => Promise<readonly string[]>;
  /** Stop asking for a code. */
  readonly turnOffTwoStep: () => Promise<void>;
  /** Send a code to an address that is to get links that set a new password. */
  readonly proposeRecoveryEmail: (address: string) => Promise<void>;
  /** Give that code back; returns the address, which is in use from then on. */
  readonly acceptRecoveryEmail: (code: string) => Promise<string>;
  /** Send no more links by email. */
  readonly removeRecoveryEmail: () => Promise<void>;
  /** Sign another device out. */
  readonly endSession: (id: string) => Promise<void>;
  /** Sign out everywhere else; returns how many devices that were. */
  readonly endOthers: () => Promise<number>;
}

/** What the app can do with the people on the server. */
export interface PeopleActions {
  /** Everyone with an account. */
  readonly list: () => Promise<readonly Person[]>;
  /** Add someone before they come in; returns their id. */
  readonly add: (name: string) => Promise<string>;
  /** Say which Home Assistant user someone who has not come in yet is. */
  readonly tie: (id: string, homeAssistantId: string) => Promise<void>;
  /** Make an invite, to the account of someone who was added or to a new one; returns its secret. */
  readonly invite: (id?: string) => Promise<string>;
  /** Stop asking someone for a code when they sign in, as they lost what makes it. */
  readonly turnOffTwoStep: (id: string) => Promise<void>;
  /** Make a link that sets someone's password; returns its secret. */
  readonly makeReset: (id: string) => Promise<string>;
  /** Remove a person and everything in their account. */
  readonly remove: (id: string) => Promise<void>;
}

/** Who shares a project. Each change is synced before its promise resolves. */
export interface SharingActions {
  /** Share a project with someone. */
  readonly add: (
    projectId: string,
    userId: string,
    role: Role,
  ) => Promise<void>;
  /** Change someone's role. */
  readonly setRole: (
    projectId: string,
    userId: string,
    role: Role,
  ) => Promise<void>;
  /** Take the project away from someone, or leave it. */
  readonly remove: (projectId: string, userId: string) => Promise<void>;
}

/** Read one page of the history from the server. */
type ReadHistory = (filter: HistoryFilter) => Promise<HistoryPage>;

/** Read how many tasks the user completed, by day and project, from the server. */
type ReadCompletions = () => Promise<readonly DayTally[]>;

/** What the server can do for the screens, by what it is about. */
export interface Services {
  /** Store a file to attach to a comment. */
  readonly upload: (file: File) => Promise<Attachment>;
  /** Push notifications on this device. */
  readonly push: PushDevice;
  /** Email from the server. */
  readonly mail: MailActions;
  /** The calendar feed link. */
  readonly feed: FeedActions;
  /** Tokens for other programs. */
  readonly tokens: TokenActions;
  /** Addresses that turn email into tasks. */
  readonly mailIn: MailInActions;
  /** Addresses that are told what happens. */
  readonly webhooks: WebhookActions;
  /** Speaking tasks, and finding them by meaning. */
  readonly assist: AssistApi;
  /** What happened, from the server. */
  readonly history: ReadHistory;
  /** What the user completed, from the server. */
  readonly completions: ReadCompletions;
  /** What protects the account. */
  readonly security: SecurityActions;
  /** The people on this server. */
  readonly people: PeopleActions;
  /** Who shares each project. */
  readonly sharing: SharingActions;
}

/** Actions shared by every part of the workspace screen. */
export interface Controller extends Services {
  /** Who is signed in. */
  readonly user: SessionUser;

  /** A fresh action context for building commands. */
  readonly context: () => ActionContext;
  /** Apply commands; a label makes the action undoable and shows it in a toast. */
  readonly run: (
    commands: readonly Command[],
    label: string | null,
    options?: RunOptions,
  ) => boolean;
  readonly navigate: (ref: ViewRef) => void;
  readonly openTask: (taskId: string | null) => void;
  readonly selectTask: (taskId: string | null) => void;
  /** Select a task for the keys, whatever the pointer was on or was marked before. */
  readonly aimAt: (taskId: string | null) => void;
  /** Add a task to the bulk marks, or take it out. */
  readonly toggleMark: (taskId: string) => void;
  /** Whether any task is marked, so that a tap of a finger marks another. */
  readonly marking: () => boolean;
  /** The tasks that go along when one is dragged: all the marked ones, if it is among them. */
  readonly inHand: (taskId: string) => readonly Task[];
  /** Type in a row of the list, or stop with null. */
  readonly workOn: (work: RowWork | null) => void;
  readonly notify: (message: string) => void;
  /** Lines left unfinished. */
  readonly drafts: Drafts;
}

/** The controller from context. */
// eslint-disable-next-line no-restricted-syntax -- React shares a context by the constant that holds it
export const ControllerContext = createContext<Controller | null>(null);

/** The workspace controller. */
export function useController(): Controller {
  const controller = useContext(ControllerContext);
  if (controller === null) {
    throw new Error("useController needs a ControllerContext provider");
  }
  return controller;
}
