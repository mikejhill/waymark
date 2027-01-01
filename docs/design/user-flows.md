# User Flows

Status: Accepted, 2026-12-18. The paths people take most, the fewest steps each may need, and
where each may go wrong. A change to the interface is checked against these first. The promises
they rest on are in the [UX contract](ux-contract.md).

## How Often Each Flow Happens

| Flow               | How often        | Budget                                      |
| ------------------ | ---------------- | ------------------------------------------- |
| Capture a thought  | Many times a day | One key, the text, Enter                    |
| Work through Today | Many times a day | One press per task                          |
| Catch up           | When behind      | Two presses for all, or one press per task  |
| Change one task    | Several a day    | Two presses per field                       |
| Find a task        | Several a day    | One key, a few letters, Enter               |
| Triage the Inbox   | Daily            | Hands stay on the keyboard, or on the mouse |
| Plan the week      | Weekly           | One drag per task, or per group of tasks    |
| Tidy up a project  | Monthly          | Reachable from the project's own menu       |
| Change a setting   | Rarely           | One page, no hunting                        |

What happens often is always visible. What happens monthly is in a menu. What happens rarely is
in Settings.

## 1. Capture a Thought

```mermaid
flowchart LR
  A[Any page] -->|q, or Add Task| B[Quick add over the page]
  B --> C[Type one line]
  C -->|Enter| D[Saved, back where you were]
  C -->|Ctrl Enter| B
  C -->|Tab| E[Write a description]
  E -->|Ctrl Enter, or Add| D
```

- The panel says where the task will go before Enter is pressed.
- It starts from the highlighted item: its project, section, day, or label. Escape clears the
  highlight, and then it starts from the page.
- Inside a list, the line at the end of each project and section adds in place, and stays open
  for the next one. The arrows stop at these lines as they do at tasks.
- A task is added right below another with N, or from that one's menu.
- A sub-task is added from its parent's row, with Shift Q, the + on the row, or a hold.
- An unfinished line is kept when the panel is closed.

## 2. Work Through Today

```mermaid
flowchart LR
  A[Today] --> G[Focus] --> B[Overdue, then today, most urgent first]
  B -->|Check, or e| C[Struck through, then fades]
  C --> B
  C -->|Undo, or Ctrl Z| B
  B -->|Not today| D[Date picker] --> B
  B -->|This first, or f| G
  B -->|Fallen behind| H{How much is late?}
  H -->|Little| R[Review: one by one] --> B
  H -->|Much| S[Reschedule: another day for all] --> B
```

- Focus holds the few tasks chosen for today, whatever their dates. It is empty again tomorrow.
  Until something is chosen, up to three tasks are offered: deadlines first, then P1.
- A deadline that is today or missed is on Today even without a date.
- Nothing moves to another day by itself. Reschedule leaves tasks whose deadline would be missed,
  as they need a decision and not only a later date.
- Review asks about one task at a time, missed deadlines first. After two weeks it suggests
  removing the date.
- The task that was pressed last is highlighted, and keys act on it. The pointer alone changes nothing.

## 3. Triage the Inbox

```mermaid
flowchart LR
  A[Inbox] --> B{One task or several?}
  B -->|One| C[Open it: set date, project, priority]
  B -->|Several| D[Select with x, Ctrl, or Shift]
  D --> E[Bar: Schedule, Move, Priority, Label]
  D --> F[Drag them all to a project]
  C --> A
  E --> A
  F --> A
```

- A selection ends when its action is done, or with Escape.
- Enter edits a title in its row, so a list is tidied without opening anything.
- The [keyboard](keyboard.md) page says how the keys fit together.

## 4. Change One Task

```mermaid
flowchart LR
  A[Press a task, or o] --> B[Details beside the list]
  B --> C[Press a field] --> D[Pick, or type a phrase] --> B
  B -->|Edit as text| E[The whole task as one line] --> B
```

- Each field shows its value, or says what can be added. Nothing needs syntax.
- The list stays visible, and pressing another task switches to it.
- Each field has a key, such as `d` for the date, which opens the same menu a press does.

## 5. Find Something

```mermaid
flowchart LR
  A[Any page] -->|"/"| B[Type a few letters]
  B --> C[Tasks, places, then commands]
  C -->|Enter on a task| D[Its details open]
  C -->|Run as filter| E[Every match as a list] --> F[Save as Filter]
```

- A filter can also be written in Manage, or in the sidebar once there is one: a name, then a query such as `today & @home`.

## 6. Plan the Week

Upcoming, as a list, a board, or a calendar, with what is late folded at the top. Drag one task or the selected ones to a day, or
pick an exact date. Day headings use the reader's own date format.

## 7. Finish a Project

Archive from the project's menu. Its page stays readable and says that its tasks are hidden from
every other view. New tasks cannot be added until it is unarchived, which takes one press. The
project leaves the sidebar and is listed in Manage, under Archived Projects.

## 8. Set Up

Settings holds everything that is set once: appearance, dates, notifications, people, data, and
integrations. Each section has its own address, so help and messages can link to it.
