# 0023. Focus for Today, and Falling Behind

Status: Accepted, 2026-12-30.

## Context

Today sorted by date, so a trivial task a month late stood above an urgent one from yesterday, and a
deadline showed there only when the task also had a date. Someone who fell behind had to give each
task another day by hand, and nothing said what to do first.

## Decision

- **Today sorts by what matters:** priority, then deadline, then date and time. Upcoming, and
  filters that ask for dates, stay in order of date. Filters that ask only for deadlines sort
  by those. Labels and other filters sort by priority, then date. A sorting that someone chose is kept.
- **A deadline is a reason to be on Today.** A task is there from its date or its deadline,
  whichever comes first. The daily plan goes by the same rule.
- **Focus is a mark for one day, apart from priority.** Priority says how much a task matters at
  all, and focus says what comes first today. It is kept as one personal setting with its day, so
  it expires by itself, works in shared projects without showing there, and adds nothing to the
  task or its history. A completed occurrence of a repeating task leaves it.
- **Late tasks move only when asked.** Reschedule moves all at once and leaves those whose deadline
  or repeat ends first, and what is in focus: that is for today. "One by One" goes through them in turn.
- **Skipping is not completing.** A repeating task can go on to its next date. If it was missed, that
  is the first date from today on.

## Alternatives Considered

| Option                               | Why not                                                               |
| ------------------------------------ | --------------------------------------------------------------------- |
| Moving late tasks to today overnight | Hides that they were late, and Today grows until it says nothing      |
| P1 as today's focus                  | Priorities would need changing back every day                         |
| Focus as a field of the task         | Everyone in a shared project would see it, and it would need clearing |
| A date-like token such as `*today`   | One more thing to learn in the line, for what lasts a day             |

## Consequences

When two devices change the focus of one day while offline, the change that arrives last wins. A
change made on an earlier day never replaces the focus of a later one. A skip names the date it
passes over, so it does nothing when that date was completed or skipped elsewhere.

Undoing a choice of focus counts as made when the choice was, and stays on its day. So a device that
undoes yesterday's choice late changes nothing about today. The focus holds about 190 tasks; one more
is refused, and nothing is let go of to make room.

A task given to someone else shows on Today while it is in your focus, because you chose it. The
daily plan leaves it out. An import does not take the focus of another account. `focus` works in
filters.
