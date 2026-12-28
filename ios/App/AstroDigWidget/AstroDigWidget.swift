import WidgetKit
import SwiftUI

// The Group Sky — home screen widget showing the group's transit weather.
// Data is written by WidgetBridgePlugin (App target) into the shared App
// Group container as JSON; the web layer precomputes 7 days so the widget
// stays current without any network access of its own.

// MARK: - Forecast model (mirrors src/utils/widgetSync.js)

struct GroupSkyForecast: Codable {
    let chartName: String
    let updatedAt: String
    let entries: [GroupSkyDay]
}

struct GroupSkyDay: Codable {
    let date: String       // yyyy-MM-dd, local
    let moodWord: String
    let easePct: Int       // 0 = all intensity, 100 = all ease
    let headline: String?
    let detail: String?
}

// MARK: - Timeline

struct GroupSkyEntry: TimelineEntry {
    let date: Date
    let chartName: String
    let day: GroupSkyDay?
}

struct GroupSkyProvider: TimelineProvider {
    static let appGroupId = "group.com.jupiterdigital.astrodigios"
    static let forecastKey = "groupSkyForecast"

    static let sampleDay = GroupSkyDay(
        date: "",
        moodWord: "Flowing",
        easePct: 68,
        headline: "Relationships are Thriving",
        detail: "Love, connection, and what your group values are getting a warm boost right now."
    )

    private func loadForecast() -> GroupSkyForecast? {
        guard let json = UserDefaults(suiteName: Self.appGroupId)?.string(forKey: Self.forecastKey),
              let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(GroupSkyForecast.self, from: data)
    }

    private func dayStart(_ str: String) -> Date? {
        let fmt = DateFormatter()
        fmt.dateFormat = "yyyy-MM-dd"
        fmt.timeZone = .current
        return fmt.date(from: str)
    }

    func placeholder(in context: Context) -> GroupSkyEntry {
        GroupSkyEntry(date: Date(), chartName: "Your family", day: Self.sampleDay)
    }

    func getSnapshot(in context: Context, completion: @escaping (GroupSkyEntry) -> Void) {
        let timeline = buildEntries()
        completion(timeline.first ?? placeholder(in: context))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<GroupSkyEntry>) -> Void) {
        let entries = buildEntries()
        if entries.isEmpty {
            // No forecast yet (app never opened, or no dated members).
            // Check back occasionally in case the app has since written one.
            let empty = GroupSkyEntry(date: Date(), chartName: "AstroDig", day: nil)
            completion(Timeline(entries: [empty], policy: .after(Date().addingTimeInterval(6 * 3600))))
        } else {
            completion(Timeline(entries: entries, policy: .atEnd))
        }
    }

    /// One entry per remaining forecast day; each day flips in at its local
    /// midnight. The first remaining day is clamped to "now" so the widget
    /// never sits empty when the server's UTC date runs ahead of local time.
    private func buildEntries() -> [GroupSkyEntry] {
        guard let forecast = loadForecast() else { return [] }
        let now = Date()
        var entries: [GroupSkyEntry] = []
        for day in forecast.entries {
            guard let start = dayStart(day.date) else { continue }
            let end = start.addingTimeInterval(24 * 3600)
            guard end > now else { continue }   // fully in the past
            entries.append(GroupSkyEntry(date: start, chartName: forecast.chartName, day: day))
        }
        if let first = entries.first, first.date > now {
            entries[0] = GroupSkyEntry(date: now, chartName: first.chartName, day: first.day)
        }
        return entries
    }
}

// MARK: - Views

struct GroupSkyView: View {
    @Environment(\.widgetFamily) private var family
    var entry: GroupSkyEntry

    // Same mapping as MoodGauge.jsx: ease leans calm teal-gold (hue 150),
    // intensity leans violet-crimson (hue 330)
    private var auroraColor: Color {
        let ease = Double(entry.day?.easePct ?? 50)
        let hue = (330.0 - ease * 1.8) / 360.0
        return Color(hue: hue, saturation: 0.55, brightness: 0.75)
    }

    private let baseColor = Color(red: 9 / 255, green: 7 / 255, blue: 26 / 255)

    var body: some View {
        Group {
            if family == .systemMedium {
                mediumBody
            } else {
                smallBody
            }
        }
        .containerBackground(for: .widget) {
            ZStack {
                baseColor
                RadialGradient(
                    colors: [auroraColor.opacity(0.42), .clear],
                    center: .bottomLeading, startRadius: 0, endRadius: 190
                )
                RadialGradient(
                    colors: [auroraColor.opacity(0.18), .clear],
                    center: .topTrailing, startRadius: 0, endRadius: 150
                )
            }
        }
        .widgetURL(URL(string: "astrodig://current"))
    }

    private var smallBody: some View {
        VStack(alignment: .leading, spacing: 4) {
            chartLabel
            Spacer(minLength: 0)
            moodBlock
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var mediumBody: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                chartLabel
                Spacer(minLength: 0)
                moodBlock
            }
            .frame(width: 108, alignment: .leading)

            VStack(alignment: .leading, spacing: 4) {
                Text(entry.day?.headline ?? "A quiet stretch")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .lineLimit(2)
                Text(entry.day?.detail ?? "No major transits are pressing on your group right now.")
                    .font(.caption2)
                    .foregroundStyle(.white.opacity(0.72))
                    .lineLimit(4)
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var chartLabel: some View {
        Text("✦ \(entry.chartName)")
            .font(.caption2)
            .foregroundStyle(.white.opacity(0.65))
            .lineLimit(1)
    }

    @ViewBuilder
    private var moodBlock: some View {
        if let day = entry.day {
            VStack(alignment: .leading, spacing: 2) {
                Text(day.moodWord)
                    .font(.system(.title3, design: .serif).weight(.semibold))
                    .foregroundStyle(.white)
                    .minimumScaleFactor(0.7)
                    .lineLimit(1)
                Text("the group sky today")
                    .font(.caption2)
                    .foregroundStyle(.white.opacity(0.5))
            }
        } else {
            Text("Add your people in AstroDig to see the group sky.")
                .font(.caption2)
                .foregroundStyle(.white.opacity(0.75))
        }
    }
}

// MARK: - Widget

struct GroupSkyWidget: Widget {
    let kind: String = "GroupSkyWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: GroupSkyProvider()) { entry in
            GroupSkyView(entry: entry)
        }
        .configurationDisplayName("The Group Sky")
        .description("Today's cosmic weather across your whole group, at a glance.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct AstroDigWidgetBundle: WidgetBundle {
    var body: some Widget {
        GroupSkyWidget()
    }
}
