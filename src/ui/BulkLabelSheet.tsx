import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useFormLabels } from "@/state/useFormLabels";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { TagChip } from "@/ui/TagChip";
import { themedStyles } from "@/ui/theme";

/** 選んだ店へまとめてタグ・エリアを付ける (docs/specs/save-and-browse.md B9)。開くときだけ描画する。 */
export function BulkLabelSheet({
  count,
  saving,
  onApply,
  onClose,
}: {
  count: number;
  saving: boolean;
  onApply: (labels: { areaIds: string[]; tagIds: string[] }) => void;
  onClose: () => void;
}) {
  const { areas, tags, isReady } = useFormLabels();
  const [areaIds, setAreaIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const toggle = (ids: string[], id: string) =>
    ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];

  return (
    <BottomSheet visible title={`${count}件にタグ・エリアを付ける`} onClose={onClose}>
      <Text style={styles.text}>いま付いているものは残ります。</Text>
      {isReady && areas.length + tags.length === 0 && (
        <Text style={styles.text}>
          タグとエリアがまだありません。設定の「ラベルの整理」で追加できます。
        </Text>
      )}
      {areas.length > 0 && <Text style={styles.label}>エリア</Text>}
      <View style={styles.chips}>
        {areas.map((area) => (
          <TagChip
            key={area.id}
            tag={area}
            selected={areaIds.includes(area.id)}
            onPress={() => setAreaIds((ids) => toggle(ids, area.id))}
          />
        ))}
      </View>
      {tags.length > 0 && <Text style={styles.label}>タグ・シーン</Text>}
      <View style={styles.chips}>
        {tags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            selected={tagIds.includes(tag.id)}
            onPress={() => setTagIds((ids) => toggle(ids, tag.id))}
          />
        ))}
      </View>
      <Button
        label={`${count}件に付ける`}
        onPress={() => onApply({ areaIds, tagIds })}
        disabled={saving || areaIds.length + tagIds.length === 0}
      />
    </BottomSheet>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    text: { fontSize: 13, color: c.sub, lineHeight: 19 },
    label: { fontSize: 13, fontWeight: "700", color: c.body },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  }),
);
