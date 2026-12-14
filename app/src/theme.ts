import { StyleSheet } from 'react-native';

export const colors = {
  primary: '#3949AB',
  primaryDark: '#283593',
  accent: '#00897B',
  bg: '#F4F5FA',
  card: '#FFFFFF',
  text: '#1B1D28',
  muted: '#6B7083',
  border: '#E1E3EC',
  mine: '#DCE3FF',
  theirs: '#FFFFFF',
  danger: '#C62828',
  warnBg: '#FFF4E5',
  warnText: '#8A4B00',
  read: '#1E88E5',
};

export const common = StyleSheet.create({
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: { color: '#fff', fontSize: 19, fontWeight: '700', flex: 1 },
  headerButton: { color: '#fff', fontSize: 15, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 4 },
  input: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14 },
});
