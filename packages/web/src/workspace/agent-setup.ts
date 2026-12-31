/** @file How another program is set up with a token: where the API is, and the command line client's commands. */

/** What the page and the server say about reaching the API. */
export interface ApiPlace {
  /** The page's own origin, such as `https://tasks.example.com`. */
  readonly origin: string;
  /** Whether the API has a port of its own, because Home Assistant is what answers at the page's. */
  readonly inHomeAssistant: boolean;
  /** The fingerprint of a certificate that Waymark made, or null when devices trust it already. */
  readonly fingerprint: string | null;
}

/** Writes what to run where a script or an agent is to use Waymark. */
export class AgentSetup {
  static readonly #apiPath = "/api/v1";
  /** What the Home Assistant app calls its API port, and Home Assistant's usual name at home. */
  static readonly #homePort = 29296;
  static readonly #homeName = "homeassistant.local";
  /** Names and addresses on a home network or this computer, rather than on the internet. */
  static readonly #atHome = new RegExp(
    [
      String.raw`^[^.[\]]+$`,
      String.raw`\.(?:local|lan|home|internal|home\.arpa)$`,
      String.raw`^(?:10|127|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01]))\.[\d.]+$`,
      String.raw`^\[(?:::1|f[cd][\da-f]{2}:.*|fe[89ab][\da-f]:.*)\]$`,
    ].join("|"),
  );

  /** The address programs send requests to. */
  static address({ origin, inHomeAssistant }: ApiPlace): string {
    if (!inHomeAssistant) {
      return `${origin}${AgentSetup.#apiPath}`;
    }
    const { hostname } = new URL(origin);
    const host = AgentSetup.#atHome.test(hostname)
      ? hostname
      : AgentSetup.#homeName;
    return `https://${host}:${String(AgentSetup.#homePort)}${AgentSetup.#apiPath}`;
  }

  /** The commands, one on each line. The token is not among them: signing in asks for it. */
  static commands(place: ApiPlace): string {
    const address = AgentSetup.address(place);
    const { protocol, host, hostname, origin } = new URL(address);
    // The latest, as an older one that uv kept may not know these commands.
    const client = "uvx codapact-waymark@latest";
    return [
      // The client refuses private addresses until a person allows the server.
      ...(AgentSetup.#atHome.test(hostname)
        ? [`${client} trust allow-private ${origin}`]
        : []),
      ...(place.fingerprint === null || protocol !== "https:"
        ? []
        : [`${client} trust add ${host} ${place.fingerprint}`]),
      `${client} --base-url ${address} auth login`,
      `${client} skill install --dir ~/.agents/skills`,
    ].join("\n");
  }
}
