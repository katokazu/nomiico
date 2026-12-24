import { router } from "expo-router";

import { localSqliteRepository } from "@/data/sqlite";
import type { Shortcut } from "@/domain/shortcuts";
import { planShortcut, type ShortcutPlan } from "@/services/shortcuts";
import { useConditionRequestStore } from "@/state/conditionRequestStore";
import { useGachaRequestStore } from "@/state/gachaRequestStore";
import { useSingleMutation } from "@/state/useSingleMutation";
import { showToast } from "@/ui/Toast";

export function useRunShortcut() {
  const putGachaRequest = useGachaRequestStore((state) => state.put);
  return useSingleMutation<ShortcutPlan, Shortcut>({
    mutationFn: (shortcut) => planShortcut(localSqliteRepository, shortcut),
    onSuccess: (plan, shortcut) => {
      if (plan.kind === "needsFix") {
        showToast("削除したラベルが条件に残っています。条件を直してください");
        router.push({ pathname: "/shortcut-form", params: { id: shortcut.id } });
        return;
      }
      if (plan.kind === "list") {
        useConditionRequestStore.setState({ search: shortcut.criteria });
        router.navigate("/search");
        return;
      }
      const request = putGachaRequest({
        source: "shortcut",
        title: shortcut.name,
        filter: plan.filter,
        restaurantIds: plan.restaurantIds,
        draw: shortcut.draw,
        autoStart: plan.autoStart,
      });
      router.push({ pathname: "/decide/gacha", params: { request } });
    },
    onError: () => showToast("開けませんでした。もう一度お試しください"),
  });
}
