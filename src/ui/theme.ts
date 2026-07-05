/**
 * アプリ共通のデザイントークン。
 *
 * 「保存した店を、今夜行く一店に決める」アプリとして、提灯・暖簾を思わせる
 * 朱色(vermilion)を主役に、温かみのある紙色の背景でまとめる。
 * 画面・コンポーネントの配色は原則ここから参照する(青系の直書きは廃止)。
 */
export const colors = {
  /** 主要アクション(保存・決定)の朱色。 */
  primary: "#D9482B",
  /** 押下時・強調テキスト用の深い朱色。 */
  primaryDark: "#A9331E",
  /** 朱色の淡い背景(選択チップ・タイルの地)。 */
  primarySoft: "#FBEDE6",
  /** 朱色系の枠線。 */
  primaryBorder: "#F0C9B9",

  /** 画面の地色。真っ白ではなく温かい紙色。 */
  background: "#FAF6F0",
  /** カード・入力欄などの面。 */
  surface: "#FFFFFF",
  /** 面の枠線(温かみのあるグレージュ)。 */
  border: "#E8DFD3",

  /** 見出し・本文の墨色。 */
  ink: "#26201B",
  /** 補足テキスト。 */
  sub: "#7A6E62",
  /** さらに弱い注釈・未評価表示。 */
  faint: "#A99C8D",

  /** 殿堂入りのゴールド。 */
  gold: "#E8A800",
  goldDeep: "#B47E00",
  goldSoft: "#FBEDC2",
  /** 殿堂入り面の枠線。暖色背景から浮かせるための境界色。 */
  goldBorder: "#E3C87E",
  /** 殿堂入りバッジの光沢グラデーション(上=明るい金→下=深い金)。 */
  goldGradient: ["#F6C544", "#E8A800", "#C98F00"],

  /** 訪問済み・完了系。 */
  success: "#0E9F6E",
  /** 削除・危険系。 */
  danger: "#DC2626",

  /** 行きたい度(walk)・お気に入り度(heart)・評価(star)のシンボル色。 */
  walk: "#D9482B",
  heart: "#E64980",
  star: "#F5A623",
  ratingOff: "#DED4C6",

  /** 決定モード別のアクセント。 */
  gacha: "#D9482B",
  swipe: "#0E9488",
  together: "#7952B3",
} as const;

/** 角丸の基準値。 */
export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
} as const;

/**
 * 通常アイテムの面スタイル。保存/探す/記録の一覧で、白地が背景に沈まないよう
 * 薄い境界線とごく弱い影を付ける。
 */
export const cardSurface = {
  backgroundColor: colors.surface,
  borderWidth: 1,
  borderColor: colors.border,
  shadowColor: "#000000",
  shadowOpacity: 0.06,
  shadowRadius: 7,
  shadowOffset: { width: 0, height: 2 },
  elevation: 1,
} as const;

/**
 * 殿堂入りアイテムの面スタイル。背景が暖色のため薄黄色だけでは溶け込む。
 * 薄い金の枠線+ごく弱いシャドウで境界を立たせる(一覧行・候補行・結果カードで共用)。
 */
export const hofSurface = {
  backgroundColor: colors.goldSoft,
  borderWidth: 1,
  borderColor: colors.goldBorder,
  shadowColor: colors.goldDeep,
  shadowOpacity: 0.18,
  shadowRadius: 5,
  shadowOffset: { width: 0, height: 2 },
  elevation: 2,
} as const;
