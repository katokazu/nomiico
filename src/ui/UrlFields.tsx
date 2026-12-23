import { Ionicons } from "@expo/vector-icons";
import { forwardRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { isHttpUrl } from "@/domain/urlNormalize";
import { describeLink } from "@/ui/serviceLinks";
import { colors, radii, themedStyles } from "@/ui/theme";

/**
 * URL の複数入力。登録フォームと、とりあえず保存で共用する。
 * どのサービスのリンクかをアイコンとホスト名で見分けられるようにする。
 * ref は先頭の欄に付く(前の欄の「次へ」から移動するため)。
 */
export const UrlFields = forwardRef<
  TextInput,
  { urls: string[]; onChange: (urls: string[]) => void }
>(function UrlFields({ urls, onChange }, ref) {
  return (
    <View style={styles.container}>
      {urls.map((url, index) => {
        const trimmed = url.trim();
        const valid = isHttpUrl(trimmed);
        const link = valid ? describeLink(trimmed) : null;
        return (
          <View key={index}>
            <View style={styles.row}>
              <Ionicons name={link?.icon ?? "link-outline"} size={20} color={colors.sub} />
              <TextInput
                ref={index === 0 ? ref : undefined}
                style={styles.input}
                value={url}
                onChangeText={(text) =>
                  onChange(urls.map((item, i) => (i === index ? text : item)))
                }
                placeholder="https://… 共有元のリンク"
                placeholderTextColor={colors.faint}
                accessibilityLabel={`URL ${index + 1}件目`}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              {(urls.length > 1 || trimmed.length > 0) && (
                <Pressable
                  onPress={() =>
                    onChange(urls.length > 1 ? urls.filter((_, i) => i !== index) : [""])
                  }
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`URL ${index + 1}件目を削除`}
                >
                  <Ionicons name="close-circle-outline" size={22} color={colors.faint} />
                </Pressable>
              )}
            </View>
            {link && (
              <Text style={styles.host}>
                {[link.service, link.host].filter(Boolean).join("・")}
              </Text>
            )}
            {trimmed.length > 0 && !valid && (
              <Text style={styles.host}>http:// か https:// で始まるURLを入れてください</Text>
            )}
          </View>
        );
      })}
      <Pressable
        onPress={() => onChange([...urls, ""])}
        hitSlop={8}
        style={styles.add}
        accessibilityRole="button"
      >
        <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
        <Text style={styles.addLabel}>URLを追加</Text>
      </Pressable>
    </View>
  );
});

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 8 },
    row: { flexDirection: "row", alignItems: "center", gap: 8 },
    input: {
      flex: 1,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    host: { fontSize: 12, color: c.sub, marginLeft: 28, marginTop: 4 },
    add: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 6 },
    addLabel: { fontSize: 14, fontWeight: "600", color: c.primary },
  }),
);
