import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.mediahub.tv',
  appName: 'Media Hub',
  webDir: 'dist',
  backgroundColor: '#0E0E0F',
  android: {
    allowMixedContent: true,
  },
  server: {
    androidScheme: 'https',
  },
}

export default config
