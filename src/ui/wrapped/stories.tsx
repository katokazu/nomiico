import NumberFlow, { useCanAnimate } from "@number-flow/react";
import confetti from "canvas-confetti";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, type ReactNode } from "react";

import type { DecisionMode } from "@/domain/models";
import type { WrappedAchievement, WrappedSnapshot } from "@/domain/wrapped";
import { formatDuration, type WrappedStoryId } from "@/domain/wrappedStories";
import { lightColors as c } from "@/ui/theme";

import { LabelsChart, MonthsChart, YearCalendar } from "./charts";
import { Lantern } from "./Lantern";

/** ストーリーズの各カード。shown は「一度でも表示されたか」で、入場演出の開始に使う。 */
export interface StoryProps {
  snapshot: WrappedSnapshot;
  shown: boolean;
  lockedStories: WrappedStoryId[];
  onOpenRestaurant: (id: string) => void;
  onOpenDetail: () => void;
  onUpsell: () => void;
  onGoHome: () => void;
}

const MODE_LABELS: Record<DecisionMode, string> = {
  gacha: "ガチャ",
  swipe: "スワイプ",
  roulette: "ルーレット",
  vote: "みんなで投票",
  ranking: "みんなで順位",
  draft: "ドラフト",
  tournament: "トーナメント",
};

const LOCKED_LABELS: Partial<Record<WrappedStoryId, string>> = {
  dormant: "眠っていたのに行けたお店",
  calendar: "行った日のカレンダー",
  streak: "続けて行けた週",
  months: "月ごとの訪問",
  labels: "よく行ったジャンルとエリア",
  regular: "一番通ったお店",
  decisions: "決めた回数と時間",
  achievements: "この年の木札",
};

