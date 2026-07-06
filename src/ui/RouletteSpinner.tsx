import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { hofSurface, themedStyles } from "@/ui/theme";

const ROULETTE_START_DELAY_MS = 60;
const ROULETTE_DECELERATION = 1.18;
const ROULETTE_END_DELAY_MS = 360;

/**
 * 決定モード共通の抽選演出。候補カードを高速で切り替え徐々に減速してから
 * onDoneへ進める。結果自体は演出前に確定済み(スワイプ/みんなで同点で共用)。
 */
export function RouletteSpinner({
  candidates,
  onDone,
}: {
  candidates: Restaurant[];
  onDone: () => void;
}) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let delay = ROULETTE_START_DELAY_MS;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (cancelled) return;
      delay = delay * ROULETTE_DECELERATION;
      if (delay >= ROULETTE_END_DELAY_MS) {
        onDone();
        return;
      }
      setIndex((current) => (current + 1) % candidates.length);
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // 演出はマウント時に1回だけ回す(ルーレット中しか描画されない)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const restaurant = candidates[index % candidates.length];

  return (
    <View style={styles.container}>
      <Text style={styles.title}>ルーレット中…</Text>
      <View style={[styles.card, restaurant.hallOfFame && styles.rowHof]}>
        <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.image} iconSize={44} />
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
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    title: { fontSize: 22, fontWeight: "800", textAlign: "center", color: c.ink },
    card: {
      backgroundColor: c.surface,
      borderRadius: 20,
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
    rowHof: { ...hofSurface(c) },
  }),
);
