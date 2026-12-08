# Clipbridge

Clipbridge transfers clipboard content and files between paired devices. The web client handles text and supported clipboard images. The Electron desktop app can also detect copied files and folders on supported operating systems.

## Pair devices

1. Open Clipbridge on the first device and keep it running.
2. Scan its QR code with the second device, or open the copied secure pairing link.
3. Approve the pairing on the first device.
4. Copy text or an image to sync it. In the desktop app, copy files or folders in the operating system to send them. Received desktop files are saved under `Downloads/Clipbridge`.

Pairing links expire after 10 minutes. The link's encryption key is in its URL fragment, which browsers do not send to the page server. Clipboard and file payloads use AES-GCM encryption and travel through the MQTT relay as encrypted chunks. The relay still observes connection metadata and traffic timing/size. Transfers are limited to 8 MB per file. The receiver acknowledges completed transfers; failed transfers can be retried from their history card. Retry resumes acknowledged chunks while both app instances retain the active pairing session.

Browser clipboard access requires a secure context (HTTPS or localhost) and user-granted permissions. Browsers do not expose copied filesystem folders, so automatic folder copy detection requires the desktop app. Browser users can select files from the Share files button.

## Run the desktop app

```powershell
cd electron
npm install
npm start
```

For a local web session, start the HTTPS server with `node server.js`, or expose the web server through a trusted HTTPS tunnel for phone pairing. The included GitHub Pages workflow also requires GitHub repository Settings → Pages to use GitHub Actions as its deployment source.

## Build installers

From the `electron` directory:

```powershell
npm run build:win
npm run build:mac
npm run build:linux
```

Release signing credentials and platform-specific signing setup are required for signed installers. Do not distribute unsigned builds as trusted production releases.

## Current limits

- Transfer history is held in memory and clears when the app reloads.
- Resume works within the current paired app sessions; it does not survive either app restarting.
- Folder contents transfer as individual files with their relative paths. Empty directories are not transferred.
- Pairing and relay delivery require internet access. Bluetooth mesh is not implemented.
- Validate copied-file clipboard formats and camera/scanner behavior on each target OS and browser before broad release.

## License

MIT
