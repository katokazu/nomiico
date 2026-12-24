import { Text, type StyleProp, type TextStyle } from "react-native";

import { linkify } from "@/domain/linkify";
import { copyText, openLink } from "@/ui/openLink";
import { colors } from "@/ui/theme";

/** メモの閲覧用。HTTP(S) だけをタップで開き、長押しでコピーできる (QUICK02)。編集中には使わない。 */
export function LinkedText({
  text,
  style,
  numberOfLines,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {linkify(text).map((part, index) =>
        part.url ? (
          <Text
            key={index}
            style={{ color: colors.primaryDark, textDecorationLine: "underline" }}
            onPress={() => openLink(part.url!)}
            onLongPress={() => void copyText("URL", part.url!)}
            accessibilityRole="link"
          >
            {part.text}
          </Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
}
