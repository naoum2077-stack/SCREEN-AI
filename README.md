# POWERBOT SCREEN AI

Standalone browser app for analyzing uploaded chart screenshots and producing a protected next-candle decision.

## Run Locally

Open `index.html` in Google Chrome.

## Upload Online

Upload the entire `POWERBOT_SCREEN_AI` folder to any static hosting service. No backend or API key is required.

## Logic

The app analyzes the image in the browser with Canvas:

- Detects visible candle clusters.
- Estimates trend, support, resistance, pressure, and last-candle strength.
- Infers the visible timeframe automatically from the screenshot/filename and candle density.
- Returns `CALL`, `PUT`, or `WAIT`.
- Blocks weak signals below the selected minimum strength.

This is a visual-analysis engine, not a guarantee. Use the `WAIT` output as protection when the screenshot is unclear or the market is mixed.
