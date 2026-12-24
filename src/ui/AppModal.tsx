import { Modal as NativeModal, type ModalProps } from "react-native";

import { useHandoffStore } from "@/services/handoff";
import { useAppLockStore } from "@/services/lock/appLock";

/**
 * アプリロック中と手渡し中は出さない Modal。Modal は別の窓に出て、ルートの目隠しより手前に残るため、
 * 画面では react-native の Modal を直接使わずこれを使う。
 */
export function Modal({ visible = true, ...props }: ModalProps) {
  const locked = useAppLockStore((state) => state.locked);
  const handoff = useHandoffStore((state) => state.active);
  return <NativeModal {...props} visible={visible && !locked && !handoff} />;
}
