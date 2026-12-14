import React, { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fingerprint } from '../crypto';
import { Message, useStore } from '../store';
import { colors, common } from '../theme';

function clock(ts: number) {
  const d = new Date(ts);
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

function ticks(m: Message) {
  switch (m.status) {
    case 'sending':
      return { t: '🕓', c: colors.muted };
    case 'failed':
      return { t: '⚠ tap to retry', c: colors.danger };
    case 'sent':
      return { t: '✓', c: colors.muted };
    case 'delivered':
      return { t: '✓✓', c: colors.muted };
    case 'read':
      return { t: '✓✓', c: colors.read };
    default:
      return { t: '', c: colors.muted };
  }
}

export default function ChatScreen({
  contactId,
  onBack,
  onSafety,
}: {
  contactId: string;
  onBack: () => void;
  onSafety: () => void;
}) {
  const store = useStore();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const contact = store.contacts[contactId];
  // Newest first, because the list is inverted (it starts at the bottom like every chat app).
  const messages = (store.chats[contactId] ?? []).slice().reverse();

  useEffect(() => {
    store.openChat(contactId);
    return () => store.closeChat();
  }, [contactId, store]);

  if (!contact) {
    return null;
  }

  const send = async () => {
    const t = text.trim();
    if (!t) {
      return;
    }
    setText('');
    try {
      await store.sendText(contactId, t);
    } catch (e: any) {
      setText(t);
      Alert.alert('Cannot send', e?.message ?? 'Unknown error');
    }
  };

  // USP: the Encryption Inspector shows what actually travelled through the server.
  const inspect = (m: Message) => {
    if (!m.ciphertext) {
      Alert.alert('Encryption Inspector', 'This message has no ciphertext record yet.');
      return;
    }
    const keyOwner = m.mine ? store.me.username : contact.username;
    Alert.alert(
      'Encryption Inspector',
      `What the server stored:\n\n` +
        `Nonce (24 bytes):\n${m.nonce}\n\n` +
        `Ciphertext (${m.ciphertext.length} chars, base64):\n${m.ciphertext.slice(0, 120)}${
          m.ciphertext.length > 120 ? '…' : ''
        }\n\n` +
        `Cipher: XChaCha20-Poly1305\nKey: X25519 + HKDF-SHA256\nSender key fingerprint (${keyOwner}):\n` +
        fingerprint(m.mine ? store.keys.publicKey : contact.publicKey ?? store.keys.publicKey) +
        `\n\nOnly the two phones can turn this back into:\n"${m.text.slice(0, 80)}"`,
    );
  };

  const renderItem = ({ item }: { item: Message }) => {
    if (item.system) {
      return (
        <View style={styles.system}>
          <Text style={styles.systemText}>{item.text}</Text>
        </View>
      );
    }
    const tk = ticks(item);
    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onLongPress={() => inspect(item)}
        onPress={() => (item.status === 'failed' ? store.retry(contactId, item.id) : undefined)}
        style={[styles.bubble, item.mine ? styles.mine : styles.theirs]}>
        <Text style={styles.msgText}>{item.text}</Text>
        <View style={styles.meta}>
          <Text style={styles.time}>{clock(item.ts)}</Text>
          {item.mine ? <Text style={[styles.tick, { color: tk.c }]}>{tk.t}</Text> : null}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[common.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={onBack}>
          <Text style={common.headerButton}>‹ Back</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.flex2} onPress={onSafety}>
          <Text style={common.headerTitle} numberOfLines={1}>
            {contact.username}
          </Text>
          <Text style={styles.sub}>{contact.verified ? '✅ Verified · encrypted' : '🔒 Encrypted · tap to verify'}</Text>
        </TouchableOpacity>
      </View>

      {contact.keyChanged ? (
        <TouchableOpacity style={styles.warn} onPress={onSafety}>
          <Text style={styles.warnText}>
            ⚠ {contact.username}'s security code changed. Tap to verify before sharing anything sensitive.
          </Text>
        </TouchableOpacity>
      ) : null}

      <FlatList
        style={styles.flex}
        inverted
        data={messages}
        extraData={store.getVersion()}
        keyExtractor={m => m.id}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        ListFooterComponent={
          <Text style={styles.e2ee}>
            🔒 Messages are end-to-end encrypted. Long-press a message to inspect its encryption.
          </Text>
        }
      />

      <View style={[styles.inputRow, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <TextInput
          style={[common.input, styles.input]}
          placeholder="Message"
          placeholderTextColor={colors.muted}
          value={text}
          onChangeText={setText}
          multiline
          maxLength={4000}
        />
        <TouchableOpacity style={styles.send} onPress={send}>
          <Text style={styles.sendText}>➤</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  flex2: { flex: 1, marginLeft: 8 },
  sub: { color: '#DDE1FF', fontSize: 12, marginTop: 2 },
  list: { paddingHorizontal: 10, paddingVertical: 8 },
  bubble: { maxWidth: '80%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, marginVertical: 3 },
  mine: { backgroundColor: colors.mine, alignSelf: 'flex-end', borderBottomRightRadius: 4 },
  theirs: { backgroundColor: colors.theirs, alignSelf: 'flex-start', borderBottomLeftRadius: 4 },
  msgText: { fontSize: 16, color: colors.text },
  meta: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginTop: 2 },
  time: { fontSize: 11, color: colors.muted },
  tick: { fontSize: 12, marginLeft: 6, fontWeight: '700' },
  system: { alignSelf: 'center', backgroundColor: colors.warnBg, borderRadius: 10, padding: 8, marginVertical: 6 },
  systemText: { color: colors.warnText, fontSize: 13, textAlign: 'center' },
  warn: { backgroundColor: colors.warnBg, padding: 10 },
  warnText: { color: colors.warnText, fontSize: 13 },
  e2ee: {
    textAlign: 'center',
    color: colors.warnText,
    backgroundColor: colors.warnBg,
    fontSize: 12,
    padding: 8,
    borderRadius: 8,
    marginVertical: 10,
    marginHorizontal: 20,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 8,
    paddingTop: 8,
    backgroundColor: colors.bg,
  },
  input: { flex: 1, maxHeight: 120, borderRadius: 22 },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  sendText: { color: '#fff', fontSize: 20 },
});
