/** @file Public surface of the sync feature. */

export { HttpTransport } from "./http-transport.js";
export { IdbStorage } from "./idb-storage.js";
export {
  OfflineError,
  ServerError,
  type ChangeSet,
  type CodeNeeded,
  type NewSession,
  type Seen,
  type Device,
  type Person,
  type SecurityEvent,
  type SecurityReport,
  type RecoveryEmailStatus,
  type TwoStepSetup,
  type TwoStepStatus,
  type PushRegistration,
  type SendResult,
  type SessionInfo,
  type SessionUser,
  type Saved,
  type Snapshot,
  type SnapshotStorage,
  type Timers,
  type Transport,
  type UserMemory,
  type ApiToken,
  type BackupReport,
  type ImportSummary,
  type TokenAccess,
  type MailAddresses,
  type Webhook,
  type WebhookAction,
} from "./ports.js";
export type { LostChange } from "./lost-change.js";
export {
  SyncEngine,
  type DispatchResult,
  type EngineOptions,
  type SyncState,
  type SyncStatus,
  type UndoResult,
} from "./sync-engine.js";
export { findSession, LocalUserMemory } from "./session-start.js";
export { newId } from "./new-id.js";
