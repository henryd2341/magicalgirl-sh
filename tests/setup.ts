import "@testing-library/jest-dom/vitest";
import { beforeEach, vi } from "vitest";

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: vi.fn(),
});

// jsdom has no media-query engine. Individual viewport tests supply their own matches.
window.matchMedia ??= (media) => Object.assign(new EventTarget(), {
  media, matches: false, onchange: null, addListener() {}, removeListener() {},
  dispatchEvent: () => true,
});

// jsdom does not implement element layout observation; geometry is exercised in Playwright.
beforeEach(() => vi.stubGlobal("ResizeObserver", class {
  observe() {}
  unobserve() {}
  disconnect() {}
}));