function Rise({
  shown,
  delay = 0,
  className,
  children,
}: {
  shown: boolean;
  delay?: number;
  className?: string;
  children: ReactNode;
}) {
  // モーション低減の設定では、順に現れるのを待たせず最初から読めるようにする。
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      animate={shown ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
      transition={reduced ? { duration: 0 } : { duration: 0.5, delay, ease: [0.2, 0.8, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Count({ value, shown, unit }: { value: number; shown: boolean; unit: string }) {
  // 古い WebView(Chrome 125 より前)では NumberFlow の桁の位置がずれるため、動かさず数字だけを出す。
  const canAnimate = useCanAnimate();
  return (
    <span className="wr-count">
      <span className="wr-sr">
        {value}
        {unit}
      </span>
      <span aria-hidden>
        {canAnimate ? (
          <NumberFlow value={shown ? value : 0} locales="ja-JP" />
        ) : (
          value.toLocaleString("ja-JP")
        )}
        <small>{unit}</small>
      </span>
    </span>
  );
}

/** 達成演出。モーション低減の設定では鳴らさない。 */
function useConfetti(shown: boolean) {
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => {
      void confetti({
        particleCount: 90,
        spread: 75,
        startVelocity: 38,
        origin: { y: 0.45 },
        colors: [c.primary, c.gold, c.primarySoft, c.background],
        disableForReducedMotion: true,
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [shown]);
}

function asOf(snapshot: WrappedSnapshot): string {
  if (!snapshot.asOfDate) return "1月1日から12月31日まで";
  const [, month, day] = snapshot.asOfDate.split("-").map(Number);
  return `1月1日から${month}月${day}日まで`;
}

/** 暖簾。5 枚の布に「2026年」を 1 字ずつ染め抜く。 */
function Noren({ year, shown }: { year: number; shown: boolean }) {
  return (
    <div className="wr-noren" aria-hidden>
      {[...String(year), "年"].map((char, index) => (
        <motion.span
          key={index}
          initial={{ y: "-105%" }}
          animate={shown ? { y: 0 } : { y: "-105%" }}
          transition={{ type: "spring", stiffness: 70, damping: 13, delay: index * 0.07 }}
        >
          <b style={{ animationDelay: `${index * -0.6}s` }}>{char}</b>
        </motion.span>
      ))}
    </div>
  );
}

function Opening({ snapshot, shown }: StoryProps) {
  return (
    <>
      <Noren year={snapshot.year} shown={shown} />
      <div className="wr-below-noren">
        <Rise shown={shown} delay={0.6}>
          <h1 className="wr-title">
            {snapshot.year}年、
            <br />
            どこへ行った？
          </h1>
        </Rise>
        <Rise shown={shown} delay={0.8}>
          <p className="wr-note">{asOf(snapshot)}の記録</p>
        </Rise>
      </div>
    </>
  );
}

function Empty({ shown, onGoHome }: StoryProps) {
  return (
    <div className="wr-center">
      <Lantern size={120} lit={false} />
      <Rise shown={shown}>
        <h2 className="wr-title">この年はまだ記録がありません</h2>
        <p className="wr-lead">お店に行ったら記録すると、ここに 1 年分がたまっていきます。</p>
      </Rise>
      <button className="wr-button" onClick={onGoHome}>
        今日の一店を見る
      </button>
    </div>
  );
}

function Summary({ snapshot, shown }: StoryProps) {
  const { review } = snapshot;
  return (
    <>
      <Rise shown={shown}>
        <h2 className="wr-title">この年の品書き</h2>
      </Rise>
      <div className="wr-strips">
        {[
          { label: "行った回数", value: review.visitCount, unit: "回" },
          { label: "行ったお店", value: review.visitedRestaurantCount, unit: "店" },
          { label: "新しく保存", value: review.newSavedCount, unit: "店" },
        ].map((item, index) => (
          <Rise key={item.label} shown={shown} delay={0.15 + index * 0.12} className="wr-strip">
            <span>{item.label}</span>
            <Count value={item.value} shown={shown} unit={item.unit} />
          </Rise>
        ))}
      </div>
    </>
  );
}

function Dormant({ snapshot, shown, onOpenRestaurant }: StoryProps) {
  const { count, items } = snapshot.review.dormantVisited;
  const [first, ...rest] = items;
  useConfetti(shown);
  return (
    <>
      <div className="wr-glow-stage">
        <Lantern size={132} lit={shown} label="行" />
      </div>
      <Rise shown={shown} delay={0.2}>
        <p className="wr-lead">眠っていた「行きたい」に、やっと行けた</p>
        <button className="wr-shop" onClick={() => onOpenRestaurant(first.restaurantId)}>
          {first.restaurantName}
        </button>
        <p className="wr-huge">
          <Count value={first.waitedDays} shown={shown} unit="日越し" />
        </p>
      </Rise>
      {rest.length > 0 && (
        <Rise shown={shown} delay={0.5} className="wr-rows">
          {rest.map((item) => (
            <button key={item.restaurantId} onClick={() => onOpenRestaurant(item.restaurantId)}>
              <span>{item.restaurantName}</span>
              <span>{item.waitedDays}日越し</span>
            </button>
          ))}
        </Rise>
      )}
      {count > items.length && <p className="wr-note">このほかに{count - items.length}店</p>}
    </>
  );
}

function CalendarStory({ snapshot, shown }: StoryProps) {
  return (
    <>
      <Rise shown={shown}>
        <h2 className="wr-title">
          行った日は
          <br />
          <Count value={snapshot.activeDays} shown={shown} unit="日" />
        </h2>
      </Rise>
      <Rise shown={shown} delay={0.25}>
        {shown && <YearCalendar year={snapshot.year} visits={snapshot.dailyVisits} />}
      </Rise>
    </>
  );
}

/** 年をまたいで始まる週(1 月 1 日を含む週など)だけ、年も添える。 */
function monthDay(key: string, year: number): string {
  const [y, month, day] = key.split("-").map(Number);
  return `${y === year ? "" : `${y}年`}${month}月${day}日`;
}

function Streak({ snapshot, shown }: StoryProps) {
  const reduced = useReducedMotion();
  const streak = snapshot.weeklyStreak;
  if (!streak) return null;
  const step = reduced ? 0 : 1.6 / streak.weeks;
  const size = streak.weeks <= 8 ? 58 : streak.weeks <= 20 ? 40 : 22;
  return (
    <>
      <Rise shown={shown}>
        <h2 className="wr-title">
          <Count value={streak.weeks} shown={shown} unit="週" />
          <br />
          続けて行けました
        </h2>
        <p className="wr-note">
          {monthDay(streak.startWeek, snapshot.year)}の週から
          {monthDay(streak.endWeek, snapshot.year)}の週まで
        </p>
      </Rise>
      <div className="wr-lanterns">
        {Array.from({ length: streak.weeks }, (_, index) => (
          <motion.div
            key={index}
            initial={{ opacity: 0.25 }}
            animate={{ opacity: shown ? 1 : 0.25 }}
            transition={{ duration: 0.25, delay: index * step }}
          >
            <Lantern size={size} lit />
          </motion.div>
        ))}
      </div>
    </>
  );
}

function Months({ snapshot, shown }: StoryProps) {
  const { busiestMonth } = snapshot.review;
  if (!busiestMonth) return null;
  const ties = snapshot.monthlyVisits.filter((count) => count === busiestMonth.count).length - 1;
  return (
    <>
      <Rise shown={shown}>
        <h2 className="wr-title">
          一番よく行ったのは
          <br />
          {busiestMonth.month}月
        </h2>
        <p className="wr-note">
          {busiestMonth.count}回行きました
          {ties > 0 && `（ほかに${ties}か月が同じ回数）`}
        </p>
      </Rise>
      <div className="wr-chart">{shown && <MonthsChart visits={snapshot.monthlyVisits} />}</div>
    </>
  );
}

function Labels({ snapshot, shown }: StoryProps) {
  const { topGenres, topAreas } = snapshot.review;
  const lead = topGenres[0] ?? topAreas[0];
  return (
    <>
      <Rise shown={shown}>
        <p className="wr-lead">よく行ったのは</p>
        <h2 className="wr-title wr-clamp">{lead.name}</h2>
      </Rise>
      {topGenres.length > 0 && (
        <section className="wr-chart">
          <h3>ジャンル</h3>
          {shown && <LabelsChart title="ジャンル" items={topGenres} />}
        </section>
      )}
      {topAreas.length > 0 && (
        <section className="wr-chart">
          <h3>エリア</h3>
          {shown && <LabelsChart title="エリア" items={topAreas} />}
        </section>
      )}
    </>
  );
}

function Regular({ snapshot, shown, onOpenRestaurant }: StoryProps) {
  const shop = snapshot.review.mostVisited;
  if (!shop) return null;
  return (
    <div className="wr-center">
      <div className="wr-glow-stage">
        <Lantern size={110} lit={shown} label="常" />
      </div>
      <Rise shown={shown}>
        <p className="wr-lead">一番通ったお店</p>
      </Rise>
      <Rise shown={shown} delay={0.15}>
        <button
          className="wr-shop wr-shop-large"
          onClick={() => onOpenRestaurant(shop.restaurantId)}
        >
          {shop.restaurantName}
        </button>
      </Rise>
      <Rise shown={shown} delay={0.3}>
        <p className="wr-huge">
          <Count value={shop.count} shown={shown} unit="回" />
        </p>
      </Rise>
    </div>
  );
}

function Decisions({ snapshot, shown }: StoryProps) {
  const { decidedCount, byMode, decidingTime, wentFromDecisionCount } = snapshot.decisions;
  return (
    <>
      <Rise shown={shown}>
        <h2 className="wr-title">
          <Count value={decidedCount} shown={shown} unit="回" />
          <br />
          お店を決めました
        </h2>
      </Rise>
      <Rise shown={shown} delay={0.2} className="wr-rows">
        {byMode.map((item) => (
          <div key={item.mode}>
            <span>{MODE_LABELS[item.mode]}</span>
            <span>{item.count}回</span>
          </div>
        ))}
      </Rise>
      <Rise shown={shown} delay={0.4} className="wr-facts">
        {decidingTime && (
          <p>
            決めるのにかかった時間は、
            {decidingTime.measuredCount < decidedCount && `測れた${decidingTime.measuredCount}回で`}
            合わせて<b>{formatDuration(decidingTime.totalMs)}</b>
          </p>
        )}
        {wentFromDecisionCount > 0 && (
          <p>
            決めて、そのまま行けたのは<b>{wentFromDecisionCount}回</b>
          </p>
        )}
      </Rise>
    </>
  );
}

function achievementText(item: WrappedAchievement): { name: string; body: string } {
  const shop = item.restaurant?.restaurantName;
  switch (item.id) {
    case "firstVisits":
      return { name: `はじめて${item.tier}店`, body: `はじめて行ったお店が${item.value}店` };
    case "longWait":
      return { name: `${item.tier}日越し`, body: `${shop}に${item.value}日越しで行けた` };
    case "weeklyStreak":
      return { name: `${item.tier}週続けて`, body: `最長で${item.value}週続けて行けた` };
    case "decidedAndWent":
      return { name: `決めて${item.tier}回`, body: `決めて行けたのが${item.value}回` };
    case "regular":
      return { name: `通って${item.tier}回`, body: `${shop}に${item.value}回` };
  }
}

function Achievements({ snapshot, shown }: StoryProps) {
  useConfetti(shown);
  return (
    <>
      <Rise shown={shown}>
        <h2 className="wr-title">この年の木札</h2>
      </Rise>
      <div className="wr-tags">
        {snapshot.achievements.map((item, index) => {
          const { name, body } = achievementText(item);
          return (
            <Rise key={item.id} shown={shown} delay={0.2 + index * 0.12} className="wr-tag">
              <b>{name}</b>
              <span>{body}</span>
            </Rise>
          );
        })}
      </div>
    </>
  );
}

function Locked({ lockedStories, shown, onUpsell }: StoryProps) {
  return (
    <>
      <Rise shown={shown}>
        <h2 className="wr-title">続きは Pro で</h2>
        <p className="wr-lead">この年の記録から、次の振り返りができています。</p>
      </Rise>
      <Rise shown={shown} delay={0.2} className="wr-rows">
        {lockedStories.map((id) => (
          <div key={id}>
            <span>{LOCKED_LABELS[id]}</span>
          </div>
        ))}
      </Rise>
      <button className="wr-button" onClick={onUpsell}>
        nomiico Pro を見る
      </button>
    </>
  );
}

function Ending({ snapshot, shown, onOpenDetail, onGoHome }: StoryProps) {
  return (
    <>
      <Noren year={snapshot.year} shown={shown} />
      <div className="wr-below-noren">
        <Rise shown={shown} delay={0.6}>
          <h2 className="wr-title">
            次はどの店へ
            <br />
            行こう
          </h2>
        </Rise>
        <Rise shown={shown} delay={0.8} className="wr-actions">
          <button className="wr-button" onClick={onGoHome}>
            今日の一店を見る
          </button>
          <button className="wr-button wr-button-quiet" onClick={onOpenDetail}>
            写真とシェア画像を見る
          </button>
        </Rise>
      </div>
    </>
  );
}

export const STORY_COMPONENTS: Record<WrappedStoryId, (props: StoryProps) => ReactNode> = {
  opening: Opening,
  empty: Empty,
  summary: Summary,
  dormant: Dormant,
  calendar: CalendarStory,
  streak: Streak,
  months: Months,
  labels: Labels,
  regular: Regular,
  decisions: Decisions,
  achievements: Achievements,
  locked: Locked,
  ending: Ending,
};
