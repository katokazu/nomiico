import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

import {
  handleAppStateForLock,
  loadAppLock,
  setAppLockEnabled,
  unlockApp,
  useAppLockStore,
} from "./appLock";

jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn() }));
jest.mock("expo-local-authentication", () => ({
  SecurityLevel: { NONE: 0, SECRET: 1 },
  getEnrolledLevelAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));

const read = SecureStore.getItemAsync as jest.Mock;
const write = SecureStore.setItemAsync as jest.Mock;
const level = LocalAuthentication.getEnrolledLevelAsync as jest.Mock;
const auth = LocalAuthentication.authenticateAsync as jest.Mock;
const state = () => useAppLockStore.getState();

beforeEach(() => {
  jest.resetAllMocks();
  write.mockResolvedValue(undefined);
  level.mockResolvedValue(1);
  auth.mockResolvedValue({ success: true });
  useAppLockStore.setState({ loaded: false, enabled: false, locked: false, covered: false });
});

describe("アプリロック (PLUS03)", () => {
  it("有効なら起動時にロックし、失敗・キャンセルでは開かず、成功で開く", async () => {
    read.mockResolvedValue("1");
    await loadAppLock();
    expect(state()).toMatchObject({ loaded: true, locked: true });
    auth.mockResolvedValueOnce({ success: false, error: "user_cancel" });
    expect(await unlockApp()).toBe(false);
    expect(state().locked).toBe(true);
    expect(await unlockApp()).toBe(true);
    expect(state().locked).toBe(false);
  });

  it("設定を読めないときは閉じたままにする", async () => {
    read.mockRejectedValue(new Error("keystore"));
    await loadAppLock();
    expect(state().locked).toBe(true);
  });

  it("端末に画面ロックが無ければ有効にできない", async () => {
    level.mockResolvedValue(0);
    expect(await setAppLockEnabled(true)).toBe("unavailable");
    expect(state().enabled).toBe(false);
    expect(auth).not.toHaveBeenCalled();
  });

  it("無効にするときも本人確認をし、できなければ有効なまま", async () => {
    expect(await setAppLockEnabled(true)).toBe("done");
    auth.mockResolvedValueOnce({ success: false });
    expect(await setAppLockEnabled(false)).toBe("cancelled");
    expect(state().enabled).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("離れて戻るとロックし、認証画面が前に出ただけではロックし直さない", async () => {
    await setAppLockEnabled(true);
    handleAppStateForLock("inactive");
    expect(state()).toMatchObject({ covered: true, locked: false });
    handleAppStateForLock("active");
    expect(state()).toMatchObject({ covered: false, locked: false });

    handleAppStateForLock("background");
    handleAppStateForLock("active");
    expect(state().locked).toBe(true);
    auth.mockImplementationOnce(async () => {
      handleAppStateForLock("background");
      handleAppStateForLock("active");
      return { success: true };
    });
    expect(await unlockApp()).toBe(true);
    expect(state()).toMatchObject({ locked: false, covered: false });
  });

  it("端末の画面ロックが外されていたら、開けなくなる代わりにロックを解除して知らせる", async () => {
    await setAppLockEnabled(true);
    useAppLockStore.setState({ locked: true });
    level.mockResolvedValue(0);
    auth.mockResolvedValue({ success: false, error: "passcode_not_set" });
    expect(await unlockApp()).toBe(true);
    expect(state()).toMatchObject({ enabled: false, locked: false });
    expect(state().notice).toBeTruthy();
  });

  it("無効なときは、離れて戻っても何も隠さない", () => {
    handleAppStateForLock("background");
    expect(state()).toMatchObject({ locked: false, covered: false });
  });
});
