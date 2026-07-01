# Clipbridge - P2P Clipboard Sync

Seamlessly sync your clipboard between devices (laptop ↔ mobile) using a web-based interface. Works offline like ShareIt!

## Why Use Clipbridge?

Ever copied something on your laptop and needed it on your phone? Or found code on your phone that you needed on your computer? Clipbridge solves this problem by:

- **Instantly transfer text** between devices without messaging apps
- **Copy code snippets** from phone to laptop for development
- **Share links** from laptop to phone for social media
- **Send addresses** from laptop to phone for navigation
- **Transfer notes** quickly without emailing or messaging
- **Sync images** between devices with download option
- **Works offline** - No internet required after initial setup

No more typing out long URLs, codes, or addresses manually. Just copy on one device, and it appears on the other!

## How to Use

### Step 1: Start the Signaling Server

```powershell
.\start-signaling-server.ps1
```

This starts the local WebRTC signaling server and shows your local IP address (e.g., `http://192.168.1.100:3000`).

**Requirements:**
- Node.js installed
- Both devices on the same WiFi network
- Keep the server running while using Clipbridge

### Step 2: Open Clipbridge

1. Open the URL shown in the terminal (e.g., `http://192.168.1.100:3000`) in your browser
2. You'll see your **Device ID** (random code)
3. A **QR code** will be displayed
4. Status shows "Connected to signaling server"

### Step 3: Connect Your Phone

**Scan QR Code (Easiest):**
1. Open your phone's camera or QR scanner
2. Point at the QR code on your laptop screen
3. Tap the link that appears
4. Phone opens Clipbridge and auto-connects

**Or Enter Device ID Manually:**
1. On your phone, open the same URL
2. Enter the Device ID from your laptop
3. Click "Connect"

### Step 4: Start Syncing

Once connected:
- Both devices show "Connected via P2P!" status
- **Copy any text or image** on either device
- It **automatically syncs** to the other device
- See clipboard history with timestamps

### Step 5: Disconnect

Click "Disconnect" button to stop syncing and return to waiting for new connections.

## Features

- **Offline P2P sync**: Works without internet (like ShareIt)
- **Direct device-to-device**: WebRTC connection via local network
- **Multi-format support**: Text, images, and files
- **Image download**: Save images directly from clipboard history
- **PWA support**: Install as a native app on your device
- **QR code connection**: Easy mobile pairing
- **Clipboard history**: Last 7 items with timestamps
- **Auto-sync**: Syncs on copy events
- **Manual sync**: Push clipboard button for manual sync
- **Modern UI**: Glassmorphism design with animations

## Requirements

- **Node.js** (for signaling server)
- **Same WiFi network** for both devices
- **Modern browser** with WebRTC support
- **HTTPS** (for clipboard API) - Use ngrok if needed

## Troubleshooting

**Phone can't reach the page?**
- Ensure both devices on same WiFi network
- Check firewall settings
- Verify signaling server is running

**Clipboard sync not working?**
- Allow clipboard permissions in browser
- Verify both devices show "Connected via P2P!"
- Ensure devices on same network

**Connection drops?**
- Restart signaling server
- Refresh page on both devices
- Check WiFi connection

**Need HTTPS for mobile?**
- Use ngrok: `.\start-with-ngrok.ps1`
- This provides HTTPS for clipboard API on mobile

## License

MIT License - Feel free to use and modify!
