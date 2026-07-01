# Clipbridge - P2P Clipboard Sync

Seamlessly sync your clipboard between devices (laptop ↔ mobile) using a web-based interface.

## Why Use Clipbridge?

Ever copied something on your laptop and needed it on your phone? Or found code on your phone that you needed on your computer? Clipbridge solves this problem by:

- **Instantly transfer text** between devices without messaging apps
- **Copy code snippets** from phone to laptop for development
- **Share links** from laptop to phone for social media
- **Send addresses** from laptop to phone for navigation
- **Transfer notes** quickly without emailing or messaging

No more typing out long URLs, codes, or addresses manually. Just copy on one device, and it appears on the other!

## Connection Modes

### Cloud Mode (Internet Required)
- Works from anywhere in the world
- Uses public MQTT broker
- No setup needed

### Local Network Mode (No Internet Required)
- Works without internet
- All devices must be on same WiFi
- Requires running local broker on one device

## How to Use

### Cloud Mode (Default)

1. Open the app in your browser
2. Select "☁️ Cloud (Internet)" mode
3. You'll see your **Device ID** and **QR code**
4. Connect your phone by scanning QR or entering Device ID
5. Start syncing!

### Local Network Mode (No Internet)

**Step 1: Install Dependencies**
```bash
npm install
```

**Step 2: Start Local Broker**
```bash
node local-broker.js
```
This will show your local IP (e.g., 192.168.1.100) and port (8084)

**Step 3: Connect Devices**
1. On all devices, select "🏠 Local Network (No Internet)" mode
2. Enter the broker IP shown in step 2
3. Port is 8084 (default)
4. All devices will connect to your local broker
5. Start syncing!

**Important:** All devices must be on the same WiFi network for local mode to work.

## Features

- Real-time sync via MQTT
- QR code connection for easy mobile pairing
- Clipboard history (last 7 items)
- Image and file clipboard support
- Download images directly
- Auto-sync on copy events
- Connection status with heartbeat monitoring
- Partner disconnect detection
- Auto-reconnection on network drops
- Modern glassmorphism UI
- PWA support - install as app

## Troubleshooting

**Local mode not working?**
- Ensure all devices are on same WiFi
- Check firewall allows port 8084
- Verify broker is running: `node local-broker.js`
- Use correct IP address shown by broker

**Clipboard sync not working?**
- Ensure you're using HTTPS (required by browsers)
- Allow clipboard permissions in browser
- Verify both devices show "Partner Connected"
- Use manual sync button after copying from other apps

**Connection drops?**
- App auto-reconnects - wait a few seconds
- Refresh page if issues persist

## License

MIT License - Feel free to use and modify!
