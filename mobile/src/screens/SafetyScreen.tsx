import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fingerprint, safetyNumber, verifyKeyLog } from '../crypto';
import { useStore } from '../store';
import { colors, common } from '../theme';

/** Safety number + key-history check (protects against a server that swaps public keys). */
export default function SafetyScreen({ contactId, onBack }: { contactId: string; onBack: () => void }) {
  const store = useStore();
  const insets = useSafeAreaInsets();
  const contact = store.contacts[contactId];
  const [logResult, setLogResult] = useState<string>('');
  const [checking, setChecking] = useState(false);

  if (!contact) {
    return null;
  }

  const groups = contact.publicKey ? safetyNumber(store.keys.publicKey, contact.publicKey) : [];

  const checkLog = async () => {
    setChecking(true);
    try {
      const [theirs, mine] = await Promise.all([store.api.keyLog(contact.id), store.api.keyLog(store.me.id)]);
      const p1 = verifyKeyLog(contact.id, theirs, contact.publicKey);
      const p2 = verifyKeyLog(store.me.id, mine, store.keys.publicKey);
      if (!p1 && !p2) {
        setLogResult(
          `✅ Key history is consistent.\n${contact.username}: ${theirs.length} key(s) ever published.\n` +
            `You: ${mine.length} key(s) ever published.`,
        );
      } else {
        setLogResult(`❌ Problem found: ${p1 ?? p2}. Do not trust this chat until you verify in person.`);
      }
    } catch (e: any) {
      setLogResult(`Could not check: ${e?.message ?? 'error'}`);
    } finally {
      setChecking(false);
    }
  };

  return (
    <View style={styles.flex}>
      <View style={[common.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={onBack}>
          <Text style={common.headerButton}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={[common.headerTitle, styles.ml]}>Verify {contact.username}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {groups.length === 0 ? (
          <Text style={styles.p}>{contact.username} has not opened the app yet, so there is no key to verify.</Text>
        ) : (
          <>
            <Text style={styles.p}>
              Compare this safety number with the one on {contact.username}'s phone (in person or on a call). If
              they match, nobody is in the middle of your chat.
            </Text>
            <View style={styles.grid}>
              {groups.map((g, i) => (
                <Text key={i} style={styles.group}>
                  {g}
                </Text>
              ))}
            </View>
            <Text style={styles.label}>Your key fingerprint</Text>
            <Text style={styles.mono}>{fingerprint(store.keys.publicKey)}</Text>
            <Text style={styles.label}>{contact.username}'s key fingerprint</Text>
            <Text style={styles.mono}>{fingerprint(contact.publicKey!)}</Text>

            <TouchableOpacity
              style={[common.button, styles.mt]}
              onPress={() => store.setVerified(contact.id, !contact.verified)}>
              <Text style={common.buttonText}>{contact.verified ? 'Mark as not verified' : 'Numbers match — mark verified'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[common.button, styles.secondary]} onPress={checkLog} disabled={checking}>
              {checking ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Text style={[common.buttonText, { color: colors.primary }]}>Check key history (tamper test)</Text>
              )}
            </TouchableOpacity>
            {logResult ? <Text style={[styles.p, styles.mt]}>{logResult}</Text> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  ml: { marginLeft: 8 },
  body: { padding: 20 },
  p: { fontSize: 15, color: colors.text, lineHeight: 21 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 16,
    marginVertical: 20,
  },
  group: { width: '30%', textAlign: 'center', fontSize: 20, fontFamily: 'monospace', marginVertical: 6, color: colors.text },
  label: { fontSize: 13, color: colors.muted, marginTop: 12 },
  mono: { fontFamily: 'monospace', fontSize: 14, color: colors.text, marginTop: 4 },
  mt: { marginTop: 20 },
  secondary: { marginTop: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.primary },
});
