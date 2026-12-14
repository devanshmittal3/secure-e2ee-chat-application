import React, { useEffect, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UserDto } from '../api';
import { Contact, useStore } from '../store';
import { colors, common } from '../theme';

function timeLabel(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  }
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

export default function ChatListScreen({
  onOpenChat,
  onLogout,
}: {
  onOpenChat: (contactId: string) => void;
  onLogout: () => void;
}) {
  const store = useStore();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserDto[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const r = await store.api.search(q);
        if (!cancelled) {
          setResults(r);
        }
      } catch {
        if (!cancelled) {
          setResults([]);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, store.api]);

  const startChat = async (u: UserDto) => {
    const c = await store.addContact(u);
    setQuery('');
    onOpenChat(c.id);
  };

  const statusText =
    store.status === 'online' ? 'Connected' : store.status === 'connecting' ? 'Connecting…' : 'Offline — retrying';

  const renderContact = ({ item }: { item: Contact }) => (
    <TouchableOpacity style={styles.row} onPress={() => onOpenChat(item.id)}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{item.username.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={styles.flex}>
        <View style={styles.rowTop}>
          <Text style={styles.name} numberOfLines={1}>
            {item.username} {item.verified ? '✅' : ''}
          </Text>
          <Text style={styles.time}>{item.lastText ? timeLabel(item.lastTs) : ''}</Text>
        </View>
        <View style={styles.rowTop}>
          <Text style={styles.preview} numberOfLines={1}>
            {item.keyChanged ? '⚠ Security code changed' : item.lastText || 'Tap to start an encrypted chat'}
          </Text>
          {item.unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{item.unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.flex}>
      <View style={[common.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.flex}>
          <Text style={common.headerTitle}>SecureChat</Text>
          <Text style={styles.sub}>
            @{store.me.username} · {statusText}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() =>
            Alert.alert('Log out?', 'Your chats stay encrypted on this phone.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Log out', style: 'destructive', onPress: onLogout },
            ])
          }>
          <Text style={common.headerButton}>Log out</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchBox}>
        <TextInput
          style={common.input}
          placeholder="Search username to start a chat"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          value={query}
          onChangeText={setQuery}
        />
      </View>

      {query.trim().length >= 2 ? (
        <FlatList
          data={results}
          keyExtractor={u => u.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.empty}>{searching ? 'Searching…' : 'No users found'}</Text>}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.row} onPress={() => startChat(item)}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{item.username.slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.name}>{item.username}</Text>
                <Text style={styles.preview}>
                  {item.publicKey ? 'Tap to chat' : 'Has not opened the app yet'}
                </Text>
              </View>
            </TouchableOpacity>
          )}
        />
      ) : (
        <FlatList
          data={store.sortedContacts()}
          extraData={store.getVersion()}
          keyExtractor={c => c.id}
          renderItem={renderContact}
          ListEmptyComponent={
            <Text style={styles.empty}>No chats yet. Search for your mentor's username above.</Text>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  sub: { color: '#DDE1FF', fontSize: 13, marginTop: 2 },
  searchBox: { padding: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.card,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.card },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  name: { fontSize: 16, fontWeight: '700', color: colors.text, flexShrink: 1 },
  time: { fontSize: 12, color: colors.muted, marginLeft: 8 },
  preview: { fontSize: 14, color: colors.muted, marginTop: 3, flex: 1 },
  badge: {
    backgroundColor: colors.accent,
    borderRadius: 11,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 40, paddingHorizontal: 32, fontSize: 15 },
});
