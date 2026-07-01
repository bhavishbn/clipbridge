# Clipbridge - P2P Clipboard Sync

Seamlessly sync your clipboard between devices (laptop ↔ mobile) using a web-based interface.

## Why Use Clipbridge?

Ever copied something on your laptop and needed it on your phone? Or found code on your phone that you needed on your computer? Clipbridge solves this problem by:

- **Instantly transfer text** between devices without messaging apps
- **Copy code snippets** from phone to laptop for development
- **Share links** from laptop to phone for social media
- **Send addresses** from laptop to phone for navigation
- **Transfer notes** quickly without emailing or messaging
- **Sync images** between devices with download option

No more typing out long URLs, codes, or addresses manually. Just copy on one device, and it appears on the other!

## Connection Modes

Clipbridge supports two connection modes:

### ☁️ Cloud Mode (Internet Required)
- Works from anywhere in the world
- Uses public MQTT broker
- No local server setup needed
- Requires internet connection

### 📶 Local Mode (Offline)
- Works without internet
- Direct P2P connection via WebRTC
- Both devices on same WiFi network
- Requires local signaling server

## How to Use

### Cloud Mode (Default)

#### Step 1: Start the Server

Using ngrok (recommended - works from anywhere):
```powershell
.\start-with-ngrok.ps1
```

This opens two windows and gives you an HTTPS URL like `https://xxxx.ngrok-free.app`

#### Step 2: Open on Your Laptop

1. Open the URL in your browser
2. You'll see your **Device ID** (5-character code)
3. A **QR code** will be displayed
4. Status shows "Waiting for partner..."

#### Step 3: Connect Your Phone

**Scan QR Code (Easiest):**
1. Open your phone's camera or QR scanner
2. Point at the QR code on your laptop screen
3. Tap the link that appears
4. Phone opens Clipbridge and auto-connects

**Or Enter Device ID Manually:**
1. On your phone, open the same URL
2. Enter the 5-character Device ID from your laptop
3. Click "Connect"

#### Step 4: Start Syncing

Once connected:
- Both devices show "Partner Connected" status
- **Copy any text or image** on either device
- It **automatically syncs** to the other device
- See clipboard history with timestamps

### Local Mode (Offline)

#### Step 1: Start Signaling Server

```powershell
.\start-signaling-server.ps1
```

This starts the local WebRTC signaling server and shows your local IP address.

#### Step 2: Open Clipbridge

1. Open `index.html` in your browser (or use a local server)
2. Select **"Local (Offline)"** mode
3. Enter the signaling server URL (shown in the terminal)
4. Click "Start Local Server"

#### Step 3: Connect Devices

1. Both devices must be on the same WiFi network
2. Open Clipbridge on both devices
3. Use the Device ID shown to connect
4. Connection is established via WebRTC

#### Step 4: Start Syncing

Once connected, clipboard sync works the same as cloud mode but without internet.

## Features

- **Dual connection modes**: Cloud (internet) and Local (offline)
- **Multi-format support**: Text, images, and files
- **Image download**: Save images directly from clipboard history
- **PWA support**: Install as a native app on your device
- **QR code connection**: Easy mobile pairing
- **Clipboard history**: Last 7 items with timestamps
- **Auto-sync**: Syncs on copy events
- **Manual sync**: Push clipboard button for manual sync
- **Connection monitoring**: Heartbeat and disconnect detection
- **Modern UI**: Glassmorphism design with animations

## Troubleshooting

**Phone can't reach the page?**
- Use ngrok to bypass local network issues
- Ensure both devices have internet connection (cloud mode)
- Ensure both devices on same WiFi (local mode)

**Clipboard sync not working?**
- Ensure you're using HTTPS (required by browsers)
- Allow clipboard permissions in browser
- Verify both devices show "Partner Connected"

**Local mode not connecting?**
- Ensure signaling server is running
- Check both devices on same WiFi network
- Verify signaling server URL is correct

**Connection drops?**
- Cloud mode: App auto-reconnects - wait a few seconds
- Local mode: Restart signaling server if needed
- Refresh page if issues persist

## License

MIT License - Feel free to use and modify!
