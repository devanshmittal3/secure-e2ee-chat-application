# SecureChat — copy-paste setup guide (Ubuntu)

You get a working end-to-end encrypted chat app:

- `backend/`: Java 21 + Spring Boot (Security + JWT, JPA/Hibernate, WebSocket, Flyway, PostgreSQL)
- `mobile/`: React Native (TypeScript) source, installed into a fresh project by `setup-mobile.sh`

Follow the parts in order. Every grey box is meant to be copied and pasted into a terminal.
Lines starting with `#` are comments and are ignored by the terminal.

---

## Part 1 — Install the tools (once, ~10 min)

Android Studio is already installed. Install everything else:

```bash
sudo apt update
sudo apt install -y git curl unzip openjdk-21-jdk openjdk-17-jdk maven postgresql
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22
node -v      # must print v22.x or newer
```

Add the Android SDK to your PATH (copy all three lines):

```bash
echo 'export ANDROID_HOME=$HOME/Android/Sdk' >> ~/.bashrc
echo 'export PATH=$PATH:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools' >> ~/.bashrc
source ~/.bashrc && adb --version
```

In **Android Studio → More Actions (or Tools) → SDK Manager**:
- *SDK Platforms* tab: tick **Android API 37**.
- *SDK Tools* tab: tick "Show Package Details", then **Build-Tools 37.0.0**, **NDK 28.2.13676358**, **CMake**, **Android SDK Command-line Tools**, **Platform-Tools**. Click Apply.

If `adb --version` says "command not found", your SDK is somewhere else. Android Studio shows the path at the top of the SDK Manager; put that path in the `ANDROID_HOME` line instead.

---

## Part 2 — Unzip the project and test the backend (~5 min)

```bash
cd ~
unzip ~/Downloads/securechat.zip -d ~      # adjust the path if your browser saved it elsewhere
cd ~/securechat/backend
mvn -q test
```

`mvn test` downloads the libraries (the first run is slow), compiles everything and runs the API tests on an in-memory database.
It should end with **BUILD SUCCESS**. If it shows an error, copy the first `[ERROR]` lines and send them to me.

### Optional: run the backend on your laptop

```bash
sudo -u postgres psql -c "CREATE USER chatapp WITH PASSWORD 'chatapp';"
sudo -u postgres psql -c "CREATE DATABASE securechat OWNER chatapp;"
cd ~/securechat/backend && mvn spring-boot:run
```

In a second terminal, `curl http://localhost:8080/actuator/health` should print `{"status":"UP"}`. Press Ctrl+C in the first terminal to stop it.

---

## Part 3 — Put the backend online for free (~20 min)

Your mentor must reach the server from anywhere, so it runs in the cloud: **Neon** (database) + **Render** (Spring Boot).

### 3a. Push the code to GitHub

1. On github.com, create a new **private** repository called `securechat`. Do not add a README.
2. Then run (replace `YOUR-GITHUB-NAME`):

```bash
cd ~/securechat
git init && git add . && git commit -m "SecureChat MVP"
git branch -M main
git remote add origin https://github.com/YOUR-GITHUB-NAME/securechat.git
git push -u origin main
```

When git asks for a password, paste a GitHub **personal access token**, not your GitHub password: GitHub → Settings → Developer settings → Personal access tokens.

### 3b. Create the database on Neon

1. Sign up at neon.com (free, no card). Create a project in the Singapore region if it is offered (it is closest to India).
2. Open **Connect**, turn **Connection pooling OFF**, and copy the connection string. It looks like
   `postgresql://neondb_owner:AbC123xyz@ep-cool-name-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
3. Split it into three values:

| Render variable | Value from the example above |
| --- | --- |
| `DATABASE_URL` | `jdbc:postgresql://ep-cool-name-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require` |
| `DATABASE_USERNAME` | `neondb_owner` |
| `DATABASE_PASSWORD` | `AbC123xyz` |

### 3c. Deploy on Render

1. Sign up at render.com with your GitHub account.
2. Click **New → Web Service**, then pick your `securechat` repo.
3. Set **Root Directory** = `backend`, **Language** = `Docker`, **Instance type** = `Free`. Choose the Singapore region.
4. Under **Environment Variables**, add the three database values from the table, plus:
   - `JWT_SECRET` = the output of `openssl rand -base64 48` (run that in your terminal)
