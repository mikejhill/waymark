/**
 * @file Add up the packages' mutation reports: prints the share of changes that tests notice,
 * and writes the changes they miss to `reports/mutation.md`.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const PACKAGES = ["core", "sync"];
const NOTICED = new Set(["Killed", "Timeout"]);
const MISSED = new Set(["Survived", "NoCoverage"]);

/** True for a change that ran against the tests, or that none of them reach. */
function isTried({ status }) {
  return NOTICED.has(status) || MISSED.has(status);
}

/** What one package's report says, change by change. */
function mutantsOf(name) {
  const file = `packages/${name}/reports/mutation.json`;
  const { files } = JSON.parse(readFileSync(file, "utf8"));
  const mutants = Object.entries(files).flatMap(
    ([source, { source: text, mutants }]) =>
      mutants.map(({ status, location, replacement, mutatorName }) => ({
        status,
        where: `packages/${name}/${source.replaceAll("\\", "/")}:${String(location.start.line)}`,
        line: text.split("\n")[location.start.line - 1].trim(),
        change: (replacement ?? mutatorName).replaceAll(/\s+/g, " "),
      })),
  );
  // Half a report would look like a score.
  if (
    !mutants.some(isTried) ||
    mutants.some(({ status }) => status === "Pending")
  ) {
    throw new Error(`The report of ${name} is not complete`);
  }
  return mutants;
}

/** A piece of code in a Markdown line, cut when it is long. */
function code(text) {
  return `\`${text.replaceAll("`", "'").slice(0, 100)}\``;
}

const mutants = PACKAGES.flatMap(mutantsOf);
const missed = mutants.filter(({ status }) => MISSED.has(status));
const noticed = mutants.filter(({ status }) => NOTICED.has(status)).length;
const score = ((100 * noticed) / (noticed + missed.length)).toFixed(2);
mkdirSync("reports", { recursive: true });
writeFileSync(
  "reports/mutation.md",
  missed
    .map(
      ({ where, line, change }) =>
        `- ${where}: ${code(line)} with ${code(change)}\n`,
    )
    .join(""),
);
process.stdout.write(`${score}\n`);
