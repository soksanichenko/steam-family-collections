import type { CollectionKey } from "./assign.ts";

export interface Member {
  id: number;
  name: string;
  nickname?: string;
}

export interface NameSettings {
  shared: string;
  notShared: string;
  memberFormat: string;
}

export type NameErrors = Partial<Record<keyof NameSettings, string>>;

export const DEFAULT_NAMES: NameSettings = {
  shared: "Mine: shared",
  notShared: "Mine: not shared",
  memberFormat: "Family: {name}",
};

const PLACEHOLDER = /\{(name|nickname)\}/;

/** Form in which two names are compared: Steam ignores case too. */
export const nameKey = (name: string) => name.trim().toLocaleLowerCase();

function memberNames(format: string, members: Member[]): Map<CollectionKey, string> {
  const names = members.map((member) =>
    format
      .replace(new RegExp(PLACEHOLDER, "g"), (_, placeholder) =>
        placeholder === "nickname" ? member.nickname || member.name : member.name,
      )
      .trim(),
  );
  const keys = names.map(nameKey);
  return new Map(
    members.map(({ id }, i) => {
      const isShared = keys.some((key, j) => j !== i && key === keys[i]);
      return [`member:${id}`, isShared ? `${names[i]} (${id})` : names[i]!];
    }),
  );
}

export function resolveNames(
  settings: NameSettings,
  members: Member[],
): Map<CollectionKey, string> {
  return new Map<CollectionKey, string>([
    ["shared", settings.shared.trim()],
    ["notShared", settings.notShared.trim()],
    ...memberNames(settings.memberFormat, members),
  ]);
}

/** Check names before they are applied. `isTaken` tells whether Steam or a foreign collection uses a name. */
export function validateNames(
  settings: NameSettings,
  members: Member[],
  isTaken: (name: string) => boolean,
): NameErrors {
  const errors: NameErrors = {};
  const used = new Set<string>();

  const check = (field: keyof NameSettings, names: string[]) => {
    for (const name of names) {
      if (used.has(nameKey(name))) errors[field] ??= `"${name}" is used twice.`;
      else if (isTaken(name)) errors[field] ??= `"${name}" is already taken by another collection.`;
      used.add(nameKey(name));
    }
  };

  if (!settings.memberFormat.trim()) errors.memberFormat = "Enter a name.";
  else if (!PLACEHOLDER.test(settings.memberFormat))
    errors.memberFormat = "Add {name} or {nickname}.";
  else check("memberFormat", [...memberNames(settings.memberFormat, members).values()]);

  for (const field of ["shared", "notShared"] as const) {
    const name = settings[field].trim();
    if (name) check(field, [name]);
    else errors[field] = "Enter a name.";
  }
  return errors;
}
