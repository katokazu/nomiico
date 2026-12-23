"use dom";

import { useEffect, useState } from "react";

import type { ShareCard } from "@/domain/shareCard";
import { blockNetwork } from "@/ui/wrapped/blockNetwork";

import { createLatestJobQueue, SupersededError } from "./jobQueue";
import { renderShareImage } from "./renderShareImage";
import { SHARE_FORMATS, type ShareFormat } from "./shareFormat";

blockNetwork();

/**
 * シェア画像のプレビュー兼生成 (docs/specs/annual-review.md #シェア画像)。
 * 見えている画像そのものをネイティブへ渡すため、プレビューと共有される画像は必ず一致する。
 */
interface Props {
  /** この依頼の目印。結果と一緒に返し、古い結果を取り違えないようにする。 */
  requestKey: string;
  card: ShareCard;
  format: ShareFormat;
  onRendered: (requestKey: string, pngBase64: string) => Promise<void>;
  onFailed: (requestKey: string, message: string) => Promise<void>;
  dom?: import("expo/dom").DOMProps;
}

const enqueue = createLatestJobQueue();

export default function ShareImage({ requestKey, card, format, onRendered, onFailed }: Props) {
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    enqueue(() => renderShareImage(card, format)).then(
      (url) => {
        setImage({ key: requestKey, url });
        void onRendered(requestKey, url.slice(url.indexOf(",") + 1));
      },
      (error: unknown) => {
        if (error instanceof SupersededError) return;
        void onFailed(requestKey, error instanceof Error ? error.message : String(error));
      },
    );
    // card と関数 props は受け渡しのたびに作り直されるため、依頼が変わったときだけ作る。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const { width, height } = SHARE_FORMATS[format];
  return (
    <main
      style={{
        width: "100vw",
        height: "100vh",
        display: "grid",
        placeItems: "center",
        overflow: "hidden",
      }}
    >
      <style>{"html,body{margin:0;background:transparent}"}</style>
      {image?.key === requestKey && (
        <img
          src={image.url}
          alt={`${card.year}年の振り返りのシェア画像`}
          style={{
            width: `min(100vw, calc(100vh * ${width / height}))`,
            aspectRatio: `${width} / ${height}`,
            borderRadius: 12,
          }}
        />
      )}
    </main>
  );
}
