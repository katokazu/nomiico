import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  getTipProducts,
  isPurchasesAvailable,
  purchaseTip,
  type TipProduct,
} from "@/services/purchases/revenueCat";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 開発を応援する(応援課金) (docs/specs/pro-features.md #応援課金)。
 * 機能は何も解放しない消耗型の課金。何度でも送れる。入口は設定画面の 1 か所だけ。
 */
export default function SupportScreen() {
  const available = isPurchasesAvailable();
  const productsQuery = useQuery({
    queryKey: ["tipProducts"],
    queryFn: getTipProducts,
    enabled: available,
  });

  const purchase = useMutation({
    mutationFn: purchaseTip,
    onSuccess: (outcome) => {
      if (outcome === "purchased") {
        Alert.alert("ありがとうございます！", "いただいた応援は、nomiico の開発に大切に使います。");
      }
    },
    onError: () => {
      Alert.alert("購入できませんでした", "通信状況を確認して、もう一度お試しください。");
    },
  });

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      <View style={styles.hero}>
        <Ionicons name="heart" size={28} color={colors.primary} />
        <Text style={styles.title}>nomiico を応援する</Text>
        <Text style={styles.body}>
          nomiico は個人で開発しています。気に入っていただけたら、応援してもらえるとうれしいです。
          応援しても機能は変わりません。何度でも送れます。
        </Text>
      </View>

      {!available ? (
        <Text style={styles.notice}>このビルドでは、ストアでの購入はまだ使えません。</Text>
      ) : productsQuery.isLoading ? (
        <ActivityIndicator color={colors.primary} />
      ) : productsQuery.isError || (productsQuery.data?.length ?? 0) === 0 ? (
        <Text style={styles.notice}>
          ストアから商品を読み込めませんでした。時間をおいてもう一度お試しください。
        </Text>
      ) : (
        <View style={styles.list}>
          {productsQuery.data?.map((product) => (
            <TipRow
              key={product.id}
              product={product}
              disabled={purchase.isPending}
              onPress={() => purchase.mutate(product)}
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function TipRow({
  product,
  disabled,
  onPress,
}: {
  product: TipProduct;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, (pressed || disabled) && styles.rowDim]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${product.label}を応援する、${product.priceString}`}
    >
      <Ionicons name={product.icon} size={22} color={colors.primary} />
      <Text style={styles.rowLabel}>{product.label}</Text>
      <Text style={styles.price}>{product.priceString}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 20 },
    hero: {
      alignItems: "center",
      gap: 10,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 20,
    },
    title: { fontSize: 18, fontWeight: "800", color: c.ink },
    body: { fontSize: 14, lineHeight: 21, color: c.body },
    notice: { fontSize: 14, lineHeight: 20, color: c.sub, textAlign: "center" },
    list: { gap: 12 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 16,
      paddingVertical: 16,
    },
    rowDim: { opacity: 0.6 },
    rowLabel: { flex: 1, fontSize: 15, fontWeight: "600", color: c.ink },
    price: { fontSize: 15, fontWeight: "800", color: c.primary },
  }),
);
