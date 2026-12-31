import { flushSync, mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { salvo } from "./lib/store.svelte.js";
import { matchupFromHash } from "./lib/share-link.js";

// A shared link carries its matchup in the fragment: restore it before the panes mount.
const shared = matchupFromHash(location.hash);
if (shared) salvo.applyShared(shared);

const app = mount(App, { target: document.getElementById("app")! });

if (shared) {
  flushSync();
  salvo.restoreTargetStats(shared);
}

export default app;
