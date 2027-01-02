/** @file What is wrong with how a page is drawn. It runs in the page, so it uses nothing from outside this class. */

/** The text of one block: its letters, and where its lines are. */
interface Lines {
  letters: number;
  readonly tops: number[];
}

/** Finds what scrolls sideways, is cut off or covered, or is squeezed to a few letters on a line. */
export class PageLook {
  /** Everything that is wrong, each once, in a few words. */
  static async problems(): Promise<string[]> {
    await PageLook.#drawn();
    return [
      ...new Set([
        ...PageLook.#sideways(),
        ...PageLook.#tooWide(),
        ...PageLook.outside(),
        ...PageLook.#controls().flatMap((one) => [
          ...PageLook.#cutOff(one),
          ...PageLook.#covered(one),
        ]),
        ...PageLook.#squeezed(),
      ]),
    ];
  }

  /** What lies over the page, and is not all on the screen. */
  static outside(): string[] {
    return PageLook.#all(
      ".menu-card:not(.row-field *), .row-field, .panel-frame, .toast, .bulk-bar, .tab-bar, [role=dialog]",
    )
      .filter((one) => {
        const { left, right, top, bottom } = one.getBoundingClientRect();
        return (
          Math.min(left, top) < -1 ||
          right > window.innerWidth + 1 ||
          bottom > window.innerHeight + 1
        );
      })
      .map((one) => `outside the screen: ${PageLook.#nameOf(one)}`);
  }

  /** Wait until the page is drawn at its new width, with nothing on its way any more. */
  static async #drawn(): Promise<void> {
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(resolve);
      });
    });
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getComputedTiming().endTime !== Infinity) {
        animation.finish();
      }
    }
  }

  /** What is meant to be moved sideways. */
  static #wide(): string {
    return ".board, .table-scroll, .cal-hours, .cal-month, .tabs, pre";
  }

  /** What a finding calls an element: its tag, its classes, and how its name starts. */
  static #nameOf(one: Element): string {
    const words = one.getAttribute("aria-label") ?? one.textContent;
    const looks = one.getAttribute("class") ?? "";
    return `${one.tagName.toLowerCase()}.${looks} "${words.trim().slice(0, 40)}"`;
  }

  /** Every match that can be seen. */
  static #all(selector: string): Element[] {
    return [...document.querySelectorAll(selector)].filter((one) =>
      one.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    );
  }

  /** Whether one box sticks out of another at a side. */
  static #sticksOut(box: DOMRect, edges: DOMRect): boolean {
    return box.left < edges.left - 1 || box.right > edges.right + 1;
  }

  /** Pages, panels, and dialogs that can be moved sideways. */
  static #sideways(): string[] {
    return PageLook.#all("html, main, aside, .panel, [role=dialog], .menu-card")
      .filter((one) => one.scrollWidth > one.clientWidth + 1)
      .map((one) => `scrolls sideways: ${PageLook.#nameOf(one)}`);
  }

  /** What may be moved sideways, but is itself not all on the page. */
  static #tooWide(): string[] {
    return PageLook.#all(`main :is(${PageLook.#wide()})`)
      .filter((one) => {
        const page = one.closest("main");
        return (
          page !== null &&
          PageLook.#sticksOut(
            one.getBoundingClientRect(),
            page.getBoundingClientRect(),
          )
        );
      })
      .map((one) => `wider than the page: ${PageLook.#nameOf(one)}`);
  }

  /** Every control that can be seen: in the dialog, if one is open. */
  static #controls(): Element[] {
    const dialog = document.querySelector("[role=dialog]") ?? document.body;
    return PageLook.#all(
      "button, a[href], input:not([type=hidden]), select, textarea, kbd",
    ).filter((one) => {
      const { width, height } = one.getBoundingClientRect();
      return (
        width >= 2 &&
        height >= 2 &&
        dialog.contains(one) &&
        one.closest(`.visually-hidden, ${PageLook.#wide()}`) === null
      );
    });
  }

  /** A control that the edge of something around it, or of the screen, cuts off. */
  static #cutOff(one: Element): string[] {
    const box = one.getBoundingClientRect();
    if (box.left < -1 || box.right > window.innerWidth + 1) {
      return [`off the screen: ${PageLook.#nameOf(one)}`];
    }
    let around = one.parentElement;
    while (around !== null) {
      const { overflowX, position } = getComputedStyle(around);
      if (
        overflowX !== "visible" &&
        PageLook.#sticksOut(box, around.getBoundingClientRect())
      ) {
        return [`cut off: ${PageLook.#nameOf(one)}`];
      }
      around = position === "fixed" ? null : around.parentElement;
    }
    return [];
  }

  /** A control with another one on it. */
  static #covered(one: Element): string[] {
    const { left, top, width, height } = one.getBoundingClientRect();
    const over = document
      .elementFromPoint(left + width / 2, top + height / 2)
      ?.closest("button, a[href], input, select, textarea");
    const isOver =
      over instanceof Element &&
      !over.contains(one) &&
      !one.contains(over) &&
      // What stays in place covers what scrolls under it, and is meant to.
      PageLook.#layerOf(one) === PageLook.#layerOf(over);
    return isOver
      ? [`covered: ${PageLook.#nameOf(one)} by ${PageLook.#nameOf(over)}`]
      : [];
  }

  /** What an element is in that stays in place, if anything. */
  static #layerOf(one: Element): Element | null {
    let at: Element | null = one;
    while (at !== null && getComputedStyle(at).position !== "fixed") {
      at = at.parentElement;
    }
    return at;
  }

  /** Text on three or more lines with fewer than twelve letters on each. */
  static #squeezed(): string[] {
    return [...PageLook.#blocks()]
      .filter(
        ([, { letters, tops }]) =>
          tops.length >= 3 && letters / tops.length < 12,
      )
      .map(
        ([block, { letters, tops }]) =>
          `squeezed to ${(letters / tops.length).toFixed(1)} letters a line: ${PageLook.#nameOf(block)}`,
      );
  }

  /** The lines of every block of text. What is in a day of the calendar is left out: a day is narrow by nature. */
  static #blocks(): Map<Element, Lines> {
    const left = "textarea, select, .visually-hidden, .cal-task";
    const shown = new Set(PageLook.#all("body *"));
    const blocks = new Map<Element, Lines>();
    const texts = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      const block = PageLook.#blockOf(node);
      if (block !== null && shown.has(block) && block.closest(left) === null) {
        const lines = blocks.get(block) ?? { letters: 0, tops: [] };
        PageLook.#addTo(lines, node);
        blocks.set(block, lines);
      }
    }
    return blocks;
  }

  /** The block a text is in, whatever words in it stand out. */
  static #blockOf(text: Node): Element | null {
    let block = text.parentElement;
    while (block !== null && getComputedStyle(block).display === "inline") {
      block = block.parentElement;
    }
    return block;
  }

  /** Count the letters of a text, and the lines it is on. */
  static #addTo(lines: Lines, text: Node): void {
    const words = text.textContent?.trim() ?? "";
    if (words === "") {
      return;
    }
    lines.letters += words.length;
    const range = document.createRange();
    range.selectNodeContents(text);
    for (const { top, height } of range.getClientRects()) {
      if (height > 0 && !lines.tops.some((each) => Math.abs(each - top) < 9)) {
        lines.tops.push(top);
      }
    }
  }
}
