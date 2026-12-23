import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Visit } from "@/domain/models";
import { ViewableImage } from "@/ui/ImageViewer";
import { StarRating } from "@/ui/StarRating";
import { cardSurface, themedStyles } from "@/ui/theme";

/**
 * 訪問記録1件のカード表示。店舗詳細(直近数件)と訪問履歴一覧で共用する。
 * onPressを渡すとタップ可能になる(訪問履歴一覧からの編集導線)。
 */
export function VisitCard({ visit, onPress }: { visit: Visit; onPress?: () => void }) {
  const body = (
    <>
      <View style={styles.header}>
        <Text style={styles.date}>{dateLabel(visit.visitedAt)}</Text>
        {visit.rating !== undefined && <StarRating value={visit.rating} size={15} />}
      </View>
      {!!visit.photoUri && <ViewableImage uri={visit.photoUri} style={styles.photo} iconSize={24} />}
      {!!visit.companion && <Text style={styles.meta}>一緒に: {visit.companion}</Text>}
      {!!visit.memo && <Text style={styles.memo}>{visit.memo}</Text>}
      {!!visit.revisit && <Text style={styles.meta}>{revisitLabel(visit.revisit)}</Text>}
    </>
  );

  if (!onPress) {
    return <View style={styles.card}>{body}</View>;
  }
  return (
    <Pressable style={({ pressed }) => [styles.card, pressed && styles.pressed]} onPress={onPress}>
      {body}
    </Pressable>
  );
}

function dateLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function revisitLabel(revisit: Visit["revisit"]): string {
  if (revisit === "yes") return "また行きたい";
  if (revisit === "meh") return "うーん";
  return "もういい";
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    card: { ...cardSurface(c), borderRadius: 12, padding: 14, gap: 6 },
    photo: { width: "100%", height: 150, borderRadius: 10, backgroundColor: c.surfaceAlt },
    pressed: { backgroundColor: c.surfaceAlt },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    date: { fontSize: 14, color: c.body, fontWeight: "800" },
    meta: { fontSize: 13, color: c.sub },
    memo: { fontSize: 14, color: c.body, lineHeight: 20 },
  }),
);
