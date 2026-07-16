import { Window } from "happy-dom";

const happyWindow = new Window({ url: "http://localhost/" });

Object.defineProperties(globalThis, {
  window: { value: happyWindow, configurable: true },
  document: { value: happyWindow.document, configurable: true },
  navigator: { value: happyWindow.navigator, configurable: true },
  HTMLElement: { value: happyWindow.HTMLElement, configurable: true },
  HTMLButtonElement: { value: happyWindow.HTMLButtonElement, configurable: true },
  SVGElement: { value: happyWindow.SVGElement, configurable: true },
  Node: { value: happyWindow.Node, configurable: true },
  MutationObserver: { value: happyWindow.MutationObserver, configurable: true },
  getComputedStyle: { value: happyWindow.getComputedStyle.bind(happyWindow), configurable: true },
});
