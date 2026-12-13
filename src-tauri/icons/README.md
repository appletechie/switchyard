# Switchyard desktop icon

The source mark is [switchyard.svg](../../frontend/assets/brand/switchyard.svg). To regenerate the platform icons from the repository root, run

```sh
rsvg-convert -w 1024 -h 1024 frontend/assets/brand/switchyard.svg -o src-tauri/icon-source.png
npm run desktop:icon
```

Tauri uses the PNGs, Windows ICO and macOS ICNS for the shell and installer.
