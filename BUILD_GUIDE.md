# Gouache Studio — Final Offline Build Guide

Everything in Gouache Studio runs **100% locally** with zero API keys, zero AI calls, zero analytics, and zero external network connections:

- **Web / iPad / PC**: Strict Content Security Policy (`connect-src 'self' app: plugin:`) blocks all outside requests.
- **Android APK**: `INTERNET` permission is stripped from `AndroidManifest.xml`, and WebView disables network loads (`setBlockNetworkLoads(true)`).
- **Desktop (Windows / macOS / Linux)**: Electron blocks `http:`, `https:`, `ws:`, `wss:`, and `ftp:` at the session level.
- **Photoshop UXP Plugin**: `"domains": []` and `"enableMessageBridge": "localOnly"`.
- **Lean Production Bundle**: Unused workspace reference attachments (`61 MB`) are automatically stripped from `dist/`, `photoshop-plugin/web/`, and `android/app/src/main/assets/public/`.

---

## Step 0: Install Dependencies & Refresh All Bundles (Run Once First)

> **Fix for `'vite' is not recognized as an internal or external command` (Windows):**
> That error means `node_modules` hasn't been installed yet in this folder. Make sure **Node.js 20+ LTS** is installed, open Command Prompt / PowerShell **inside the project folder** (where `package.json` is), and run `npm install` **first** until it finishes with no errors.

```bash
npm install
npm run release:sync
```

This installs Vite, Electron, and Capacitor locally, builds the lean **2.9 MB** `dist/`, updates `photoshop-plugin/web/`, and syncs `android/app/src/main/assets/public/`.

If you still ever see `'vite' is not recognized`, delete `node_modules` and run `npm install` again, or run `npx vite build`.

---

## 1. Android APK (Phones & Tablets — Samsung S24 Ultra / S Pen Ready)

Built-in S24 Ultra optimizations:
- **Zero UI overlap** across Android 14/15/16 (One UI 6/7/8) via native `WindowInsetsCompat` padding for status bar, camera punch-hole, gesture pill, 3-button nav bar, and keyboard.
- **120Hz S Pen & pinch-zoom speed**: `largeHeap`, important WebView renderer priority, hardware-accelerated canvas, and automatic bypass of heavy Android WebView `backdrop-blur` and 60px blurred stage shadows.
- **Fast phone startup**: phones automatically start on the `Fast Mobile` (`1600×1140`) canvas (still switchable up to `4K Ultra` anytime).

Prerequisites: **Android Studio** (with Android SDK installed).

1. Run:
   ```bash
   npm run cap:sync
   npm run cap:open
   ```
2. In Android Studio, wait for Gradle sync to finish.
3. For a **quick test APK**: menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
4. For a **final release APK**: menu **Build → Generate Signed Bundle / APK… → APK**, create/choose your keystore, pick **release**, and click **Create**.
5. Transfer the `.apk` to your Android phone/tablet and install it. Exports save directly to **Pictures/Gouache Studio/** with zero internet required.

---

## 2. iPad (Instant Offline App — Apple Pencil Ready)

### Option A: Zero-Cable Offline App (No Mac Required)
1. Open the app URL once in **Safari** on your iPad.
2. Tap the **Install on iPad** button in the top bar (or Safari's **Share → Add to Home Screen**).
3. Launch from your Home Screen. The service worker caches the entire app locally so it opens and paints **100% offline in full screen**.

### Option B: Native `.ipa` via Capacitor (Requires macOS + Xcode)
```bash
npm install @capacitor/ios
npx cap add ios
npm run cap:ios
npx cap open ios
```
In Xcode, select your Apple Developer Signing Team, pick your iPad (or **Product → Archive**), and hit **Run**.

---

## 3. Standalone PC App (Windows / macOS / Linux)

Run on the target OS (or macOS for `.dmg` / Windows for `.exe`):

- **Windows** (`.exe` installer + portable `.exe`):
  ```bash
  npm run desktop:win
  ```
- **macOS** (`.dmg` + `.zip`):
  ```bash
  npm run desktop:mac
  ```
- **Linux** (`.AppImage`):
  ```bash
  npm run desktop:linux
  ```
- **Quick local test launch**:
  ```bash
  npm run desktop
  ```

All packaged installers appear inside the **`release/`** folder.

---

## 4. Photoshop Plugin (UXP, Photoshop 25.0+)

The ready-to-load plugin lives in **`photoshop-plugin/`** (already synced to the latest build).

### Option A: Load Immediately in Photoshop
1. Open **Adobe UXP Developer Tool (UDT)**.
2. Click **Add Plugin…** and select `photoshop-plugin/manifest.json`.
3. Click **Actions → Load** (or **Watch** while developing).
4. In Photoshop, open **Plugins → Gouache Studio**.

### Option B: Package as a Standalone `.ccx` Installer
1. In **Adobe UXP Developer Tool**, click **Actions → Package…** on **Gouache Studio**.
2. Choose an output folder to save the `.ccx` file.
3. Double-click the `.ccx` on any PC/Mac with Photoshop 25+ to install permanently.

*(Any time you update code later, run `npm run ps:sync` to refresh `photoshop-plugin/web/` before reloading or packaging.)*
