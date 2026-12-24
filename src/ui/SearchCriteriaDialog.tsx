import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Modal } from "@/ui/AppModal";
import { themedStyles } from "@/ui/theme";

import type { RestaurantSearchCriteria } from "@/domain/models";
import { Button } from "@/ui/Button";
import { CriteriaFields } from "@/ui/CriteriaFields";

/**
 * 探すタブの詳細検索ダイアログ (docs/specs/search-tab.md #詳細検索)。
 * 決定モードと同じ属性(エリア/ジャンル/シーン/予算/評価レンジ)に、検索専用の
 * 訪問状態(除外/のみ)/殿堂入りのみを加えたAND条件を組み立てて返す。
 * 店名(nameQuery)は画面側の検索バーが持つためここでは扱わない。
 */

interface SearchCriteriaDialogProps {
  visible: boolean;
  initial: RestaurantSearchCriteria;
  onClose: () => void;
  onApply: (criteria: RestaurantSearchCriteria) => void;
}

export function SearchCriteriaDialog({
  visible,
  initial,
  onClose,
  onApply,
}: SearchCriteriaDialogProps) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* 開くたびに再マウントし、適用中条件から編集を始める。 */}
      {visible && <SearchCriteriaSheet initial={initial} onClose={onClose} onApply={onApply} />}
    </Modal>
  );
}

function SearchCriteriaSheet({
  initial,
  onClose,
  onApply,
}: Omit<SearchCriteriaDialogProps, "visible">) {
  const [draft, setDraft] = useState<RestaurantSearchCriteria>(initial);

  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        <View style={styles.header}>
          <Text style={styles.title}>詳細検索</Text>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={styles.close}>閉じる</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          <CriteriaFields mode="search" value={draft} onChange={setDraft} />
        </ScrollView>

        <View style={styles.footer}>
          <Button label="条件をクリア" variant="secondary" onPress={() => setDraft({})} />
          <Button label="この条件で検索" onPress={() => onApply(draft)} />
        </View>
      </View>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
    sheet: {
      maxHeight: "88%",
      backgroundColor: c.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingBottom: 24,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 20,
      paddingVertical: 16,
      borderBottomWidth: 1,
      borderBottomColor: c.surfaceAlt,
    },
    title: { fontSize: 17, fontWeight: "800", color: c.ink },
    close: { fontSize: 14, fontWeight: "600", color: c.sub },
    body: { padding: 20, gap: 16 },
    footer: { paddingHorizontal: 20, paddingTop: 12, gap: 10 },
  }),
);
