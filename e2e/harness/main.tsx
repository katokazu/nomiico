import { createRoot } from "react-dom/client";

import { buildWrappedStories, lockedStories, toStorySnapshot } from "@/domain/wrappedStories";
import WrappedStory from "@/ui/wrapped/WrappedStory";

import { fixtures, type FixtureName } from "./fixtures";

/** ?data=full|light|empty&pro=0 で固定データを切り替える。ネイティブへの依頼は window.calls に残す。 */
const params = new URLSearchParams(location.search);
const snapshot = fixtures[(params.get("data") ?? "full") as FixtureName];
const isPro = params.get("pro") !== "0";

const calls: string[] = [];
Object.assign(window, { calls });
const record = (name: string) => async (arg?: string) => {
  calls.push(arg === undefined ? name : `${name}:${arg}`);
};

createRoot(document.getElementById("root") as HTMLElement).render(
  <WrappedStory
    snapshot={toStorySnapshot(snapshot, isPro)}
    stories={buildWrappedStories(snapshot, isPro)}
    lockedStories={isPro ? [] : lockedStories(snapshot)}
    paused={params.get("paused") === "1"}
    onReady={record("ready")}
    onOpenRestaurant={record("restaurant")}
    onOpenDetail={record("detail")}
    onUpsell={record("upsell")}
    onGoHome={record("home")}
  />,
);
