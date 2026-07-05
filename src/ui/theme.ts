/**
 * アプリ共通のデザイントークン。
 *
 * 「保存した店を、今夜行く一店に決める」アプリとして、提灯・暖簾を思わせる
 * 朱色(vermilion)を主役に、温かみのある紙色の背景でまとめる。
 * 画面・コンポーネントの配色は原則ここから参照する(hex直書きは廃止)。
 *
 * ライト/ダークの2パレットを持ち、`colors` は現在モードのパレットへ実行時に
 * 委譲するProxy。モジュールスコープのStyleSheetは `themedStyles()` でモードごとに
 * 遅延生成する。モード切替時はルート側で画面ツリーをremountして反映する
 * (src/ui/ThemeContext.tsx)。
 */

export type ThemeMode = "light" | "dark";

export interface ThemeColors {
  /** 主要アクション(保存・決定)の朱色。 */
  primary: string;
  /** 押下時・強調テキスト用の朱色(ダークでは明るめに反転)。 */
  primaryDark: string;
  /** 朱色の淡い背景(選択チップ・タイルの地)。 */
  primarySoft: string;
  /** 朱色系の枠線。 */
  primaryBorder: string;

  /** 画面の地色。 */
  background: string;
  /** カード・入力欄などの面。 */
  surface: string;
  /** 面より一段沈んだ地(メモ箱・押下ハイライト)。 */
  surfaceAlt: string;
  /** 面の枠線。 */
  border: string;
  /** モーダル背後の暗幕。 */
  backdrop: string;

  /** 見出しの墨色。 */
  ink: string;
  /** 本文・ラベル。 */
  body: string;
  /** 補足テキスト。 */
  sub: string;
  /** さらに弱い注釈・未評価表示。 */
  faint: string;
  /** primary地の上に載せる文字色。 */
  onPrimary: string;

  /** 殿堂入りのゴールド。 */
  gold: string;
  goldDeep: string;
  goldSoft: string;
  /** 殿堂入り面の枠線。暖色背景から浮かせるための境界色。 */
  goldBorder: string;
  /** 殿堂入りバッジの光沢グラデーション(上=明るい金→下=深い金)。 */
  goldGradient: readonly [string, string, string];

  /** 訪問済み・完了系。 */
  success: string;
  successDeep: string;
  successSoft: string;
  /** 削除・危険系。 */
  danger: string;
  dangerSoft: string;

  /** 行きたい度(walk)・お気に入り度(heart)・評価(star)のシンボル色。 */
  walk: string;
  heart: string;
  star: string;
  ratingOff: string;

  /** 決定モード別のアクセント。 */
  gacha: string;
  swipe: string;
  together: string;
}

export const lightColors: ThemeColors = {
  primary: "#D9482B",
  primaryDark: "#A9331E",
  primarySoft: "#FBEDE6",
  primaryBorder: "#F0C9B9",

  background: "#FAF6F0",
  surface: "#FFFFFF",
  surfaceAlt: "#F5F0E8",
  border: "#E8DFD3",
  backdrop: "rgba(17, 24, 39, 0.45)",

  ink: "#26201B",
  body: "#42403B",
  sub: "#7A6E62",
  faint: "#A99C8D",
  onPrimary: "#FFFFFF",

  gold: "#E8A800",
  goldDeep: "#B47E00",
  goldSoft: "#FBEDC2",
  goldBorder: "#E3C87E",
  goldGradient: ["#F6C544", "#E8A800", "#C98F00"],

  success: "#0E9F6E",
  successDeep: "#047857",
  successSoft: "#D1FAE5",
  danger: "#DC2626",
  dangerSoft: "#FEE2E2",

  walk: "#D9482B",
  heart: "#E64980",
  star: "#F5A623",
  ratingOff: "#DED4C6",

  gacha: "#D9482B",
  swipe: "#0E9488",
  together: "#7952B3",
};

