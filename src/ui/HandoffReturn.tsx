import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { confirmOwner, useAppLockStore } from "@/services/lock/appLock";
import { Button } from "@/ui/Button";
import { themedStyles } from "@/ui/theme";

/**
 * 手渡しの終わり。持ち主に戻ったことを確かめてから、個人の画面を出す。
 * アプリロックを使っていれば端末の本人確認、使っていなければ2段階の確認(誤操作の防止だけ)。
 */
export function HandoffReturn({
  title,
  body,
  onConfirmed,
  onCancel,
}: {
  title: string;
  body?: string;
  onConfirmed: () => void;
  onCancel?: () => void;
}) {
  const lockEnabled = useAppLockStore((state) => state.enabled);
  const authenticating = useAppLockStore((state) => state.authenticating);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  const confirm = async () => {
    if (await confirmOwner("持ち主の確認")) onConfirmed();
    else setFailed(true);
  };

  return (
    <View style={styles.root}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {!!body && <Text style={styles.body}>{body}</Text>}
      {!lockEnabled && asking ? (
        <>
          <Text style={styles.body}>
            ここから先は、メモや評価などの個人的な情報が見えます。持ち主本人ですか？
          </Text>
          <Button label="はい、持ち主です" onPress={onConfirmed} />
          <Button label="まだ返していない" variant="secondary" onPress={() => setAsking(false)} />
        </>
      ) : (
        <Button
          label={authenticating ? "確認しています..." : "持ち主が受け取った"}
          onPress={() => (lockEnabled ? void confirm() : setAsking(true))}
          disabled={authenticating}
        />
      )}
      {onCancel && !asking && (
        <Pressable onPress={onCancel} style={styles.link} accessibilityRole="button">
          <Text style={styles.linkText}>みんなでの続きに戻る</Text>
        </Pressable>
      )}
      <Text style={styles.note} accessibilityLiveRegion="polite">
        {failed
          ? "確認できませんでした。持ち主の方がもう一度お試しください。"
          : lockEnabled
            ? "端末の本人確認をしてから、いつもの画面に戻ります。"
            : "この確認は押し間違いを防ぐためのものです。ほかの人に見られないようにするには、設定で「アプリロック」を有効にしてください。"}
      </Text>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    root: { flex: 1, padding: 24, gap: 16, justifyContent: "center" },
    title: { fontSize: 22, fontWeight: "800", color: c.ink, textAlign: "center" },
    body: { fontSize: 14, lineHeight: 21, color: c.body, textAlign: "center" },
    note: { fontSize: 12, lineHeight: 18, color: c.sub, textAlign: "center" },
    link: { minHeight: 44, justifyContent: "center", alignSelf: "center" },
    linkText: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
