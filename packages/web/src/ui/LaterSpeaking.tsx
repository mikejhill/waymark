/** @file Stand-ins for speaking tasks. They are apart from the others, as quick add needs them and is itself needed there. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later, type StandIn } from "./Later.tsx";

const nothing: StandIn<object> = { waiting: () => <></>, missing: () => <></> };

export const SpeakButton = Later.part(
  async () => (await import("./SpeakButton.tsx")).SpeakButton,
  nothing,
);

export const Speaking = Later.part(
  async () => (await import("./Speaking.tsx")).Speaking,
  Later.layout,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
