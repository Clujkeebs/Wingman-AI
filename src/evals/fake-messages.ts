// A Messages list for the fake iPad, laid out like the real one: rows at the left, the open conversation at the right.
import type { FakeIpad } from "../ictrl/fake-runner.js";

/** Puts these people in the list. Typing goes to the search field while it is in use. `lands`: which conversation a tap really opens. */
export function fakeMessages(ipad: FakeIpad, names: string[], opts: { open?: string; lands?: (tapped: string) => string; preview?: string } = {}) {
  const state = { open: opts.open ?? "", search: null as string | null, typed: "" };
  const app = ipad.apps.find(a => a.bundle === "com.apple.MobileSMS")!;
  app.screen = () => {
    const shown = state.search ? names.filter(n => n.toLowerCase().includes(state.search!.toLowerCase())) : names.slice(0, 8);
    return [
      { kind: "SearchField", label: "Search", ...(state.search ? { value: state.search } : {}), x: 10, y: 50, w: 300, h: 36, onTap: () => { state.search = ""; } },
      ...shown.flatMap((n, i) => [
        { kind: "Cell", label: `${n}, ${opts.preview ?? "See you there"}, 10:32`, x: 0, y: 100 + i * 80, w: 320, h: 78, onTap: () => { state.open = opts.lands ? opts.lands(n) : n; } },
        { kind: "StaticText", label: n, x: 60, y: 106 + i * 80, w: 140, h: 20 },
      ]),
      ...(state.open ? [{ kind: "StaticText", label: state.open, x: 700, y: 30, w: 120, h: 24 }, { kind: "TextField", label: "iMessage", x: 400, y: 770, w: 600, h: 40 }] : []),
    ];
  };
  const dispatch = ipad.dispatch.bind(ipad);
  ipad.dispatch = (method, p) => {
    if (method === "page_source" && ipad.foreground === app.bundle) return { ...dispatch(method, p), keyboard: { visible: state.search !== null } };
    if (method !== "type" || ipad.foreground !== app.bundle) return dispatch(method, p);
    if (state.search !== null) state.search += p.text ?? ""; else state.typed += p.text ?? "";
    return { typed: (p.text ?? "").length };
  };
  return state;
}
