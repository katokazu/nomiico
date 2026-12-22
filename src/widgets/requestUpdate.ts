/**
 * ホーム画面ウィジェットの更新依頼(Android 以外)。ウィジェットは Android 先行のため何もしない
 * (docs/adr/0012-home-widget-android-first.md)。Android では requestUpdate.android.ts が使われる。
 */
export function requestTodayWidgetUpdate(): void {
  // iOS / Web ではウィジェットを置けないので何もしない。
}
