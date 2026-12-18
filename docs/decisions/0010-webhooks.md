# 0010. Webhooks Come from the History, in Order, and Stay Off the Private Network

Status: Accepted, 2026-12-18

## Context

Programs that react to tasks would have to ask the API over and over. A webhook turns that
around, but the server then makes requests to addresses people type in, and has to decide
what counts as an event and what to do when nobody answers.

## Decision

- **An event is an entry of the history.** The history already records each thing a person
  did once, whoever did it and by whatever means, and knows who may see it.
- **Messages carry the same records as the API**, so a program learns one set of fields.
- **They are kept with the change itself**, in the same transaction, so a restart loses none.
- **One at a time, in order, for each webhook.** A failed message holds back the rest until it
  arrives or the webhook is turned off, two days later. A program that sees `completed` has
  always seen `added`.
- **Signed as Standard Webhooks describes**, so existing libraries can check them.
- **Only the owner may use private addresses.** The owner's home automation is a main reason to
  have webhooks, and the owner can reach that network anyway. For everyone else the server
  refuses private addresses when it connects, after the name is looked up, so a name cannot
  change its meaning in between.

## Alternatives Considered

| Option                            | Why not                                                               |
| --------------------------------- | --------------------------------------------------------------------- |
| A message for every changed field | Dragging one task could send dozens; the history already sums them up |
| Trying each message on its own    | Order is lost, and a program would have to sort out stale messages    |
| Private addresses for nobody      | Rules out home automation, the most likely use on a home server       |
| Private addresses for everyone    | A guest could make the server poke at devices on the owner's network  |

## Consequences

The secret that signs messages has to be stored as it is, unlike a token. A program that
answers one message with an error holds up the rest, so it should answer first and work later.
