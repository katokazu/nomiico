import { useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { ViewableImage } from "@/ui/ImageViewer";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { themedStyles } from "@/ui/theme";

/** 店舗写真を横に並べて見せる (UX10)。押すと全体を大きく表示し、続けて見られる。 */
export function RestaurantPhotos({
  restaurant,
  onError,
}: {
  restaurant: Restaurant;
  /** 表紙が読めなかったとき。 */
  onError?: () => void;
}) {
  const { width } = useWindowDimensions();
  const [frame, setFrame] = useState(width - 40);
  const photos = restaurant.photos ?? [];
  if (photos.length === 0) {
    return <RestaurantCover restaurant={restaurant} style={styles.image} iconSize={48} />;
  }
  const uris = photos.map((photo) => photo.uri);
  // 2枚目が少し見えるようにして、続きがあることを伝える。
  const itemWidth = photos.length > 1 ? frame * 0.88 : frame;
  return (
    <View onLayout={({ nativeEvent }) => setFrame(nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        scrollEnabled={photos.length > 1}
        showsHorizontalScrollIndicator={false}
        snapToInterval={itemWidth + 10}
        decelerationRate="fast"
        contentContainerStyle={styles.strip}
      >
        {photos.map((photo, index) => (
          <ViewableImage
            key={photo.uri}
            uri={photo.uri}
            uris={uris}
            focus={photo}
            style={[styles.image, { width: itemWidth }]}
            iconSize={48}
            onError={index === 0 ? onError : undefined}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    strip: { gap: 10 },
    image: { width: "100%", height: 200, borderRadius: 16, backgroundColor: c.surfaceAlt },
  }),
);
