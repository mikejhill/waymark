/** @file Public surface of the auth feature. */

export {
  AuthService,
  type AuthOptions,
  type CodeNeeded,
  type NewSession,
  type SecurityReport,
  type SessionUser,
  type SignedIn,
  type UserInitializer,
} from "./auth-service.js";
export { resetFromHost } from "./host-command.js";
export type { RecoveryMail } from "./password-resets.js";
export { Attempts, requireNoWait } from "./attempts.js";
export { PasswordHasher, WorkQueue } from "./password.js";
export { requireGoodPassword } from "./password-rules.js";
export { base32, totp } from "./totp.js";
export { deviceName, networkOf, plainAddress, type Place } from "./place.js";
export type { Alert, SecurityEvent, SendAlert } from "./security-log.js";
export type { Device } from "./sessions.js";
