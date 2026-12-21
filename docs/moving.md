# Moving to Waymark

Open Settings, choose Your Data, then pick the file under Import. Waymark works out what kind it is. Importing
adds to what is there and never changes it, so importing a file twice makes two copies.

| File                                        | Where to get it                                  | What comes over                                                                                  |
| ------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| A CSV file, or a ZIP with one for each list | The export or backup of most task managers       | Each file is a project named after it, with sections, sub-tasks, and dates                       |
| A CSV table with a column naming the list   | A TickTick backup, or an Asana project export    | Each list is a project, with folders, sections, sub-tasks, repeats, tags, and what was completed |
| JSON from Trello                            | The board's menu, under Print, Export, and Share | The board is a project and its lists are sections, with checklists and comments                  |
| JSON from Google Tasks                      | Google Takeout; import the ZIP, or `Tasks.json`  | Each list is a project, with sub-tasks, days, and what was completed                             |
| iCalendar (`.ics`) with to-dos              | Any app that keeps to-dos in a calendar          | The calendar is a project, with repeats, categories, and priorities                              |

- A list called Inbox goes to your Inbox.
- Labels lose spaces and the characters `@`, `#`, `{`, and `}`, since a task line could not hold them.
- A date or repeat that Waymark cannot say the same way is written in the task's description.
- Who a task was given to is written in its description, too.
- So are the days a calendar's repeat leaves out or adds, and alarms that Waymark cannot say the
  same way. Times move from the time zone in the file to yours. A repeating
  task names the one it had, since clocks may change on other days there.
- Archived Trello cards stay behind, and attached files become links.
- A description that is too long goes on in a comment.
- Sub-tasks deeper than Waymark's four levels move up to the fourth.
- Under Left Out, Settings lists each file in a ZIP that could not be read, and counts lines and
  calendar events that hold no task.

Apps change their exports. If a file does not come over as it should, please
[open an issue](https://github.com/mikejhill/waymark/issues) with a few of its lines, after
taking out anything private.

## CSV Columns

A CSV file needs a first line that names its columns, and one of them must be Title, Content,
Task, Name, or Summary. These are read when they are there: Type (`task`, `section`, or `note`),
Description, Indent, Date, Deadline, Duration, Reminders, Priority, Labels, and Assignee.
Without a column for them, dates, labels, and priorities are read from the title, as in a task
line. To add a file to a project you already have, use Import CSV in the project's menu.
