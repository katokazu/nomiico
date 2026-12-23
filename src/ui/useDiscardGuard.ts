import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "react-native";

/**
 * 保存していない入力を、確認なしに失わせない (docs/specs/save-and-browse.md A5)。
 * ヘッダーの戻る・戻るジェスチャー・Android の戻るのどれでも同じ確認を出す。
 *
 * 保存などで本当に閉じるときは leave() に閉じる処理を渡す。確認を外した描画が
 * 終わってから実行するので、保存直後に破棄の確認が出ない。
 */
export function useDiscardGuard({
  dirty,
  message = "保存していない入力があります。",
  onSaveDraft,
}: {
  dirty: boolean;
  message?: string;
  /** 途中保存できる画面だけ渡す。成功したら画面側で leave() を呼ぶ。 */
  onSaveDraft?: () => void;
}) {
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState<{ action: () => void } | null>(null);

  usePreventRemove(dirty && !leaving, ({ data }) => {
    const discard = {
      text: "破棄",
      style: "destructive" as const,
      onPress: () => setLeaving({ action: () => navigation.dispatch(data.action) }),
    };
    const stay = { text: "編集を続ける", style: "cancel" as const };
    Alert.alert(
      "入力内容をどうしますか？",
      message,
      onSaveDraft
        ? [stay, discard, { text: "あとで整理に保存", onPress: onSaveDraft }]
        : [stay, discard],
      { cancelable: true },
    );
  });

  // 確認の有無で react-navigation がこの設定(iOS の戻るボタン長押しメニュー)を切り替えるため、常に切っておく。
  // 閉じる瞬間に切り替わると、Android では取り除いた画面のヘッダーが更新されてアプリが落ちる。
  useEffect(() => {
    navigation.setOptions({ headerBackButtonMenuEnabled: false });
  }, [navigation]);

  useEffect(() => {
    leaving?.action();
  }, [leaving]);

  return useCallback((action: () => void) => setLeaving({ action }), []);
}
