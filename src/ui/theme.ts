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
  goldSoft: "#FFF7DF",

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
