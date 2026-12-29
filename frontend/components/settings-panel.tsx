import { DialogButton, DialogControlsSection, Field, TextField } from "millennium";
import { useState, useSyncExternalStore } from "react";
import { isNameTaken } from "../collections.ts";
import { type NameSettings, resolveNames, validateNames } from "../names.ts";
import { createIdStore, getNames, setNames } from "../settings.ts";
import type { LastSync, StatusStore } from "../status.ts";
import { familyMembers, steamCollections } from "../steam.ts";

const FIELDS: { key: keyof NameSettings; label: string }[] = [
  { key: "shared", label: "Mine, shared" },
  { key: "notShared", label: "Mine, not shared" },
  { key: "memberFormat", label: "Family member" },
];

function describe(last: LastSync | undefined) {
  if (!last) return "Syncing...";
  const { status, time } = last;
  if (status.state === "skipped") return `Not synced: ${status.reason}`;
  const { conflicts } = status.result;
  if (conflicts.length) return `Names taken by other collections: ${conflicts.join(", ")}`;
  return `Last synced at ${time.toLocaleTimeString()}`;
}

export function SettingsPanel({ status, sync }: { status: StatusStore; sync: () => void }) {
  const [names, setDraft] = useState(getNames);
  const lastSync = useSyncExternalStore(status.subscribe, status.get);

  const { accountId, members } = familyMembers();
  const ownIds = createIdStore(accountId).all();
  const errors = validateNames(names, members, (name) =>
    isNameTaken(steamCollections, ownIds, name),
  );
  const [first] = members;
  const preview = first && `Preview: ${resolveNames(names, members).get(`member:${first.id}`)}`;

  return (
    <DialogControlsSection>
      {FIELDS.map(({ key, label }) => (
        <Field
          key={key}
          label={label}
          description={errors[key] ?? (key === "memberFormat" ? preview : undefined)}
          childrenLayout="below"
          childrenContainerWidth="max"
        >
          <TextField
            value={names[key]}
            onChange={(e) => setDraft({ ...names, [key]: e.target.value })}
          />
        </Field>
      ))}
      <Field label="Collections" description={describe(lastSync)} childrenContainerWidth="min">
        <DialogButton
          style={{ width: "fit-content", minWidth: 0, padding: "0 20px" }}
          disabled={Object.keys(errors).length > 0}
          onClick={() => {
            setNames(names);
            sync();
          }}
        >
          Apply
        </DialogButton>
      </Field>
    </DialogControlsSection>
  );
}
