// Signing is automatic when the secrets exist (see README "Code signing"). Without them the build is unsigned.
module.exports = {
  appId: 'com.holocore.app',
  productName: 'HoloCore',
  directories: { output: 'dist', buildResources: 'resources/icons' },
  files: ['electron/**', 'renderer/dist/**', 'resources/icons/**', 'package.json'],
  asarUnpack: ['electron/worker/**', 'node_modules/systeminformation/**'],
  extraResources: [{ from: 'resources/helpers', to: 'helpers' }],
  win: { target: ['nsis', 'portable'] },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true },
  linux: { target: ['AppImage', 'deb'], category: 'Utility', maintainer: 'HoloCore' },
  mac: {
    target: [{ target: 'dmg', arch: ['x64', 'arm64'] }, { target: 'zip', arch: ['x64', 'arm64'] }],   // zip is needed for auto-update
    category: 'public.app-category.utilities',
    hardenedRuntime: true,
    entitlements: 'resources/build/entitlements.mac.plist',
    entitlementsInherit: 'resources/build/entitlements.mac.plist',
    notarize: !!process.env.APPLE_TEAM_ID && !!process.env.APPLE_ID
  },
  publish: { provider: 'github' }
};
