import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Modal } from "@/ui/AppModal";
import { colors, themedStyles } from "@/ui/theme";

/**
 * タブ/画面ヘッダー右の「…」ドロップダウンメニュー。
 * 探すタブ・記録タブのまとめて操作の入口などで共用する。
 */

export interface HeaderMenuItem {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  /** 省略時は通常の文字色。削除系はcolors.dangerを渡す。 */
  color?: string;
  onPress: () => void;
}

export function HeaderMenuButton({ items }: { items: HeaderMenuItem[] }) {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <Pressable
        onPress={() => setVisible(true)}
        hitSlop={10}
        style={styles.trigger}
        accessibilityRole="button"
        accessibilityLabel="メニュー"
      >
        <Ionicons name="ellipsis-horizontal" size={22} color={colors.body} />
      </Pressable>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <Pressable style={styles.backdrop} onPress={() => setVisible(false)}>
          <View style={styles.menu}>
            {items.map((item) => (
              <Pressable
                key={item.label}
                accessibilityRole="button"
                style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
                onPress={() => {
                  setVisible(false);
                  item.onPress();
                }}
              >
                <Ionicons name={item.icon} size={18} color={item.color ?? colors.body} />
                <Text style={[styles.itemLabel, { color: item.color ?? colors.body }]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    trigger: { marginRight: 16 },
    backdrop: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.2)",
      alignItems: "flex-end",
      paddingTop: 56,
      paddingRight: 12,
    },
    menu: {
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingVertical: 4,
      minWidth: 220,
      shadowColor: "#000000",
      shadowOpacity: 0.15,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 6,
    },
    item: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      minHeight: 48,
      paddingVertical: 12,
    },
    itemPressed: { backgroundColor: c.surfaceAlt },
    itemLabel: { fontSize: 15, fontWeight: "600" },
  }),
);