5. Click **Deploy**. The first build takes 5–10 minutes.
6. When it says *Live*, open `https://YOUR-SERVICE.onrender.com/actuator/health` in a browser. You should see `{"status":"UP"}`.

Note the address (for example `https://securechat-ab12.onrender.com`). You need it in Part 4.

The free server sleeps after 15 minutes without use. The first request after that takes up to a minute. The app shows "waking up" and retries by itself.

---

## Part 4 — Build the app (~15 min)

```bash
cd ~/securechat
bash setup-mobile.sh
```

This creates `app/` (React Native 0.89), installs the libraries, copies in the SecureChat code and runs the app tests (14 should pass).

Now set your server address:

```bash
nano ~/securechat/app/src/config.ts
```

Change the `API_URL` line to your Render address, for example `export const API_URL = 'https://securechat-ab12.onrender.com';`. Then press Ctrl+O, Enter, Ctrl+X to save and exit.

### Run it on your phone (USB)

1. Phone → Settings → About phone → tap **Build number** 7 times. Then go to Developer options and turn on **USB debugging**.
2. Connect the phone by USB, then accept the "Allow USB debugging" prompt on the phone.

```bash
adb devices                      # your phone must be listed as "device"
cd ~/securechat/app
npx react-native run-android
```

The first build takes 5–15 minutes. Leave the Metro window open while you develop.

---

## Part 5 — Make the APK and send it to your mentor

```bash
cd ~/securechat/app/android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
ls -lh app/build/outputs/apk/release/app-release.apk
```

- `-PreactNativeArchitectures=arm64-v8a` builds for modern phones only and keeps the APK small. Remove it if a very old phone cannot install the APK.
- Upload `app-release.apk` to Google Drive and share the link.
- Your mentor opens it, allows **Install unknown apps** for Drive/Chrome, and installs it. Play Protect may warn about an unknown developer; tap **Install anyway**.

### First chat

1. Both of you create an account in the app.
2. Search for the other person's username, tap it, and send a message.
3. Tap the contact name at the top → compare the 60-digit **safety number** on both phones (on a call) → tap **Numbers match**.
4. Long-press any message to open the **Encryption Inspector** (your USP demo). Tap **Check key history** on the verify screen.

---

## How to prove it is end-to-end encrypted (viva)

In the Neon dashboard, open **SQL Editor** and run `select nonce, ciphertext from envelopes;` right after sending a message before it is delivered, or with the recipient's phone switched off. You will see only random-looking base64. The `users` table holds only public keys and BCrypt hashes.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `mvn: command not found` | `sudo apt install -y maven` |
| `SDK location not found` | `echo "sdk.dir=$HOME/Android/Sdk" > ~/securechat/app/android/local.properties` |
| `adb devices` shows `unauthorized` | Unlock the phone and accept the USB debugging prompt |
| App: "Cannot reach the server" | Check `API_URL` in `src/config.ts`; open `/actuator/health` in the phone's browser |
| Login takes ~1 minute | The free Render server was asleep; this is normal |
| Render deploy fails at Flyway / connection | Use the Neon string with pooling OFF and the `jdbc:` prefix; check the 3 variables |
| "has not opened the app yet" | The other person must log in once so their public key is uploaded |
| Build error mentioning Java version | `sudo apt install openjdk-17-jdk`, then re-run `bash setup-mobile.sh` |
| Changed code but the phone shows the old version | Press `r` twice in the Metro window, or re-run `npx react-native run-android` |

---

## What is in this MVP, and what comes next

**Included:** register and login (BCrypt, 15-minute JWT access token, rotating refresh token with reuse detection), X25519 key generation on the phone, private keys in the Android Keystore, XChaCha20-Poly1305 message encryption with sender and recipient bound as associated data, real-time delivery over WebSocket with offline queue and polling fallback, sent / delivered / read ticks (receipts are encrypted too), safety numbers, key-change warnings, a hash-chained key log, the Encryption Inspector, and encrypted local history.

**Not yet (next milestones in your plan):** forward secrecy (X3DH + Double Ratchet), images and files, push notifications (FCM) while the app is closed, groups, app lock and screenshot blocking, login rate limiting.

Known limitation to state honestly in your report: this is Stage 1 encryption. If a phone's private key were stolen, past messages could be decrypted. The Double Ratchet stage fixes that.
