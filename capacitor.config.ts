import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.checkfirst.shield',
  appName: 'CheckFirst',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;
