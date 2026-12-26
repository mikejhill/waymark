/** @file Templates to begin with. */

import type { TemplateRow } from "@waymark/core";

import { TemplateText } from "./template-text.ts";

/** A template that comes with the app. */
export interface Starter {
  readonly name: string;
  readonly rows: readonly TemplateRow[];
}

/** Templates to begin with. */
export class Starters {
  /** Templates to start with, and to show what one can say. */
  static readonly all: readonly Starter[] = [
    {
      name: "Weekly Review",
      rows: TemplateText.read(
        `## Look back
Finish or move what is overdue today
Note what went well today
## Look ahead
Read through next week's calendar today
Choose three things that matter most today p1
Empty the inbox today`,
      ),
    },
    {
      name: "Trip",
      rows: TemplateText.read(
        `## Plan
Choose dates and a budget today p1
Book transport in 3 days
Book a place to stay in 3 days
Check passports and visas in 7 days
## Pack
Make a packing list in 14 days
  Chargers and adapters
  Medicine
  Documents
## Leave
Water the plants in 21 days
Check in for the journey in 21 days at 9am`,
      ),
    },
    {
      name: "Moving House",
      rows: TemplateText.read(
        `## Eight Weeks Before
Compare three moving companies today p1
Give notice on the old place in 3 days p1
Sort what to keep, sell, and give away in 7 days
## Four Weeks Before
Order boxes and tape in 28 days
Tell people the new address in 30 days
  Bank
  Employer
  Post office
Move electricity, water, and internet in 35 days
## Last Week
Pack a bag for the first night in 50 days
Read the meters in 55 days
## Moving Day
Walk through the old place in 56 days
Hand over the keys in 56 days`,
      ),
    },
    {
      name: "Event",
      rows: TemplateText.read(
        `## Decide
Agree on the date, place, and budget today p1
Write the guest list in 2 days
## Prepare
Book the place in 5 days
Send the invitations in 7 days
Plan food and drinks in 14 days
Confirm who is coming in 21 days
## On the Day
Set up in 30 days at 10am
## Afterwards
Send thank-you notes in 32 days`,
      ),
    },
  ];
}
