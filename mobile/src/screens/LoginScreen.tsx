import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { login, register } from '../api';
import { Session, saveSession } from '../storage';
import { colors, common } from '../theme';

export default function LoginScreen({ onLoggedIn }: { onLoggedIn: (s: Session) => void }) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    if (!username.trim() || !password) {
      setError('Enter a username and password.');
      return;
    }
    setBusy(true);
    try {
      const s = mode === 'login' ? await login(username.trim(), password) : await register(username.trim(), password);
      await saveSession(s);
      onLoggedIn(s);
    } catch (e: any) {
      setError(e?.message ?? 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.container, { paddingTop: insets.top + 48 }]}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.logo}>🔒</Text>
        <Text style={styles.title}>SecureChat</Text>
        <Text style={styles.subtitle}>End-to-end encrypted. Only you and the person you chat with can read messages.</Text>

        <TextInput
          style={common.input}
          placeholder="Username"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={setUsername}
        />
        <TextInput
          style={[common.input, styles.gap]}
          placeholder={mode === 'register' ? 'Password (min 8 characters)' : 'Password'}
          placeholderTextColor={colors.muted}
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={submit}
        />
        {error ? <Text style={[common.error, styles.gap]}>{error}</Text> : null}

        <TouchableOpacity style={[common.button, styles.gapBig]} onPress={submit} disabled={busy}>
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={common.buttonText}>{mode === 'login' ? 'Log in' : 'Create account'}</Text>
          )}
        </TouchableOpacity>
        {busy ? <Text style={styles.hint}>The free server may take up to a minute to wake up…</Text> : null}

        <TouchableOpacity
          onPress={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError('');
          }}>
          <Text style={styles.switch}>
            {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Log in'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  container: { paddingHorizontal: 24, paddingBottom: 40 },
  logo: { fontSize: 48, textAlign: 'center' },
  title: { fontSize: 30, fontWeight: '800', color: colors.primaryDark, textAlign: 'center', marginTop: 8 },
  subtitle: { fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 8, marginBottom: 32 },
  gap: { marginTop: 12 },
  gapBig: { marginTop: 20 },
  hint: { color: colors.muted, textAlign: 'center', marginTop: 10, fontSize: 13 },
  switch: { color: colors.primary, textAlign: 'center', marginTop: 24, fontSize: 15, fontWeight: '600' },
});
