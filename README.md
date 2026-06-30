# Clipbridge - P2P Clipboard Sync

Seamlessly sync your clipboard between devices (laptop ↔ mobile) using a web-based interface.

![Screenshot](screenshots/main-ui.png)
*Main connection interface with QR code*

![Screenshot](screenshots/clipboard-sync.png)
*Clipboard history and sync panel*

## ⚠️ Important: HTTPS Required for Clipboard API

Modern browsers **block the Clipboard API on HTTP** for security reasons. For clipboard sync to work, you must:

1. **Use HTTPS** (recommended for mobile devices)
2. **Use localhost** (only works on the same machine)

## Quick Start (Recommended)

Using **ngrok** is the easiest way to get HTTPS - works from anywhere:

```powershell
# Install ngrok: https://ngrok.com/download
# Configure authtoken: ngrok config add-authtoken YOUR_TOKEN
# Then run:
.\start-with-ngrok.ps1
```

This will:
- Start the local server
- Create a public HTTPS tunnel via ngrok
- Give you a URL like `https://xxxx.ngrok-free.app` that works on any device

## Alternative Methods

### Option 1: Node.js HTTPS Server (Local Only)

```bash
node server.js
```
Generates a self-signed certificate and serves on `https://localhost:8443`. Clipboard sync works on this device only.

### Option 2: PowerShell HTTP Server (Limited)

⚠️ **Clipboard sync will NOT work on mobile devices** (browsers block clipboard API on HTTP).

```powershell
.\start-server.ps1
```

### Option 3: Manual ngrok Setup

```powershell
# Terminal 1:
.\start-server.ps1

# Terminal 2:
ngrok http 8080
```

## How to Use (Step-by-Step Guide)

### Step 1: Start the Server

Choose one of these methods:

**Method A: Using ngrok (Recommended - Works from anywhere)**
```powershell
.\start-with-ngrok.ps1
```
- This opens two windows: local server and ngrok tunnel
- Copy the HTTPS URL from the ngrok window (e.g., `https://xxxx.ngrok-free.app`)

**Method B: Node.js HTTPS Server (Local only)**
```bash
node server.js
```
- Opens on `https://localhost:8443`
- Accept the security warning for self-signed certificate

**Method C: PowerShell HTTP Server (Limited - No clipboard on mobile)**
```powershell
.\start-server.ps1
```

### Step 2: Open on Your Laptop

1. Open the URL in your browser
2. You'll see your **Device ID** (5-character code like `A7X3K`)
3. A **QR code** will be displayed
4. Status should show "Waiting for partner..."

![Screenshot](screenshots/step2-device-id.png)
*Device ID and QR code display*

### Step 3: Connect Your Phone

**Option A: Scan QR Code (Easiest)**
1. Open your phone's camera or QR scanner
2. Point at the QR code on your laptop screen
3. Tap the link that appears
4. The phone will open the Clipbridge page and auto-connect

**Option B: Enter Device ID Manually**
1. On your phone, open the URL (ngrok URL or local IP)
2. Enter the 5-character Device ID from your laptop
3. Click "Connect"

![Screenshot](screenshots/step3-connect-phone.png)
*Connecting phone to laptop*

### Step 4: Start Syncing

Once connected:
- Both devices show "Partner Connected" status
- **Copy any text** on either device
- It **automatically syncs** to the other device
- See the clipboard history with timestamps

![Screenshot](screenshots/step4-connected.png)
*Both devices connected and ready to sync*

### Step 5: Manual Sync (Optional)

If auto-sync doesn't work:
1. Copy text on your device
2. Click "Push Current Clipboard" button
3. The text will be sent to your partner

### Step 6: Disconnect

Click "Disconnect" button to:
- Stop syncing with current partner
- Return to waiting for new connections
- Clear clipboard history

## Tips for Best Experience

