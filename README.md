# Clipbridge - P2P Clipboard Sync

Seamlessly sync your clipboard between devices (laptop ↔ mobile) using a web-based interface.

## Why Use Clipbridge?

Ever copied something on your laptop and needed it on your phone? Or found code on your phone that you needed on your computer? Clipbridge solves this problem by:

- **Instantly transfer text** between devices without messaging apps
- **Share images and files** from the app with the Share files button
- **Copy code snippets** from phone to laptop for development
- **Share links** from laptop to phone for social media
- **Send addresses** from laptop to phone for navigation
- **Transfer notes** quickly without emailing or messaging

No more typing out long URLs, codes, or addresses manually. Just copy on one device, and it appears on the other!

## How to Use

### Step 1: Start the Server

Using ngrok (recommended - works from anywhere):
```powershell
.\start-with-ngrok.ps1
```

This opens two windows and gives you an HTTPS URL like `https://xxxx.ngrok-free.app`

### Step 2: Open on Your Laptop

1. Open the URL in your browser
2. You'll see your **Device ID** (5-character code)
3. A **QR code** will be displayed
4. Status shows "Waiting for partner..."

### Step 3: Connect Your Phone

**Scan QR Code (Easiest):**
1. Open your phone's camera or QR scanner
2. Point at the QR code on your laptop screen
3. Tap the link that appears
4. Phone opens Clipbridge and auto-connects

**Or Enter Device ID Manually:**
1. On your phone, open the same URL
2. Enter the 5-character Device ID from your laptop
3. Click "Connect"

### Step 4: Start Syncing

Once connected:
- Both devices show "Partner Connected" status
- **Copy text** on either device; supported clipboard images also sync automatically
- Use **Share files** to send selected files and photos
- Received files can be downloaded from clipboard history
- See clipboard history with timestamps

### Step 5: Manual Sync (Optional)

If auto-sync doesn't work:
1. Copy text on your device
2. Click "Push Current Clipboard" button
3. Text is sent to your partner

### Step 6: Disconnect

Click "Disconnect" button to stop syncing and return to waiting for new connections.

## Features

- Real-time sync via MQTT
- QR code connection for easy mobile pairing
- Clipboard history (last 7 items)
- Image and file sharing (up to 8 MB per item)
- Auto-sync on copy events
- Connection status with heartbeat monitoring
- Partner disconnect detection
- Auto-reconnection on network drops
- Modern glassmorphism UI

## Troubleshooting

**Phone can't reach the page?**
- Use ngrok to bypass local network issues
- Ensure both devices have internet connection

**Clipboard sync not working?**
- Ensure you're using HTTPS (required by browsers)
- Allow clipboard permissions in browser
- Verify both devices show "Partner Connected"

**Connection drops?**
- App auto-reconnects - wait a few seconds
- Refresh page if issues persist

## License

MIT License - Feel free to use and modify!
