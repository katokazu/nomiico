import { Ionicons } from "@expo/vector-icons";
import { forwardRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import {
  findUrlLabel,
  suggestUrlLabel,
  URL_PURPOSE_LABELS,
  URL_PURPOSES,
  urlTitle,
  type UrlLabel,
  type UrlLabels,
  type UrlPurpose,
} from "@/domain/urlLabels";
import { isHttpUrl } from "@/domain/urlNormalize";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { describeLink } from "@/ui/serviceLinks";
import { colors, radii, themedStyles } from "@/ui/theme";

/**
 * URL の複数入力。登録フォームと、とりあえず保存で共用する。
 * どのサービスのリンクかをアイコンとホスト名で見分けられるようにする。
 * ref は先頭の欄に付く(前の欄の「次へ」から移動するため)。
 */
export const UrlFields = forwardRef<
  TextInput,
  {
    urls: string[];
    onChange: (urls: string[]) => void;
    /** 渡したときだけ、URLごとの名前と用途を付けられる (UX09)。 */
    labels?: UrlLabels;
    onChangeLabels?: (labels: UrlLabels) => void;
  }
>(function UrlFields({ urls, onChange, labels, onChangeLabels }, ref) {
  const [editing, setEditing] = useState<string | null>(null);
  const changeUrl = (index: number, text: string) => {
    const previous = urls[index].trim();
    const label = labels?.[previous];
    // 入力し直したURLにも、付けた名前を引き継ぐ。ほかの欄に同じURLが残るなら複製する。
    if (label && onChangeLabels && text.trim()) onChangeLabels({ ...labels, [text.trim()]: label });
    onChange(urls.map((item, i) => (i === index ? text : item)));
  };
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
                onChangeText={(text) => changeUrl(index, text)}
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
              <View style={styles.info}>
                <Text style={styles.infoText}>
                  {[urlTitle(trimmed, labels) ?? link.service, link.host].filter(Boolean).join("・")}
                </Text>
                {onChangeLabels && (
                  <Pressable
                    onPress={() => setEditing(trimmed)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`URL ${index + 1}件目の名前と用途`}
                  >
                    <Text style={styles.nameLink}>
                      {labels?.[trimmed] ? "名前を変更" : "名前を付ける"}
                    </Text>
                  </Pressable>
                )}
              </View>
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
      {editing !== null && onChangeLabels && (
        <UrlLabelSheet
          url={editing}
          label={findUrlLabel(editing, labels)}
          onSave={(label) => {
            onChangeLabels({ ...labels, [editing]: label });
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </View>
  );
});

function UrlLabelSheet({
  url,
  label,
  onSave,
  onClose,
}: {
  url: string;
  label?: UrlLabel;
  onSave: (label: UrlLabel) => void;
  onClose: () => void;
}) {
  const suggested = suggestUrlLabel(url);
  const [name, setName] = useState(label?.name ?? suggested?.name ?? "");
  const [purpose, setPurpose] = useState<UrlPurpose | undefined>(label?.purpose ?? suggested?.purpose);
  return (
    <BottomSheet visible title="URLの名前と用途" onClose={onClose}>
      <Text style={styles.infoText} numberOfLines={3}>
        {url}
      </Text>
      <TextInput
        style={styles.nameInput}
        value={name}
        onChangeText={setName}
        placeholder="例: ランチメニュー"
        placeholderTextColor={colors.faint}
        accessibilityLabel="URLの名前"
        maxLength={40}
      />
      <View style={styles.purposes}>
        {URL_PURPOSES.map((item) => (
          <Pressable
            key={item}
            style={[styles.purpose, purpose === item && styles.purposeOn]}
            onPress={() => setPurpose(purpose === item ? undefined : item)}
            accessibilityRole="radio"
            accessibilityState={{ checked: purpose === item }}
          >
            {purpose === item && <Ionicons name="checkmark" size={14} color={colors.primaryDark} />}
            <Text style={[styles.purposeText, purpose === item && { color: colors.primaryDark }]}>
              {URL_PURPOSE_LABELS[item]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Button
        label="決定"
        onPress={() => onSave({ name: name.trim() || undefined, purpose })}
      />
    </BottomSheet>
  );
}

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
    info: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 10,
      marginLeft: 28,
      marginTop: 4,
      minHeight: 28,
    },
    infoText: { fontSize: 12, color: c.sub, flexShrink: 1 },
    nameLink: { fontSize: 12, fontWeight: "700", color: c.primaryDark },
    nameInput: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
    },
    purposes: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    purpose: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
    },
    purposeOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    purposeText: { fontSize: 13, fontWeight: "600", color: c.body },
    add: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 6 },
    addLabel: { fontSize: 14, fontWeight: "600", color: c.primary },
  }),
);