- **Use ngrok** for reliable phone connection (bypasses WiFi issues)
- **Keep both tabs open** - don't close the browser tabs
- **Check status indicator** - green dot = connected, yellow = waiting
- **Use manual push** if auto-sync fails
- **Refresh page** if connection drops (auto-reconnects after a few seconds)

## Common Use Cases

- **Transfer links** from laptop to phone for social sharing
- **Copy code snippets** from phone to laptop for development
- **Share passwords** between devices (use with caution)
- **Send addresses** from laptop to phone for navigation
- **Transfer notes** quickly without messaging apps

## Features

- ✅ **Real-time sync** via MQTT pub/sub
- ✅ **QR code connection** for easy mobile pairing
- ✅ **Clipboard history** (last 7 items)
- ✅ **Auto-sync** on copy events
- ✅ **Connection status** with heartbeat monitoring
- ✅ **Partner disconnect detection**
- ✅ **Auto-reconnection** on network drops
- ✅ **Toast notifications** for user feedback
- ✅ **Modern glassmorphism UI**

## Recent Improvements

- **Fixed MQTT connection stability** - Better reconnection logic, QoS level 1
- **Added heartbeat system** - Detects when partner goes offline
- **Improved error handling** - Clear notifications for all operations
- **HTTPS support** - Node.js server with self-signed certificates
- **ngrok integration** - Easy public HTTPS tunnel setup
- **Connection validation** - Prevents connecting to self, empty IDs

## Troubleshooting

### Phone can't reach the page

- **Use ngrok** (`.\start-with-ngrok.ps1`) - bypasses local network issues
- **Check WiFi** - both devices must be on same network (if not using ngrok)
- **Firewall** - allow port 8080: `New-NetFirewallRule -DisplayName "Clipbridge" -Direction Inbound -LocalPort 8080 -Protocol TCP -Action Allow`

### Clipboard sync not working

- **Ensure HTTPS** - clipboard API blocked on HTTP
- **Check permissions** - allow clipboard access in browser
- **Verify connection** - both devices should show "Partner Connected"
- **Use manual push** - if auto-sync fails

### Connection drops frequently

- **Check internet** - MQTT broker requires internet connection
- **Auto-reconnect** - app will reconnect automatically
- **Refresh page** - if connection issues persist

## Architecture

- **Transport**: MQTT over WebSockets (public broker: broker.emqx.io)
- **Frontend**: Vanilla JavaScript, HTML5, CSS3
- **UI Libraries**: QRCode.js, Google Fonts (Outfit)
- **Protocol**: JSON messages over MQTT topics (`clipbridge/room_{ID}`)
- **Connection**: Heartbeat every 5s, disconnect after 10s silence

## Security Notes

- Uses public MQTT broker (no encryption)
- Device IDs are random but not authenticated
- For sensitive data, consider using a private MQTT broker
- HTTPS is required for clipboard API security

## File Structure

- `index.html` - Main UI
- `app.js` - MQTT client & clipboard logic
- `styles.css` - Glassmorphism styling
- `start-server.ps1` - PowerShell HTTP server
- `server.js` - Node.js HTTPS server
- `start-with-ngrok.ps1` - Automated ngrok setup
- `README.md` - This file

## Development

### Adding a private MQTT broker

Edit `app.js` line 20:

```javascript
const BROKER_URL = 'wss://your-private-broker.com:8084/mqtt';
```

Add authentication in the connect options (line 36-46):

```javascript
client = mqtt.connect(BROKER_URL, {
    clientId: myClientId,
    username: 'your-username',
    password: 'your-password',
    // ...
});
```

## Deployment

### Static Hosting (GitHub Pages, Netlify, Vercel)

The app can be deployed as a static site. However, clipboard sync requires HTTPS, which these platforms provide.

**Important**: The MQTT broker connection works from any domain, so static hosting is fully functional.

### Custom Server

Use the provided `server.js` for Node.js deployment or configure your web server to serve the static files.

## License

MIT License - Feel free to use and modify!
