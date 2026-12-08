# App Icon

The icon.svg file contains the app icon. To convert to PNG for Electron:

## Using Online Tool:

1. Go to https://cloudconvert.com/svg-to-png
2. Upload icon.svg
3. Set size to 512x512
4. Download as icon.png

## Using ImageMagick (if installed):

```bash
convert icon.svg -resize 512x512 icon.png
```

## Required Sizes:

- icon.png (512x512) - For Electron
- icon-192.png (192x192) - For PWA
- icon-512.png (512x512) - For PWA
