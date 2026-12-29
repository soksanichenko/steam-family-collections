import { definePlugin, IconsModule } from "millennium";
import { SettingsPanel } from "./components/settings-panel.tsx";
import { createIdStore, getNames } from "./settings.ts";
import { createStatusStore } from "./status.ts";
import { onLibraryChange, readSnapshot, steamCollections, waitUntilReady } from "./steam.ts";
import { createScheduler, runSync } from "./sync.ts";

const GROUPING_DELAY_MS = 5000;
const RETRY_DELAY_MS = 60_000;

export default definePlugin(() => {
  const status = createStatusStore();
  const stopped = new AbortController();
  const scheduler = createScheduler(async () => {
    const result = await runSync(
      readSnapshot,
      steamCollections,
      createIdStore,
      getNames,
      stopped.signal,
    );
    status.set({ status: result, time: new Date() });
    if (result.state === "skipped") setTimeout(scheduler.trigger, RETRY_DELAY_MS);
  }, GROUPING_DELAY_MS);

  let unsubscribe = () => {};
  waitUntilReady()
    .then(() => {
      if (stopped.signal.aborted) return;
      scheduler.trigger();
      unsubscribe = onLibraryChange(scheduler.trigger);
    })
    .catch((e) => console.error("Family Collections: failed to start", e));

  return {
    title: "Family Collections",
    icon: <IconsModule.HardDrive />,
    content: (
      <SettingsPanel
        status={status}
        sync={() => {
          status.set(undefined);
          scheduler.trigger();
        }}
      />
    ),
    onDismount() {
      stopped.abort();
      unsubscribe();
      scheduler.stop();
    },
  };
});
