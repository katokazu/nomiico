import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { DEVELOPER_CONTACT_EMAIL } from "@/config/contact";
import { isValidEmail, submitContact } from "@/services/contact";
import { Button } from "@/ui/Button";
import { colors, themedStyles } from "@/ui/theme";

/** 設定配下の「ご意見・ご要望」フォーム。固定の開発者宛に投稿先からメール送信する。 */
export default function ContactScreen() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  const mutation = useMutation({
    mutationFn: () => submitContact({ email, message }),
    onSuccess: () => {
      Alert.alert("送信しました", "ご意見ありがとうございます。", [
        { text: "OK", onPress: () => router.back() },
      ]);
      setEmail("");
      setMessage("");
    },
    onError: () => {
      Alert.alert("送信できませんでした", "通信状況を確認して、もう一度お試しください。");
    },
  });

  const trimmedEmail = email.trim();
  const trimmedMessage = message.trim();
  const canSubmit = isValidEmail(trimmedEmail) && trimmedMessage.length > 0 && !mutation.isPending;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>ご意見・ご要望</Text>
          <Text style={styles.body}>
            返信が必要な内容も送れるよう、メールアドレスを添えて開発者宛に送信します。
          </Text>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>メールアドレス</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.faint}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="emailAddress"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>お問い合わせ内容</Text>
          <TextInput
            style={[styles.input, styles.memo]}
            value={message}
            onChangeText={setMessage}
            placeholder="困っていること、欲しい機能など"
            placeholderTextColor={colors.faint}
            multiline
            textAlignVertical="top"
          />
        </View>

        <Button
          label={mutation.isPending ? "送信中..." : "送信する"}
          icon="send-outline"
          onPress={() => mutation.mutate()}
          disabled={!canSubmit}
        />

        <Text style={styles.note}>送信先: {DEVELOPER_CONTACT_EMAIL}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    container: { padding: 20, gap: 18 },
    header: { gap: 8 },
    title: { fontSize: 24, fontWeight: "800", color: c.ink },
    body: { fontSize: 14, lineHeight: 21, color: c.body },
    field: { gap: 8 },
    label: { fontSize: 14, fontWeight: "700", color: c.body },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    memo: { minHeight: 160 },
    note: { fontSize: 12, color: c.sub, textAlign: "center" },
  }),
);
