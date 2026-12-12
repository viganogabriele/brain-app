import { MetaSchema } from "@brain/shared";

export const metaFixture = MetaSchema.parse({
  version: 4,
  vaultName: "Example vault",
  today: "2026-10-20",
  timezone: "UTC",
  collections: [
    {
      name: "books",
      folder: "reading/books",
      label: "Books",
      icon: "book-open",
      color: "teal",
      titleField: null,
      summary: [],
      fields: [],
      views: [{ type: "table", sort: null }],
      doneField: null,
      template: null,
      count: 4,
      declared: true,
    },
    {
      name: "recipes",
      folder: "recipes",
      label: "Recipes",
      icon: "unknown-icon",
      color: "amber",
      titleField: null,
      summary: [],
      fields: [],
      views: [{ type: "table", sort: null }],
      doneField: null,
      template: null,
      count: 3,
      declared: true,
    },
  ],
  notesCount: 6,
  problemCount: 2,
  sync: {
    state: "idle",
    remote: true,
    lastPullAt: null,
    lastPushAt: null,
    ahead: 0,
    conflictFiles: [],
    message: null,
  },
  agent: { enabled: false, providers: [] },
});

export class FakeEventSource extends EventTarget {
  closed = false;
  readyState = 1;
  readonly url: string;

  constructor(url: string) {
    super();
    this.url = url;
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: string) {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }
  /** What the browser does when the server refuses the stream (a 401): it stops retrying. */
  refuse() {
    this.readyState = 2;
    this.dispatchEvent(new Event("error"));
  }
}

export function mediaAt(width: number): typeof window.matchMedia {
  return (query) => ({
    matches: query.includes("max-width")
      ? width < 768
      : width >= (query.includes("1024") ? 1024 : 768),
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => true,
  });
}

export class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
