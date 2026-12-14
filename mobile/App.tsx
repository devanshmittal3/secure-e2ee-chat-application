import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ChatListScreen from './src/screens/ChatListScreen';
import ChatScreen from './src/screens/ChatScreen';
import LoginScreen from './src/screens/LoginScreen';
import SafetyScreen from './src/screens/SafetyScreen';
import { Session, loadSession } from './src/storage';
import { store } from './src/store';
import { colors } from './src/theme';

type Route =
  | { name: 'loading' }
  | { name: 'login' }
  | { name: 'list' }
  | { name: 'chat'; contactId: string }
  | { name: 'safety'; contactId: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: 'loading' });

  const loggedOut = useCallback(() => {
    store.stop();
    setRoute({ name: 'login' });
  }, []);

  const startSession = useCallback(
    async (s: Session) => {
      setRoute({ name: 'loading' });
      try {
        await store.start(s, loggedOut);
        setRoute({ name: 'list' });
      } catch {
        setRoute({ name: 'login' });
      }
    },
    [loggedOut],
  );

  useEffect(() => {
    loadSession()
      .then(s => (s ? startSession(s) : setRoute({ name: 'login' })))
      .catch(() => setRoute({ name: 'login' }));
  }, [startSession]);

  // Android back button
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.name === 'chat') {
        setRoute({ name: 'list' });
        return true;
      }
      if (route.name === 'safety') {
        setRoute({ name: 'chat', contactId: route.contactId });
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [route]);

  let screen: React.ReactNode;
  switch (route.name) {
    case 'loading':
      screen = (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      );
      break;
    case 'login':
      screen = <LoginScreen onLoggedIn={startSession} />;
      break;
    case 'list':
      screen = (
        <ChatListScreen
          onOpenChat={id => setRoute({ name: 'chat', contactId: id })}
          onLogout={async () => {
            await store.logout();
            setRoute({ name: 'login' });
          }}
        />
      );
      break;
    case 'chat':
      screen = (
        <ChatScreen
          contactId={route.contactId}
          onBack={() => setRoute({ name: 'list' })}
          onSafety={() => setRoute({ name: 'safety', contactId: route.contactId })}
        />
      );
      break;
    case 'safety':
      screen = (
        <SafetyScreen
          contactId={route.contactId}
          onBack={() => setRoute({ name: 'chat', contactId: route.contactId })}
        />
      );
      break;
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={route.name === 'login' || route.name === 'loading' ? 'dark-content' : 'light-content'} />
      {screen}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
