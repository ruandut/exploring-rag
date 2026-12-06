// The walkthrough beside the sign-in form (spec 0016).
import type { Locator, Page } from "playwright";

export class Walkthrough {
  page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  get region(): Locator {
    return this.page.getByRole("region", { name: "A look inside RAG Lab" });
  }

  get tabs(): Locator {
    return this.region.getByRole("tablist", { name: "Screens" }).getByRole("tab");
  }

  tab(name: string): Locator {
    return this.region.getByRole("tab", { name, exact: true });
  }

  /** The screen's name, from the selected dot. */
  async current(): Promise<string> {
    return (await this.region.getByRole("tab", { selected: true }).getAttribute("aria-label"))!;
  }

  /** The one screenshot not hidden from assistive tech: the one on show. */
  get shownImage(): Locator {
    return this.region.getByRole("img");
  }

  get caption(): Locator {
    return this.region.getByRole("heading", { level: 3 });
  }
}
