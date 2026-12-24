import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import {
  Image,
  StyleSheet,
  Text,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import type { Restaurant } from "@/domain/models";
import { CENTER, coverLayout, type RestaurantPhoto } from "@/domain/photos";
import { cachedThumbnail, forgetThumbnail, requestThumbnail } from "@/services/media/thumbnails";
import { colors, themedStyles } from "@/ui/theme";
import { isTagIconName } from "@/ui/tagIcons";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
type Focus = Pick<RestaurantPhoto, "focusX" | "focusY">;

export interface RestaurantImageProps {
  uri?: string;
  style: StyleProp<ImageStyle>;
  iconSize?: number;
  showLabel?: boolean;
  /** 切り抜いて見せるときの中心。省略時は中央。 */
  focus?: Focus;
  /** 一覧・候補で縮小画像を使う。拡大やOCRには保存画像を使うこと。 */
  thumbnail?: boolean;
  /** 写真が無いときに代わりに見せるもの。 */
  emoji?: string;
  fallbackIcon?: IconName;
  onError?: () => void;
}

/**
 * 店舗・訪問・下書きの画像。写真が無ければ絵文字・アイコンを、保存したのに読めない
 * (ファイルが失われた)ときは、それと分かる表示を出す (docs/specs/choice-and-visit.md U5)。
 */
export function RestaurantImage({
  uri,
  style,
  iconSize = 24,
  showLabel = true,
  focus,
  thumbnail = false,
  emoji,
  fallbackIcon,
  onError,
}: RestaurantImageProps) {
  const [brokenUri, setBrokenUri] = useState<string>();
  // 表示中に縮小画像ができても差し替えない(ちらつきを避ける)。次に開いたときから使う。
  const [choice, setChoice] = useState({ uri, source: pickSource(uri, thumbnail) });
  if (choice.uri !== uri) setChoice({ uri, source: pickSource(uri, thumbnail) });
  useEffect(() => {
    if (thumbnail) requestThumbnail(uri);
  }, [uri, thumbnail]);

  const broken = !!uri && brokenUri === uri;
  if (uri && !broken) {
    const source = choice.uri === uri ? (choice.source ?? uri) : uri;
    const handleError = () => {
      if (source !== uri) {
        // 縮小画像だけが消えている。保存画像で見せ、次のために作り直す。
        forgetThumbnail(uri);
        setChoice({ uri, source: uri });
        requestThumbnail(uri);
        return;
      }
      setBrokenUri(uri);
      onError?.();
    };
    if (focus && (focus.focusX !== CENTER || focus.focusY !== CENTER)) {
      return <FocusedImage source={source} style={style} focus={focus} onError={handleError} />;
    }
    return <Image source={{ uri: source }} style={style} onError={handleError} />;
  }
  return (
    <View style={[style, styles.placeholder]}>
      {emoji ? (
        <Text style={{ fontSize: iconSize * 1.3 }} allowFontScaling={false}>
          {emoji}
        </Text>
      ) : (
        <Ionicons
          name={fallbackIcon ?? (broken ? "alert-circle-outline" : "image-outline")}
          size={iconSize}
          color={colors.faint}
        />
      )}
      {showLabel && (broken || !(emoji || fallbackIcon)) && (
        <Text style={styles.label}>{broken ? "画像を表示できません" : "No Image"}</Text>
      )}
    </View>
  );
}

/** 店の表紙。表示位置と、写真が無いときの絵文字・ジャンルのアイコンを反映する (QUICK01・QUICK04)。 */
export function RestaurantCover({
  restaurant,
  ...props
}: Omit<RestaurantImageProps, "uri" | "focus" | "emoji" | "fallbackIcon"> & {
  restaurant: Pick<Restaurant, "thumbnailUrl" | "photos" | "emoji" | "genres">;
}) {
  const icon = restaurant.genres.find((genre) => isTagIconName(genre.icon))?.icon;
  return (
    <RestaurantImage
      thumbnail
      {...props}
      uri={restaurant.thumbnailUrl}
      focus={restaurant.photos?.[0]}
      emoji={restaurant.emoji}
      fallbackIcon={(icon as IconName | undefined) ?? "restaurant-outline"}
    />
  );
}

function pickSource(uri: string | undefined, thumbnail: boolean): string | undefined {
  return (thumbnail && cachedThumbnail(uri)) || uri;
}

interface Size {
  width: number;
  height: number;
}

/** 見せたい位置が中央でない写真。枠と画像の大きさが分かるまでは、中央で切り抜いて見せる。 */
export function FocusedImage({
  source,
  style,
  focus,
  onError,
}: {
  source: string;
  style: StyleProp<ImageStyle>;
  focus: Focus;
  onError?: () => void;
}) {
  const [frame, setFrame] = useState<Size>();
  const [image, setImage] = useState<Size & { source: string }>();
  const placed =
    frame && image?.source === source && image.width > 0 && image.height > 0
      ? coverLayout(frame, image, focus)
      : undefined;
  return (
    <View
      style={[style as StyleProp<ViewStyle>, styles.clip]}
      onLayout={({ nativeEvent }) => setFrame(nativeEvent.layout)}
    >
      <Image
        source={{ uri: source }}
        style={placed ? [styles.placed, placed] : StyleSheet.absoluteFill}
        resizeMode="cover"
        onLoad={({ nativeEvent: { source: loaded } }) =>
          setImage({ source, width: loaded.width, height: loaded.height })
        }
        onError={onError}
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    clip: { overflow: "hidden" },
    placed: { position: "absolute" },
    placeholder: {
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      backgroundColor: c.surfaceAlt,
    },
    label: { fontSize: 11, fontWeight: "700", color: c.faint },
  }),
);