export const darkColors: ThemeColors = {
  primary: "#E2664A",
  primaryDark: "#F0906F",
  primarySoft: "#43221A",
  primaryBorder: "#63311F",

  background: "#171310",
  surface: "#221C17",
  surfaceAlt: "#2C251E",
  border: "#3C332A",
  backdrop: "rgba(0, 0, 0, 0.6)",

  ink: "#F0E8DC",
  body: "#D5CBBD",
  sub: "#A69988",
  faint: "#7A6E5F",
  onPrimary: "#FFFFFF",

  gold: "#EFB320",
  goldDeep: "#DCA943",
  goldSoft: "#3A2E10",
  goldBorder: "#5C4B21",
  goldGradient: ["#F6C544", "#E8A800", "#C98F00"],

  success: "#34D399",
  successDeep: "#6EE7B7",
  successSoft: "#173B2C",
  danger: "#F87171",
  dangerSoft: "#41201F",

  walk: "#E2664A",
  heart: "#F06595",
  star: "#FFC94D",
  ratingOff: "#4C4337",

  gacha: "#E2664A",
  swipe: "#22B8A6",
  together: "#9C7BE8",
};

const palettes: Record<ThemeMode, ThemeColors> = { light: lightColors, dark: darkColors };

let currentMode: ThemeMode = "light";

export function getThemeMode(): ThemeMode {
  return currentMode;
}

/**
 * 現在モードを差し替える。表示への反映はThemeProviderのremountに委ねるため、
 * 呼び出しはThemeContext(と起動時の永続値復元)に限る。
 */
export function setThemeModeInternal(mode: ThemeMode): void {
  currentMode = mode;
}

/** 現在モードのパレットへ実行時に委譲する。描画中の参照は常に最新モードの値になる。 */
export const colors: ThemeColors = new Proxy({ ...lightColors } as ThemeColors, {
  get: (_target, prop) => palettes[currentMode][prop as keyof ThemeColors],
  ownKeys: () => Reflect.ownKeys(palettes[currentMode]),
  getOwnPropertyDescriptor: (_target, prop) =>
    Object.getOwnPropertyDescriptor(palettes[currentMode], prop),
});

/**
 * モジュールスコープのStyleSheetをテーマ対応にするラッパ。
 * ファクトリはスタイル参照時に現在モードで実行され、モードごとにキャッシュされる。
 *
 * 使い方: `const styles = themedStyles((c) => StyleSheet.create({ card: { backgroundColor: c.surface } }));`
 */
export function themedStyles<T extends object>(factory: (colors: ThemeColors) => T): T {
  const cache: Partial<Record<ThemeMode, T>> = {};
  const resolve = (): T => {
    const cached = cache[currentMode];
    if (cached) {
      return cached;
    }
    const created = factory(palettes[currentMode]);
    cache[currentMode] = created;
    return created;
  };
  return new Proxy({} as T, {
    get: (_target, prop) => resolve()[prop as keyof T],
    ownKeys: () => Reflect.ownKeys(resolve() as object),
    getOwnPropertyDescriptor: (_target, prop) =>
      Object.getOwnPropertyDescriptor(resolve(), prop),
  });
}

/** 角丸の基準値。 */
export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
} as const;

/**
 * 通常アイテムの面スタイル。保存/探す/記録の一覧で、白地が背景に沈まないよう
 * 薄い境界線とごく弱い影を付ける。テーマ解決のため関数(スプレッド時に実行)。
 */
export const cardSurface = (c: ThemeColors = colors) =>
  ({
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: "#000000",
    shadowOpacity: 0.06,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  }) as const;

/**
 * 殿堂入りアイテムの面スタイル。背景が暖色のため薄黄色だけでは溶け込む。
 * 薄い金の枠線+ごく弱いシャドウで境界を立たせる(一覧行・候補行・結果カードで共用)。
 */
export const hofSurface = (c: ThemeColors = colors) =>
  ({
    backgroundColor: c.goldSoft,
    borderWidth: 1,
    borderColor: c.goldBorder,
    shadowColor: c.goldDeep,
    shadowOpacity: 0.18,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  }) as const;
