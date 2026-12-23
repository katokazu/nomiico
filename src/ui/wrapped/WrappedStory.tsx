"use dom";

import useEmblaCarousel from "embla-carousel-react";
import { MotionConfig, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import type { WrappedSnapshot } from "@/domain/wrapped";
import type { WrappedStoryId } from "@/domain/wrappedStories";
import { lightColors as c } from "@/ui/theme";

import { blockNetwork } from "./blockNetwork";
import { STORY_COMPONENTS } from "./stories";
import "./wrapped.css";

blockNetwork();

/**
 * 年間振り返りのストーリーズ (docs/specs/annual-review.md #ストーリーズ)。
 * WebView の中で動く DOM コンポーネントで、渡された集計結果を描くだけ。
 * 画面遷移・課金はすべて関数 props でネイティブに頼む。
 */
interface Props {
  snapshot: WrappedSnapshot;
  stories: WrappedStoryId[];
  /** 未購入の人に見せる「続き」の項目。 */
  lockedStories: WrappedStoryId[];
  /** 別の画面が上に重なっている間は自動送りを止める。 */
  paused: boolean;
  onReady: () => Promise<void>;
  onOpenRestaurant: (id: string) => Promise<void>;
  onOpenDetail: () => Promise<void>;
  onUpsell: () => Promise<void>;
  onGoHome: () => Promise<void>;
  dom?: import("expo/dom").DOMProps;
}

/** この時間より長く押したら「止めて読んでいる」とみなし、離しても次へ送らない。 */
const HOLD_MS = 250;

const THEME_VARS = {
  "--wr-primary": c.primary,
  "--wr-primary-dark": c.primaryDark,
  "--wr-primary-soft": c.primarySoft,
  "--wr-paper": c.background,
  "--wr-line": c.border,
  "--wr-ink": c.ink,
  "--wr-sub": c.sub,
  "--wr-gold": c.gold,
} as CSSProperties;

export default function WrappedStory(props: Props) {
  const { snapshot, stories, lockedStories, onReady } = props;
  const reduced = useReducedMotion() ?? false;
  const [emblaRef, embla] = useEmblaCarousel({ loop: false, duration: 22 });
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set([0]));
  const [stopped, setStopped] = useState(false);
  const [holding, setHolding] = useState(false);
  const pressedAt = useRef(0);

  useEffect(() => {
    void onReady();
    // 初回の表示だけを知らせる(関数 props は再描画のたびに作り直される)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!embla) return;
    const onSelect = () => {
      const next = embla.selectedScrollSnap();
      setIndex(next);
      setSeen((current) => (current.has(next) ? current : new Set(current).add(next)));
    };
    embla.on("select", onSelect);
    return () => {
      embla.off("select", onSelect);
    };
  }, [embla]);

  const go = useCallback(
    (step: 1 | -1) => {
      if (step === 1) embla?.scrollNext(reduced);
      else embla?.scrollPrev(reduced);
    },
    [embla, reduced],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") go(1);
      if (event.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  // モーション低減の設定では自動で送らない。最後のカードは読み終わるまで残す。
  const isLast = index === stories.length - 1;
  const autoPlay = !reduced && !isLast;
  const running = autoPlay && !stopped && !holding && !props.paused;

  return (
    <MotionConfig reducedMotion="user">
      <main className="wr-root" style={THEME_VARS} data-story={stories[index]}>
        <div className="wr-top">
          <div
            className="wr-progress"
            role="progressbar"
            aria-label="ストーリーの位置"
            aria-valuemin={1}
            aria-valuemax={stories.length}
            aria-valuenow={index + 1}
          >
            {stories.map((id, i) => (
              <span key={id}>
                <i
                  className={i < index || (i === index && !autoPlay) ? "is-full" : ""}
                  data-current={i === index && autoPlay ? "" : undefined}
                  style={{ animationPlayState: running ? "running" : "paused" }}
                  onAnimationEnd={() => go(1)}
                />
              </span>
            ))}
          </div>
          {!reduced && (
            <button
              className="wr-pause"
              aria-label={stopped ? "自動送りを再開" : "自動送りを止める"}
              onClick={() => setStopped((value) => !value)}
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d={stopped ? "M8 5v14l11-7z" : "M7 5h4v14H7zM13 5h4v14h-4z"} />
              </svg>
            </button>
          )}
        </div>

        <div
          className="wr-viewport"
          ref={emblaRef}
          onPointerDown={() => {
            pressedAt.current = Date.now();
            setHolding(true);
          }}
          onPointerUp={() => setHolding(false)}
          onPointerCancel={() => setHolding(false)}
          onPointerLeave={() => setHolding(false)}
          onClick={(event) => {
            // Embla はドラッグ後の click を止めるので、ここへ来るのはタップだけ。
            if ((event.target as Element).closest("button")) return;
            if (Date.now() - pressedAt.current > HOLD_MS) return;
            go(event.clientX < window.innerWidth * 0.3 ? -1 : 1);
          }}
        >
          <div className="wr-track">
            {stories.map((id, i) => {
              const Story = STORY_COMPONENTS[id];
              return (
                <section
                  key={id}
                  className={`wr-slide wr-s-${id}`}
                  aria-label={`${i + 1} / ${stories.length}`}
                  inert={i !== index}
                >
                  <Story
                    snapshot={snapshot}
                    shown={seen.has(i)}
                    lockedStories={lockedStories}
                    onOpenRestaurant={(restaurantId) => void props.onOpenRestaurant(restaurantId)}
                    onOpenDetail={() => void props.onOpenDetail()}
                    onUpsell={() => void props.onUpsell()}
                    onGoHome={() => void props.onGoHome()}
                  />
                </section>
              );
            })}
          </div>
        </div>

        {/* タップやスワイプが使えない人(スクリーンリーダー・キーボード)向けの送りボタン。 */}
        <nav className="wr-nav">
          <button onClick={() => go(-1)} disabled={index === 0}>
            前へ
          </button>
          <button onClick={() => go(1)} disabled={isLast}>
            次へ
          </button>
        </nav>
      </main>
    </MotionConfig>
  );
}
