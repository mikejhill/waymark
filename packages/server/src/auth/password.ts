/** @file Password hashing with Argon2id, in a self-describing string format; reads older scrypt hashes too. */

import {
  argon2,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type Argon2Parameters,
} from "node:crypto";

import { HttpError } from "../shared/errors.ts";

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

/** Derives keys from passwords, slowly on purpose. */
class KeyDerivation {
  static readonly #keyLength = 32;

  /** What a password hashes to with Argon2id. */
  static async argon2(
    password: string,
    nonce: Buffer,
    cost: { memory: number; passes: number; parallelism: number },
  ): Promise<Buffer> {
    return KeyDerivation.#argon2id({
      // The same letters can be typed as different code points on another keyboard.
      message: password.normalize("NFC"),
      nonce,
      tagLength: KeyDerivation.#keyLength,
      ...cost,
    });
  }

  /** What a password hashes to with scrypt, as before Waymark 1.7. */
  static async scrypt(
    password: string,
    salt: Buffer,
    [cost, blockSize, parallelization]: readonly [number, number, number],
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      scrypt(
        password,
        salt,
        KeyDerivation.#keyLength,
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

  /** Promise wrapper for `crypto.argon2`. */
  static async #argon2id(parameters: Argon2Parameters): Promise<Buffer> {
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
}

/** Hashes and checks passwords, a few at a time. */
export class PasswordHasher {
  /** The second recommended option of RFC 9106, for when 2 GiB of memory for each hash is too much. */
  static readonly #cost = {
    memory: 65_536,
    passes: 3,
    parallelism: 4,
  } as const;
  /** How every hash made now begins; any other is made again at the next sign-in. */
  static readonly #current = `argon2id$${String(PasswordHasher.#cost.memory)}$${String(PasswordHasher.#cost.passes)}$${String(PasswordHasher.#cost.parallelism)}$`;
  /** How many hashes are worked out at once, and how many can wait, so that a flood cannot take the server. */
  static readonly #atOnce = 2;
  static readonly #canWait = 40;

  readonly #queue = new WorkQueue(
    PasswordHasher.#atOnce,
    PasswordHasher.#canWait,
  );
  /** The hash of a password nobody has, for a name nobody has. */
  #nobody: Promise<string> | null = null;

  /** Hash a password as `argon2id$memory$passes$parallelism$salt$hash`. */
  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await this.#queue.run(async () =>
      KeyDerivation.argon2(password, salt, PasswordHasher.#cost),
    );
    return `${PasswordHasher.#current}${salt.toString("base64url")}$${key.toString("base64url")}`;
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
        ? KeyDerivation.argon2(password, nonce, {
            memory: cost[0],
            passes: cost[1],
            parallelism: cost[2],
          })
        : KeyDerivation.scrypt(password, nonce, cost),
    );
    return (
      actual.length === expected.length &&
      timingSafeEqual(actual, expected) &&
      stored !== null
    );
  }

  /** Whether a stored hash was made in an older way than hashes are now. */
  static isOutdated(stored: string): boolean {
    return !stored.startsWith(PasswordHasher.#current);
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
