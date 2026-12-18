/** @file Save text the app made as a file on the user's device. */

/** A file name that every system accepts, from a name a person chose. */
function safeName(name: string): string {
  return name.replace(/[^\p{L}\p{N} ._-]+/gu, " ").trim() || "list";
}

/** Download text as a file. */
export function downloadText(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName(name);
  link.click();
  URL.revokeObjectURL(url);
}
