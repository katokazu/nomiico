import { StyleSheet, Text } from "react-native";

import type { BusinessStatus } from "@/domain/models";
import { themedStyles } from "@/ui/theme";

export const BUSINESS_STATUS_LABELS: Record<BusinessStatus, string> = {
  closed: "閉業",
  suspended: "休業中",
};

/** 本人が付けた閉業・休業の印 (docs/specs/save-and-browse.md C6)。営業中・未確認なら出さない。 */
export function BusinessStatusLabel({ status }: { status?: BusinessStatus }) {
  if (!status) return null;
  return <Text style={styles.label}>{BUSINESS_STATUS_LABELS[status]}</Text>;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    label: {
      alignSelf: "flex-start",
      fontSize: 11,
      fontWeight: "700",
      color: c.danger,
      backgroundColor: c.dangerSoft,
      borderRadius: 6,
      overflow: "hidden",
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
  }),
);
