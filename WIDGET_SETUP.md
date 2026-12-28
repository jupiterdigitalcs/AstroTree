# The Group Sky widget — setup and testing

A home screen widget (small + medium) showing the group's transit weather for
the active chart: mood word, aurora tint, and the day's headline. Built July
2026 as the native centerpiece of the App Store resubmission after the 4.3(b)
rejection.

## How it works (no action needed)

1. When the app opens with a chart, `src/hooks/useWidgetSync.js` fetches
   `/api/current` with `days: 7` and gets a compact 7-day forecast.
2. `src/utils/widgetSync.js` turns each day into a mood word + headline
   (same copy tables as The Current) and calls the native `WidgetBridge`
   plugin (`ios/App/App/WidgetBridgePlugin.swift`).
3. The plugin writes the JSON into the shared App Group
   (`group.com.jupiterdigital.astrodigios`) and reloads widget timelines.
4. The widget extension (`ios/App/AstroDigWidget/`) reads that JSON and
   schedules one timeline entry per day, flipping at local midnight. It never
   touches the network, so it stays current for a week without the app opening.
5. Tapping the widget opens the app via `astrodig://current`, which lands on
   Insights > The Current (free users see the Celestial gate there, which is
   the point).

## What YOU need to do in Xcode (one time)

1. Open the project: `open ios/App/App.xcodeproj`
2. You will see a new target **AstroDigWidgetExtension** and new files
   (WidgetBridgePlugin.swift, AppViewController.swift, AstroDigWidget folder).
3. Make sure you are signed in to your Apple ID in Xcode
   (Settings > Accounts) so automatic signing can work.
4. Select the **App** target > Signing & Capabilities. You should see
   **App Groups** with `group.com.jupiterdigital.astrodigios`. If there is a
   red error, press "Try Again" — Xcode registers the App Group with Apple
   the first time.
5. Select the **AstroDigWidgetExtension** target > Signing & Capabilities.
   Confirm the same App Group shows there and your team
   (JupiterDigital, XTC2NB6CTW) is selected.
6. Build and run on your phone (same as always). Xcode may ask to create two
   provisioning profiles (app + widget). Say yes to everything.

## Testing on your phone

1. Run the app once and open your saved chart. Wait ~5 seconds (the sync
   fires 3 seconds after the chart loads).
2. Go to the home screen, long-press an empty spot, tap the + button,
   search "AstroDig", and add **The Group Sky** (try the medium size).
3. The widget should show your chart's name, the mood word, and the headline.
4. Tap the widget: the app should open straight to Insights > The Current.
5. If the widget says "Add your people in AstroDig", the forecast has not
   synced yet: reopen the app with a chart that has birthdates, wait a few
   seconds, then check again.

## For the App Store resubmission

- The widget ships automatically inside the next binary you archive. Nothing
  extra to configure in App Store Connect.
- Take a home screen screenshot with the medium widget for the listing.
- Review notes line: "Includes a native WidgetKit home screen widget showing
  the collective transit weather computed across all family members' charts."

## Maintenance notes

- Widget copy lives in `src/components/current/currentData.js`
  (`getMoodWord`, `HEADLINE_COPY`) — one place for app + widget.
- The Xcode target was added by `scripts/add-widget-target.rb` (xcodeproj
  gem). Re-running it is safe; it skips whatever already exists.
- The widget extension requires iOS 17+. The app itself still supports
  iOS 15; older phones simply do not see the widget in the gallery.
