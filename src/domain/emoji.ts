/** 入力欄の最後の1文字が絵文字ならそれを返す。結合した絵文字(家族・肌の色など)も1つと数える。 */
export function lastEmoji(text: string): string {
  const match = text
    .trim()
    .match(
      /(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)$/u,
    );
  return match?.[0] ?? "";
}
