/** @file What happens when an account is made. */

/** Called inside the transaction that creates a user, to seed their workspace. */
export type UserInitializer = (userId: string) => void;
