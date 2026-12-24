import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { useReduceMotion } from "@/state/useReduceMotion";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { hofSurface, themedStyles } from "@/ui/theme";

const ROULETTE_START_DELAY_MS = 60;
const ROULETTE_DECELERATION = 1.18;
const ROULETTE_END_DELAY_MS = 360;

type RouletteCandidate = Pick<Restaurant, "name" | "genres"> &
  Partial<Pick<Restaurant, "hallOfFame" | "thumbnailUrl" | "photos" | "emoji">>;

/**
 * 決定モード共通の抽選演出(ガチャ・スワイプ・みんなでの同点)。候補カードを高速で切り替え、
 * 徐々に減速してからonDoneへ進める。結果は演出の前に決まっていて、演出は見せ方だけを担う。
 * どこをタップしても演出だけを終えられる。動きを減らす設定では切り替えを見せない
 * (docs/specs/choice-and-visit.md G6・U10)。
 */
export function RouletteSpinner({
  title = "ルーレット中…",
  candidates,
  onDone,
}: {
  title?: string;
  candidates: RouletteCandidate[];
  onDone: () => void;
}) {
  const [index, setIndex] = useState(0);
  const reduceMotion = useReduceMotion();
  const finished = useRef(false);

  // スキップと演出の終わりが重なっても、結果へ進むのは1回だけにする。
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    onDone();
  };

  useEffect(() => {
    let delay = ROULETTE_START_DELAY_MS;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      delay = delay * ROULETTE_DECELERATION;
      if (reduceMotion || delay >= ROULETTE_END_DELAY_MS) {
        finish();
        return;
      }
      setIndex((current) => (current + 1) % candidates.length);
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => clearTimeout(timer);
    // 演出はマウント時に1回だけ回す(抽選中しか描画されない)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduceMotion]);

  const restaurant = candidates[index % candidates.length];

  return (
    <Pressable
      style={styles.container}
      onPress={finish}
      accessibilityRole="button"
      accessibilityLabel="結果を見る"
    >
      <Text style={styles.title}>{title}</Text>
      <View style={[styles.card, restaurant.hallOfFame && styles.rowHof]}>
        <RestaurantCover restaurant={restaurant} style={styles.image} iconSize={44} />
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={1}>
            {restaurant.name}
          </Text>
          {restaurant.genres.length > 0 && (
            <Text style={styles.genre}>{restaurant.genres[0].name}</Text>
          )}
        </View>
      </View>
      <Text style={styles.hint}>{candidates.length}店から選んでいます</Text>
      <Text style={styles.skip}>結果を見る</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    title: { fontSize: 22, fontWeight: "800", textAlign: "center", color: c.ink },
    card: {
      backgroundColor: c.surface,
      borderRadius: 20,
      // 幅を殿堂入りの枠線と揃える(理由はホームの hero と同じ)。
      borderWidth: 1,
      borderColor: c.surface,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    image: { height: 150, width: "100%" },
    body: { padding: 18, gap: 4, alignItems: "center" },
    name: { fontSize: 22, fontWeight: "800", color: c.ink },
    genre: { fontSize: 13, color: c.sub },
    hint: { fontSize: 13, color: c.faint, textAlign: "center" },
    skip: { fontSize: 15, fontWeight: "700", color: c.primaryDark, textAlign: "center", padding: 12 },
    rowHof: { ...hofSurface(c) },
  }),
);
