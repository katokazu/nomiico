import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

import { APP_LOCK_GRACE_MS } from "@/config/appLock";

/**
 * アプリロック (docs/specs/follow-up/pins-and-personalization.md PLUS03)。
 * 本人確認は端末の機能に任せ、認証情報は持たない。有効かどうかだけを SecureStore に置く
 * (端末固有の設定なので、DBのバックアップで別の端末へ移らないようにする)。
 */
const KEY = "nomiico.app_lock";

interface AppLockState {
  /** 設定を読み終えたか。読み終えるまで中身を出さない。 */
  loaded: boolean;
  enabled: boolean;
  locked: boolean;
  /** アプリの切り替え画面などに中身を出さないための目隠し。認証は求めない。 */
  covered: boolean;
  authenticating: boolean;
  /** 直前の解除に失敗したか(キャンセルを含む)。 */
  failed: boolean;
  /** 端末の画面ロックが外されたため、アプリロックを解除したことの案内。 */
  notice?: string;
}

export const useAppLockStore = create<AppLockState>(() => ({
  loaded: false,
  enabled: false,
  locked: false,
  covered: false,
  authenticating: false,
  failed: false,
}));

const set = useAppLockStore.setState;
const get = useAppLockStore.getState;
let leftAt: number | null = null;

export async function loadAppLock(): Promise<void> {
  let enabled = true;
  try {
    enabled = (await SecureStore.getItemAsync(KEY)) === "1";
  } catch {
    // 読めないときは有効とみなす。設定していなくても、端末の本人確認で開ける。
  }
  set({ loaded: true, enabled, locked: enabled });
}

/** 端末に画面ロック(パスコード・指紋・顔など)が設定されているか。 */
export async function canUseAppLock(): Promise<boolean> {
  return (
    (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE
  );
}

async function authenticate(promptMessage: string): Promise<boolean> {
  if (get().authenticating) return false;
  set({ authenticating: true });
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: "キャンセル",
      // 生体認証に失敗しても、端末のパスコードで開けるようにする。
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  } finally {
    set({ authenticating: false });
  }
}

/** ロックを外す。失敗・キャンセルではロックしたまま。 */
export async function unlockApp(): Promise<boolean> {
  if (!get().locked) return true;
  if (!(await authenticate("nomiico を開く"))) {
    // 端末の画面ロック自体が外されたときは確かめる手段が無く、開けなくなる。
    // 画面ロックを外すには端末側の本人確認が要るので、アプリロックも外す。
    const secured = await canUseAppLock().catch(() => true);
    if (secured) {
      set({ failed: true });
      return false;
    }
    await SecureStore.setItemAsync(KEY, "0").catch(() => {});
    set({
      enabled: false,
      locked: false,
      covered: false,
      notice: "端末の画面ロックが設定されていないため、アプリロックを解除しました",
    });
    return true;
  }
  leftAt = null;
  set({ locked: false, covered: false, failed: false });
  return true;
}

export type SetLockResult = "done" | "cancelled" | "unavailable";

/** 有効・無効のどちらに変えるときも本人確認をする。 */
export async function setAppLockEnabled(enabled: boolean): Promise<SetLockResult> {
  if (enabled === get().enabled) return "done";
  if (enabled && !(await canUseAppLock())) return "unavailable";
  if (!(await authenticate(enabled ? "アプリロックを有効にする" : "アプリロックを無効にする"))) {
    return "cancelled";
  }
  await SecureStore.setItemAsync(KEY, enabled ? "1" : "0");
  set({ enabled, locked: false, covered: false });
  return "done";
}

/** 本人かどうかだけを確かめる。アプリロックが無効なら確認しない(手渡しの終了に使う)。 */
export async function confirmOwner(promptMessage: string): Promise<boolean> {
  return get().enabled ? authenticate(promptMessage) : true;
}

/** AppState の変化を受ける。認証画面そのものが前後に動くことがあるので、認証中は数えない。 */
export function handleAppStateForLock(next: string, now: number = Date.now()): void {
  const { enabled, authenticating, locked } = get();
  if (!enabled || authenticating) return;
  if (next === "active") {
    const away = leftAt === null ? null : now - leftAt;
    leftAt = null;
    set({ covered: false, locked: locked || (away !== null && away >= APP_LOCK_GRACE_MS) });
    return;
  }
  if (next === "background") {
    leftAt ??= now;
    // 猶予が無いなら、戻ったときの最初の描画に間に合うよう離れた時点でかける。
    if (APP_LOCK_GRACE_MS === 0) set({ locked: true });
  }
  set({ covered: true });
}
