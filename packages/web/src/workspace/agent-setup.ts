/** @file How another program is set up with a token: where the API is, and the command line client's commands. */

/** What the page and the server say about reaching the API. */
export interface ApiPlace {
  /** The page's own origin, such as `https://tasks.example.com`. */
  readonly origin: string;
  /** Whether the API has a port of its own, because Home Assistant is what answers at the page's. */
  readonly inHomeAssistant: boolean;
  /** The fingerprint of a certificate that Waymark made, or null when devices trust it already. */
  readonly fingerprint: string | null;
  /** The names that the owner's own certificate for the API is for, if it has one. */
  readonly names: readonly string[];
}

/** What to run, in this order. A person answers what the first two ask, so none has more to fill in. */
export interface SetupCommands {
  /** Asks to allow a server at home, and for the token. */
  readonly signIn: string;
  /** Asks to trust a certificate that Waymark made, and tries the token. */
  readonly check: string;
  /** Puts the skill where most agents look for one. */
  readonly skill: string;
}

/** Writes what to run where a script or an agent is to use Waymark. */
export class AgentSetup {
  static readonly #apiPath = "/api/v1";
  /** What the Home Assistant app calls its API port, and Home Assistant's usual name at home. */
  static readonly #homePort = 29296;
  static readonly #homeName = "homeassistant.local";
  /** Where Nabu Casa leads to Home Assistant from outside, and to no other port. */
  static readonly #tunnel = /\.nabu\.casa$/;

  /** The address programs send requests to. */
  static address({ origin, inHomeAssistant, names }: ApiPlace): string {
    if (!inHomeAssistant) {
      return `${origin}${AgentSetup.#apiPath}`;
    }
    const { hostname } = new URL(origin);
    const host = AgentSetup.#covers(names, hostname)
      ? hostname
      : (names.find((name) => !name.startsWith("*")) ??
        (AgentSetup.#tunnel.test(hostname) ? AgentSetup.#homeName : hostname));
    return `https://${host}:${String(AgentSetup.#homePort)}${AgentSetup.#apiPath}`;
  }

  /** Whether a certificate for these names is good for this one. A star stands for one part. */
  static #covers(names: readonly string[], hostname: string): boolean {
    return (
      names.includes(hostname) ||
      names.includes(hostname.replace(/^[^.]+/, "*"))
    );
  }

  /** The commands, each on its own. The token is not among them: signing in asks for it. */
  static commands(place: ApiPlace): SetupCommands {
    // The latest, as an older one that uv kept may ask for less, and so stop an agent later.
    const client = "uvx codapact-waymark@latest";
    return {
      signIn: `${client} --base-url ${AgentSetup.address(place)} auth login`,
      check: `${client} doctor`,
      skill: `${client} skill install --dir ~/.agents/skills`,
    };
  }
}
