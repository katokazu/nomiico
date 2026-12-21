import { create } from "zustand";

/**
 * 通知許可の文脈付きシートの表示状態 (docs/specs/resurfacing.md #Functional Requirements)。
 * 保存完了画面/登録フォームは閉じながら出すことがあるため、シート本体はルートに置き、
 * 各画面はここを開くだけにする。
 */
interface NotificationPromptState {
  visible: boolean;
  open: () => void;
  close: () => void;
}

export const useNotificationPromptStore = create<NotificationPromptState>((set) => ({
  visible: false,
  open: () => set({ visible: true }),
  close: () => set({ visible: false }),
}));
