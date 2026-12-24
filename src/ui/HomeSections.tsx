import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { displayName } from "@/domain/restaurantDisplay";
import { usePreferences } from "@/state/usePreferences";
import { useRunShortcut } from "@/state/useRunShortcut";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { shortcutIcon, shortcutTargetLabel } from "@/ui/shortcutLabels";
import { colors, radii, themedStyles } from "@/ui/theme";

/** ホームに足せる項目 (docs/specs/follow-up/pins-and-personalization.md PLUS02)。中身がなければ出さない。 */
const HOME_ROW_LIMIT = 10;

export function HomeShortcuts({ listName }: { listName?: string }) {
  const shortcuts = usePreferences()?.shortcuts ?? [];
  const run = useRunShortcut();
  if (shortcuts.length === 0) return null;
  return (
    <HomeSection
      title="ショートカット"
      note={listName ? `リスト「${listName}」の中から` : undefined}
      action={{ label: "整理", onPress: () => router.push("/shortcuts") }}
    >
      <View style={styles.shortcuts}>
        {shortcuts.map((shortcut) => (
          <Pressable
            key={shortcut.id}
            style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
            onPress={() => run.mutate(shortcut)}
            disabled={run.isPending}
            accessibilityRole="button"
            accessibilityHint={shortcutTargetLabel(shortcut)}
          >
            <Ionicons name={shortcutIcon(shortcut)} size={18} color={colors.primary} />
            <Text style={styles.shortcutLabel}>{shortcut.name}</Text>
          </Pressable>
        ))}
      </View>
    </HomeSection>
  );
}

const ROWS = {
  pinned: {
    title: "ピン留め中",
    queryFn: async () =>
      (await localSqliteRepository.restaurants.listPinned()).slice(0, HOME_ROW_LIMIT),
    more: () => router.navigate("/saved"),
  },
  recentlySaved: {
    title: "最近登録したお店",
    queryFn: () => localSqliteRepository.restaurants.listForHome("recentlySaved", HOME_ROW_LIMIT),
    more: () => router.navigate("/saved"),
  },
  recentlyVisited: {
    title: "最近行ったお店",
    queryFn: () => localSqliteRepository.restaurants.listForHome("recentlyVisited", HOME_ROW_LIMIT),
    more: () => router.navigate("/records"),
  },
} satisfies Record<
  string,
  { title: string; queryFn: () => Promise<Restaurant[]>; more: () => void }
>;

export function HomeRestaurantRow({ kind, listKey }: { kind: keyof typeof ROWS; listKey: string }) {
  const { title, queryFn, more } = ROWS[kind];
  const { data } = useQuery({ queryKey: ["restaurants", "home", kind, listKey], queryFn });
  if (!data?.length) return null;
  return (
    <HomeSection title={title} action={{ label: "すべて見る", onPress: more }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.cards}>
          {data.map((restaurant) => (
            <Pressable
              key={restaurant.id}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
              onPress={() =>
                router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })
              }
              accessibilityRole="button"
            >
              <RestaurantCover restaurant={restaurant} style={styles.cover} iconSize={26} />
              <Text style={styles.cardName} numberOfLines={2}>
                {displayName(restaurant)}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </HomeSection>
  );
}

export function HomeDrafts() {
  const { data: count = 0 } = useQuery({
    queryKey: ["drafts", "count"],
    queryFn: () => localSqliteRepository.drafts.count(),
  });
  if (count === 0) return null;
  return (
    <Pressable
      style={({ pressed }) => [styles.drafts, pressed && styles.pressed]}
      onPress={() => router.push("/drafts")}
      accessibilityRole="button"
    >
      <Ionicons name="file-tray-outline" size={20} color={colors.primary} />
      <Text style={styles.draftsLabel}>あとで整理</Text>
      <Text style={styles.draftsCount}>{count}件</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.faint} />
    </Pressable>
  );
}

function HomeSection({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: string;
  action: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.note} numberOfLines={1}>
          {note}
        </Text>
        <Pressable
          onPress={action.onPress}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={`${title}を${action.label}`}
        >
          <Text style={styles.action}>{action.label}</Text>
        </Pressable>
      </View>
      {children}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    section: { gap: 8 },
    head: { flexDirection: "row", alignItems: "center", gap: 8 },
    title: { fontSize: 13, color: c.sub, fontWeight: "600" },
    note: { flex: 1, fontSize: 12, color: c.faint },
    action: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    shortcuts: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    shortcut: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: 44,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    pressed: { opacity: 0.7 },
    shortcutLabel: { flexShrink: 1, fontSize: 14, fontWeight: "700", color: c.ink },
    cards: { flexDirection: "row", gap: 10 },
    card: { width: 116, gap: 6 },
    cover: { width: 116, height: 84, borderRadius: radii.md, overflow: "hidden" },
    cardName: { fontSize: 13, lineHeight: 18, fontWeight: "600", color: c.ink },
    drafts: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 48,
      paddingHorizontal: 14,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    draftsLabel: { flex: 1, fontSize: 14, fontWeight: "700", color: c.ink },
    draftsCount: { fontSize: 13, color: c.sub },
  }),
);
