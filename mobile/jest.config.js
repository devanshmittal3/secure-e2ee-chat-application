module.exports = {
  preset: '@react-native/jest-preset',
  // The crypto libraries ship modern ES modules, so Jest must transform them too.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@noble|@scure|@react-native-async-storage)/)',
  ],
};
