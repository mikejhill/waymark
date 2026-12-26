/** @file Password hashing with Argon2id, in a self-describing string format; reads older scrypt hashes too. */

import {
  argon2,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type Argon2Parameters,
} from "node:crypto";

import { HttpError } from "../shared/errors.ts";

const KEY_LENGTH = 32;
/** The second recommended option of RFC 9106, for when 2 GiB of memory for each hash is too much. */
const COST = { memory: 65_536, passes: 3, parallelism: 4 } as const;
/** How every hash made now begins; any other is made again at the next sign-in. */
const CURRENT = `argon2id$${String(COST.memory)}$${String(COST.passes)}$${String(COST.parallelism)}$`;

/** How many hashes are worked out at once, and how many can wait, so that a flood cannot take the server. */
const AT_ONCE = 2;
const CAN_WAIT = 40;

/** Lets a few pieces of slow work run at a time and turns more away once too many wait. */
export class WorkQueue {
  readonly #atOnce: number;
  readonly #canWait: number;
  readonly #waiting: (() => void)[] = [];
  #running = 0;

  constructor(atOnce: number, canWait: number) {
    this.#atOnce = atOnce;
    this.#canWait = canWait;
  }

  /**
   * Run some work when it is its turn.
   * @throws HttpError when too much waits already.
   */
  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.#running >= this.#atOnce) {
      if (this.#waiting.length >= this.#canWait) {
        throw new HttpError(
          429,
          "tooManyRequests",
          "The server is busy; try again in a moment",
          5,
        );
      }
      // Whoever finishes hands its place over, so the count stays as it is.
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    } else {
      this.#running++;
    }
    try {
      return await work();
    } finally {
      const next = this.#waiting.shift();
      if (next === undefined) {
        this.#running--;
      } else {
        next();
      }
    }
  }
}

/** Promise wrapper for `crypto.argon2`. */
async function argon2id(parameters: Argon2Parameters): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2("argon2id", parameters, (error, key) => {
      if (error === null) {
        resolve(key);
      } else {
        reject(error);
      }
    });
  });
}

/** What a password hashes to with Argon2id. */
async function argon2Key(
  password: string,
  nonce: Buffer,
  cost: { memory: number; passes: number; parallelism: number },
): Promise<Buffer> {
  return argon2id({
    // The same letters can be typed as different code points on another keyboard.
    message: password.normalize("NFC"),
    nonce,
    tagLength: KEY_LENGTH,
    ...cost,
  });
}

/** What a password hashes to with scrypt, as before Waymark 1.7. */
async function scryptKey(
  password: string,
  salt: Buffer,
  [cost, blockSize, parallelization]: readonly [number, number, number],
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      KEY_LENGTH,
      { cost, blockSize, parallelization, maxmem: 128 * 1024 * 1024 },
      (error, key) => {
        if (error === null) {
          resolve(key);
        } else {
          reject(error);
        }
      },
    );
  });
}

/** Hashes and checks passwords, a few at a time. */
export class PasswordHasher {
  readonly #queue = new WorkQueue(AT_ONCE, CAN_WAIT);
  /** The hash of a password nobody has, for a name nobody has. */
  #nobody: Promise<string> | null = null;

  /** Hash a password as `argon2id$memory$passes$parallelism$salt$hash`. */
  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await this.#queue.run(async () =>
      argon2Key(password, salt, COST),
    );
    return `${CURRENT}${salt.toString("base64url")}$${key.toString("base64url")}`;
  }

  /**
   * Check a password against a stored hash, in constant time. Without one it takes as long and is
   * never right, so that the time does not tell which names have an account.
   */
  async verify(password: string, stored: string | null): Promise<boolean> {
    const [scheme, a, b, c, salt, hash] = (
      stored ?? (await this.#nobodysHash())
    ).split("$");
    if (salt === undefined || hash === undefined) {
      return false;
    }
    const cost = [Number(a), Number(b), Number(c)] as const;
    const nonce = Buffer.from(salt, "base64url");
    const expected = Buffer.from(hash, "base64url");
    const actual = await this.#queue.run(async () =>
      scheme === "argon2id"
        ? argon2Key(password, nonce, {
            memory: cost[0],
            passes: cost[1],
            parallelism: cost[2],
          })
        : scryptKey(password, nonce, cost),
    );
    return (
      actual.length === expected.length &&
      timingSafeEqual(actual, expected) &&
      stored !== null
    );
  }

  /** Whether a stored hash was made in an older way than hashes are now. */
  isOutdated(stored: string): boolean {
    return !stored.startsWith(CURRENT);
  }

  /** Work out the stand-in hash once; a failure is not kept. */
  #nobodysHash(): Promise<string> {
    this.#nobody ??= this.hash(randomBytes(16).toString("hex")).catch(
      (error: unknown) => {
        this.#nobody = null;
        throw error;
      },
    );
    return this.#nobody;
  }
}
