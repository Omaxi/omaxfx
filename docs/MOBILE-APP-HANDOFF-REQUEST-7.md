# TradePast Mobile App — Full Build Handoff (Request 7)

## Repository and safety
- Work ONLY in https://github.com/Omaxi/omaxfx, branch mobile/request-7-design.
- Preserve the existing desktop application. Do not regress charting, drawings, indicators, replay, order engine, risk controls, reports, CSV import, saved sessions, Electron or Windows installer.
- Do not use Omaxi/ClaudeTradesPast or MyOpenChart.
- Inspect the whole codebase and recent mobile commits before coding. Isolate mobile styles/components behind mobile breakpoints.
- Commit in small steps. Run npm test, npm run build and npm run lint. Separate pre-existing lint failures from new ones.
- Never claim a feature or deployment is complete unless it has been built and tested.

## Goal
Build a professional, installable TradePast mobile app that matches the user's supplied Request 7 visual reference. The current mobile UI is not accepted: it resembles a narrow desktop chart with a bottom bar rather than a purpose-designed mobile trading workspace.

Deploy a mobile preview from this feature branch without changing the current production desktop deployment. The user must test the preview online before installing it on a phone. Do not merge to main until the user approves.

## Visual direction
- Professional TradingView-inspired terminal, not a generic dashboard template.
- Full Light and Dark themes. Light is the initial mobile appearance; add a visible theme switch in More/Settings and persist the choice.
- Light theme: crisp white/light-grey panels, restrained borders, readable dark text, blue/purple accents. Chart palette remains configurable.
- Dark theme must be complete, not a simple background override.
- Respect safe areas, cutouts, browser bars and touch targets. Avoid excessive scrolling, oversized cards, unnecessary modal overload and decorative shadows.
- The supplied reference shows a white top/control frame, left drawing toolbar, wide black candlestick chart, live information overlay, and a Trade Journal / Calendar region to the right. Match this composition in both themes.

## Replay page — highest priority
Replay is the core. Do not shrink the desktop UI into a portrait phone screen.
- On opening Replay, request landscape orientation with the supported Screen Orientation API. Set the PWA manifest orientation to landscape. If the browser refuses to lock orientation, show a polished rotate-phone prompt; do not pretend the browser has rotated.
- In landscape, create a full-screen workspace: dominant central/left candlestick chart; compact touch-friendly drawing toolbar on the LEFT; legible price scale and time axis; compact Live Information / HTF Candle Viewer overlay that does not block chart interactions; replay controls along the bottom; and a collapsible/switchable Trade Journal / Calendar side panel on the RIGHT where screen width allows.
- Bottom controls: symbol, UTC+3 label, timeframe, speed, play/pause, step-forward, jump and Place Order.
- On narrower landscape phones, prioritize chart and drawing tools and let the right journal panel collapse or switch to a chart-focused mode.
- No vertical page scrolling while operating Replay.

## Draw Long/Short positions on chart BEFORE placing an order
This is essential. Use the existing chart coordinate system, drawing tools and actual TradePast order/risk engine. Do not create a separate fake simulator.
1. User selects Long Position or Short Position and draws the position directly on the chart.
2. Convert the drawn chart coordinates into exact entry, stop-loss and take-profit prices automatically.
3. Show the risk/reward box, price labels and draggable touch handles for entry, stop and target.
4. Calculate stop distance, target distance, R:R, risk amount, position size/lots and potential P&L using the existing instrument contract specifications and risk settings.
5. Validate direction: Long requires SL below entry and TP above; Short requires SL above entry and TP below.
6. Place Order must pass the exact drawn entry/SL/TP and calculated size into the existing order engine. Never silently replace the drawn values with defaults.
7. The preview is not an open position or pending order until confirmed. Cancel removes the preview and creates no trade.
8. Support reliable touch dragging and pinch/zoom without accidental page scrolling. Preserve desktop position-tool behavior.

## Required mobile pages
1. Home: balance/equity, realized P&L, key metrics, recent trades, New Backtest, Import CSV and Open Replay.
2. Replay: full landscape workspace above.
3. Journal: searchable/filterable trade history, details, screenshots where supported, win/loss and realized P&L.
4. Calendar: monthly calendar with daily realized P&L and trade count, winning/losing day colors, month navigation and weekly P&L. Use actual closed trades and UTC+3 day boundaries.
5. Stats/Analytics: actual metrics, equity curve, drawdown, win rate, profit factor, average R, best/worst day/session and existing analytics. Never fabricate values.
6. More/Settings: Light/Dark switch, chart settings, account/risk settings, saved sessions, import/export, help/about and existing settings.

Also preserve working flows for CSV import, new backtest/session setup, saved-session resume/delete, order confirmation, open positions, pending orders, close/modify controls, history and analytics.

## Existing project constraints
- Existing stack is React, Vite, Zustand and lightweight-charts. Inspect before adding dependencies.
- Local-first: no login, cloud account, multiplayer or subscription required.
- Replay, drawings, manual trades, saved sessions, reporting and selected cached market data must keep working offline after the app/data are cached.
- Preserve existing UTC+3 CSV handling. Do not double-convert timestamps. Explicit timezone offsets and epoch timestamps must remain correct.
- Do not hardcode XAUUSD as the only instrument. Preserve arbitrary supported CSV imports and instrument metadata.
- Preserve replay sequencing and existing risk/backtest rules.
- Keep desktop and Windows installer working.
- Keep Android/iOS PWA installation support where browsers allow it. Do not promise APK/IPA unless a real native wrapper is built and tested.
- Keep GitHub Pages base path /omaxfx/ correct.

## Acceptance tests
- At 360x800 portrait, all non-replay pages are polished, readable and have no horizontal overflow.
- Opening Replay requests landscape. At 800x360 and 915x412, chart and controls fit and remain usable.
- Chart, toolbar, live info and journal panel do not overlap essential interactions.
- Long/Short drawing yields correct entry, SL, TP, R:R and size. Confirm creates exactly one order with those values; cancel creates none.
- Calendar P&L matches journal totals for the month using UTC+3.
- Light/Dark choice persists after refresh and PWA relaunch.
- Home, Replay, Journal, Calendar, Stats, More, CSV import, session resume and order flow all work.
- Desktop at 1366x768 and 1920x1080 remains visually and functionally unchanged.
- Run npm test, npm run build and lint; add mobile-specific tests for important logic.
- Test the deployed preview on a real Android phone and report exact URL, device/viewport, known limitations and commit SHA.

## Delivery
1. Give the user a preview URL from this feature branch before merging.
2. Provide a changelog and screenshots of actual built pages, not concept art.
3. Report test/build results and remaining bugs.
4. Do not merge to main or replace the production desktop app until the user explicitly approves.
