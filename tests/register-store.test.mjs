import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = (await import("react")).default;
const { createRoot } = await import("react-dom/client");
const { create } = await import("zustand");
const { Screen, useRegisterStore, useScreens, useScreenSystem } = await import("../dist/index.js");

const h = React.createElement;
const roots = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await React.act(async () => root.unmount());
});

/** Mounts outside act() so a render loop runs freely instead of hanging the flush. */
async function mount(node) {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  const show = async (next) => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
    root.render(next);
    await settle();
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  };
  await show(node);
  return show;
}

/** Time alone is not enough: on a busy machine the timer can fire before React has had a turn. Bounded, so a render loop still shows. */
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 60));
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
};

function Probe({ into }) {
  into.renders = (into.renders ?? 0) + 1;
  into.screens = useScreens();
  into.system = useScreenSystem();
  return null;
}

function Registers({ name, store }) {
  useRegisterStore(name, store);
  return null;
}

test("a registered store does not re-render the system while nothing happens", async () => {
  const store = create(() => ({ name: "Ada" }));
  const seen = {};
  await mount(
    h(Screen.System, null, h(Screen, { id: "users", title: "Users" }, h(Registers, { name: "user", store })), h(Probe, { into: seen })),
  );
  const before = seen.renders;
  await settle();
  assert.equal(seen.renders, before, "consumers re-rendered while idle");
  assert.ok(before < 10, `mounting took ${before} renders`);
});

test("a store registered while its screen mounts is listed with its values", async () => {
  const store = create(() => ({ name: "Ada" }));
  const seen = {};
  await mount(
    h(Screen.System, null, h(Screen, { id: "users" }, h(Registers, { name: "user", store })), h(Probe, { into: seen })),
  );
  assert.deepEqual(seen.screens.map((s) => [s.id, s.storeKeys, s.storeValues]), [
    ["users", ["user"], { user: { name: "Ada" } }],
  ]);
});

test("the same holds under StrictMode, which mounts every effect twice", async () => {
  const store = create(() => ({ name: "Ada" }));
  const seen = {};
  await mount(
    h(React.StrictMode, null, h(Screen.System, null, h(Screen, { id: "users" }, h(Registers, { name: "user", store })), h(Probe, { into: seen }))),
  );
  assert.deepEqual(seen.screens.map((s) => s.storeKeys), [["user"]]);
});

test("a store follows its screen to a new id, and leaves when its component does", async () => {
  const store = create(() => ({ name: "Ada" }));
  const seen = {};
  const app = (id, on) =>
    h(Screen.System, null, h(Screen, { id }, on ? h(Registers, { name: "user", store }) : null), h(Probe, { into: seen }));
  const show = await mount(app("one", true));
  await show(app("two", true));
  assert.deepEqual(seen.screens.map((s) => [s.id, s.storeKeys]), [["two", ["user"]]]);
  assert.deepEqual([...seen.system.stores.keys()], ["two.user"]);
  await show(app("two", false));
  assert.deepEqual(seen.screens.map((s) => s.storeKeys), [[]]);
  assert.equal(seen.system.stores.size, 0);
});

test("two components registering one name: the store stays until both are gone", async () => {
  const first = create(() => ({ from: "first" }));
  const second = create(() => ({ from: "second" }));
  const seen = {};
  const app = (a, b) =>
    h(
      Screen.System,
      null,
      h(Screen, { id: "users" }, a ? h(Registers, { key: "a", name: "user", store: first }) : null, b ? h(Registers, { key: "b", name: "user", store: second }) : null),
      h(Probe, { into: seen }),
    );
  const values = () => seen.screens[0].storeValues;
  const show = await mount(app(true, true));
  assert.deepEqual(values(), { user: { from: "second" } });
  await show(app(true, false));
  assert.deepEqual(values(), { user: { from: "first" } });
  await show(app(false, false));
  assert.deepEqual(values(), {});
});

test("the system's functions keep their identity when the registry changes", async () => {
  const seen = {};
  await mount(h(Screen.System, null, h(Screen, { id: "users" }), h(Probe, { into: seen })));
  const before = seen.system;
  await React.act(async () => before.updateScreen("users", { title: "People" }));
  assert.equal(seen.screens[0].title, "People");
  assert.notEqual(seen.system, before);
  for (const fn of ["registerScreen", "updateScreen", "unregisterScreen", "registerStore"]) {
    assert.equal(seen.system[fn], before[fn], fn);
  }
});
