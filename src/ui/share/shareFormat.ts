/** シェア画像の形。story は縦長(9:16)、square は正方形。単位は px。 */
export const SHARE_FORMATS = {
  story: { label: "縦長", width: 1080, height: 1920 },
  square: { label: "正方形", width: 1080, height: 1080 },
} as const;

export type ShareFormat = keyof typeof SHARE_FORMATS;
