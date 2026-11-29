const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const resolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, name, platform) => {
  const resolve = resolveRequest ?? context.resolveRequest;
  // Expo Router 5 imports the old CommonJS API from an undeclared dependency.
  if (name === 'query-string' && /[/\\]node_modules[/\\]expo-router[/\\]/.test(context.originModulePath)) {
    return resolve(context, path.join(__dirname, 'src/lib/routerQueryString.cjs'), platform);
  }
  return resolve(context, name, platform);
};

module.exports = config;
