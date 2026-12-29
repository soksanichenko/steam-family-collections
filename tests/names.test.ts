import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_NAMES,
  type Member,
  type NameSettings,
  resolveNames,
  validateNames,
} from "../frontend/names.ts";

const anna = { id: 1, name: "anna", nickname: "Аня" };
const bob = { id: 2, name: "bob" };
const names = (memberFormat: string, members: Member[]) =>
  resolveNames({ ...DEFAULT_NAMES, memberFormat }, members);

test("has the agreed defaults", () => {
  assert.deepEqual(DEFAULT_NAMES, {
    shared: "Mine: shared",
    notShared: "Mine: not shared",
    memberFormat: "Family: {name}",
  });
});

test("fills placeholders", () => {
  assert.equal(names("Family: {name}", [anna]).get("member:1"), "Family: anna");
  assert.equal(names("{nickname} ({name})", [anna]).get("member:1"), "Аня (anna)");
  assert.equal(names("{nickname}", [bob]).get("member:2"), "bob");
});

test("trims resolved names", () => {
  const r = resolveNames({ shared: " A ", notShared: "B ", memberFormat: " {name} " }, [anna]);
  assert.deepEqual([...r.values()], ["A", "B", "anna"]);
});

test("inserts special characters literally", () => {
  const member = { id: 1, name: "{nickname}$&", nickname: "x" };
  assert.equal(names("{name}", [member]).get("member:1"), "{nickname}$&");
});

test("appends the account ID to equal member names", () => {
  const r = names("{name}", [bob, { id: 3, name: "Bob" }]);
  assert.deepEqual([r.get("member:2"), r.get("member:3")], ["bob (2)", "Bob (3)"]);
});

test("reports invalid names on their field", () => {
  const errors = (over: Partial<NameSettings>, taken: (name: string) => boolean = () => false) =>
    Object.keys(validateNames({ ...DEFAULT_NAMES, ...over }, [anna], taken));
  assert.deepEqual(errors({}), []);
  assert.deepEqual(errors({ shared: "  " }), ["shared"]);
  assert.deepEqual(errors({ memberFormat: "Family" }), ["memberFormat"]);
  assert.deepEqual(errors({ notShared: "mine: SHARED" }), ["notShared"]);
  assert.deepEqual(errors({ shared: "Family: anna" }), ["shared"]);
  assert.deepEqual(
    errors({}, (n) => n === "Family: anna"),
    ["memberFormat"],
  );
});
