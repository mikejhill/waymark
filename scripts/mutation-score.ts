/**
 * @file Add up the packages' mutation reports: prints the share of changes that tests notice,
 * and writes the changes they miss to `reports/mutation.md`.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

/** One change to the code, as Stryker's report has it. */
interface ReportedMutant {
  readonly status: string;
  readonly mutatorName: string;
  readonly replacement?: string;
  readonly location: { readonly start: { readonly line: number } };
}

/** What Stryker's report has about one source file. */
interface ReportedFile {
  readonly source: string;
  readonly mutants: readonly ReportedMutant[];
}

/** One change to the code, with where it is and what it does. */
interface Mutant {
  readonly status: string;
  readonly where: string;
  readonly line: string;
  readonly change: string;
}

/** The mutation report of one package. */
class PackageReport {
  static readonly #noticed: ReadonlySet<string> = new Set([
    "Killed",
    "Timeout",
  ]);
  static readonly #missed: ReadonlySet<string> = new Set([
    "Survived",
    "NoCoverage",
  ]);

  /** Changes that could not be tried, or were left out on purpose. */
  static readonly #leftOut: ReadonlySet<string> = new Set([
    "CompileError",
    "RuntimeError",
    "Ignored",
  ]);

  readonly #mutants: readonly Mutant[];

  constructor(mutants: readonly Mutant[]) {
    this.#mutants = mutants;
  }

  /** Read the report that the last run in a package left; half a report is refused, as it would look like a score. */
  static read(name: string): PackageReport {
    const file = `packages/${name}/reports/mutation.json`;
    const json = readFileSync(file, "utf8");
    const mutants = Object.entries(PackageReport.#filesIn(json)).flatMap(
      ([source, { source: code, mutants: reported }]) =>
        reported.map((mutant): Mutant => {
          const { line } = mutant.location.start;
          const text = code.split("\n")[line - 1];
          if (text === undefined) {
            throw new Error(
              `The report of ${name} names line ${String(line)} of ${source}, which has fewer`,
            );
          }
          const change = mutant.replacement ?? mutant.mutatorName;
          return {
            status: mutant.status,
            where: `packages/${name}/${source.replaceAll("\\", "/")}:${String(line)}`,
            line: text.trim(),
            change: change.replaceAll(/\s+/g, " "),
          };
        }),
    );
    const report = new PackageReport(mutants);
    if (
      report.noticed + report.missed.length === 0 ||
      !mutants.every(({ status }) => PackageReport.#isDone(status))
    ) {
      throw new Error(`The report of ${name} is not complete`);
    }
    return report;
  }

  /** How many changes made a test fail. */
  get noticed(): number {
    return this.#mutants.filter(({ status }) =>
      PackageReport.#noticed.has(status),
    ).length;
  }

  /** The changes that no test noticed or reached. */
  get missed(): readonly Mutant[] {
    return this.#mutants.filter(({ status }) =>
      PackageReport.#missed.has(status),
    );
  }

  /** Whether a change has its result; one still pending or without a known status does not. */
  static #isDone(status: string): boolean {
    return [
      PackageReport.#noticed,
      PackageReport.#missed,
      PackageReport.#leftOut,
    ].some((known) => known.has(status));
  }

  /** The files in a report. */
  static #filesIn(text: string): Readonly<Record<string, ReportedFile>> {
    const report: unknown = JSON.parse(text);
    if (typeof report !== "object" || report === null || !("files" in report)) {
      throw new TypeError("A mutation report must list files");
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Stryker writes it by its published schema
    return report.files as Readonly<Record<string, ReportedFile>>;
  }
}

/** Adds up the reports and says what tests miss. */
class MutationScore {
  static readonly #packages: readonly string[] = ["core", "sync"];

  /** Print the score and write the list of changes that tests miss. */
  static run(): void {
    const reports = MutationScore.#packages.map((name) =>
      PackageReport.read(name),
    );
    const missed = reports.flatMap((report) => report.missed);
    const noticed = reports.reduce((sum, report) => sum + report.noticed, 0);
    const lines = missed.map(
      ({ where, line, change }) =>
        `- ${where}: ${MutationScore.#code(line)} with ${MutationScore.#code(change)}\n`,
    );
    mkdirSync("reports", { recursive: true });
    writeFileSync("reports/mutation.md", lines.join(""));
    const score = (100 * noticed) / (noticed + missed.length);
    process.stdout.write(`${score.toFixed(2)}\n`);
  }

  /** A piece of code in a Markdown line, cut when it is long. */
  static #code(text: string): string {
    return `\`${text.replaceAll("`", "'").slice(0, 100)}\``;
  }
}

MutationScore.run();
