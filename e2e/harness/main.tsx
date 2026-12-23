import { createRoot } from "react-dom/client";

import { buildWrappedStories, lockedStories, toStorySnapshot } from "@/domain/wrappedStories";
import { buildShareCard } from "@/domain/shareCard";
import ShareImage from "@/ui/share/ShareImage";
import type { ShareFormat } from "@/ui/share/shareFormat";
import WrappedStory from "@/ui/wrapped/WrappedStory";

import { fixtures, type FixtureName } from "./fixtures";

/** ?view=share&format=story|square&names=1 でシェア画像を出す。 */
/** ?data=full|light|empty&pro=0 で固定データを切り替える。ネイティブへの依頼は window.calls に残す。 */
const params = new URLSearchParams(location.search);
const snapshot = fixtures[(params.get("data") ?? "full") as FixtureName];
const isPro = params.get("pro") !== "0";

const calls: string[] = [];
Object.assign(window, { calls });
const record = (name: string) => async (arg?: string) => {
  calls.push(arg === undefined ? name : `${name}:${arg}`);
};

const root = createRoot(document.getElementById("root") as HTMLElement);

function renderShare() {
  const card = buildShareCard(snapshot, { showNames: params.get("names") === "1" });
  if (!card) throw new Error("no share card");
  if (params.has("rare")) card.hero.name = "𠮷野家 🍜 髙﨑";
  const images: Record<string, string> = {};
  const show = (format: ShareFormat) =>
    root.render(
      <ShareImage
        requestKey={format}
        card={card}
        format={format}
        onRendered={async (key, base64) => {
          images[key] = base64;
          calls.push(`rendered:${key}`);
        }}
        onFailed={async (key, message) => {
          calls.push(`failed:${key}:${message}`);
        }}
      />,
    );
  Object.assign(window, { card, images, show });
  show((params.get("format") ?? "story") as ShareFormat);
}

function renderStories() {
  root.render(
    <WrappedStory
      snapshot={toStorySnapshot(snapshot, isPro)}
      stories={buildWrappedStories(snapshot, isPro)}
      lockedStories={isPro ? [] : lockedStories(snapshot)}
      paused={params.get("paused") === "1"}
      onReady={record("ready")}
      onOpenRestaurant={record("restaurant")}
      onShare={record("share")}
      onUpsell={record("upsell")}
      onGoHome={record("home")}
    />,
  );
}

if (params.get("view") === "share") renderShare();
else renderStories();
