// The one chart Wingman draws: a line or bars, read by touching it.
import SwiftUI
import Charts

/// Touch it, and it says the number under your finger. The four colours are checked for colour-blind eyes in both modes.
struct ChartCard: View {
    let bars: Bool, unit: String, series: [ShownCard.Series]
    @State private var under: String?
    private static let colours = [Color.pair(0x2742D0, 0x7088FF), Color.pair(0xD9622B, 0xE0703F), Color.pair(0x1C9A6C, 0x2FA878), Color.pair(0xA85BD6, 0xC65FB0)]
    private func name(_ i: Int) -> String { series[i].name.isEmpty ? "Series \(i + 1)" : series[i].name }
    /// The labels in order. A long line shows only a few of them.
    private var labels: [String] { series.max { $0.points.count < $1.points.count }?.points.map(\.x) ?? [] }
    private var marked: [String] {
        let all = labels, most = 5
        guard all.count > most else { return all }
        return (0..<most).map { all[$0 * (all.count - 1) / (most - 1)] }
    }
    private func value(_ y: Double) -> String {
        let n = y.formatted(.number.precision(.fractionLength(0...2)))
        return ["$", "€", "£"].contains(unit) ? unit + n : unit.isEmpty ? n : n + (unit == "%" ? "" : " ") + unit
    }
    private var reading: String {
        let x = under ?? labels.last ?? ""
        let parts = series.indices.compactMap { i in series[i].points.first { $0.x == x }.map { (series.count > 1 ? name(i) + " " : "") + value($0.y) } }
        return parts.joined(separator: ", ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 0) {
                Text(reading).font(series.count > 1 ? .callout.weight(.medium) : .title2.weight(.semibold)).contentTransition(.numericText()).fixedSize(horizontal: false, vertical: true)
                Text(under ?? labels.last ?? "").font(.footnote).foregroundStyle(Palette.ink2)
            }
            plot.frame(height: 200)
            if series.count > 1 { legend }
        }
    }
    private var plot: some View {
        Chart {
            ForEach(series.indices, id: \.self) { i in
                ForEach(Array(series[i].points.enumerated()), id: \.offset) { _, p in mark(p, i) }
            }
            if let under { RuleMark(x: .value("At", under)).foregroundStyle(Palette.ink2.opacity(0.5)).lineStyle(StrokeStyle(lineWidth: 1)) }
        }
        .chartForegroundStyleScale(domain: series.indices.map(name), range: Array(Self.colours.prefix(series.count))).chartLegend(.hidden)
        // Bars stand on zero. A line shows how it moved.
        .chartYScale(domain: .automatic(includesZero: bars))
        .chartXAxis { AxisMarks(values: marked) { _ in AxisValueLabel().foregroundStyle(Palette.ink2) } }
        .chartYAxis { AxisMarks(values: .automatic(desiredCount: 3)) { _ in AxisGridLine().foregroundStyle(Palette.line); AxisValueLabel().foregroundStyle(Palette.ink2) } }
        .chartXSelection(value: $under)
    }
    @ChartContentBuilder private func mark(_ p: ShownCard.Point, _ i: Int) -> some ChartContent {
        if bars {
            BarMark(x: .value("At", p.x), y: .value("Value", p.y), width: .ratio(0.7)).position(by: .value("Which", name(i))).foregroundStyle(by: .value("Which", name(i))).cornerRadius(4)
        } else {
            LineMark(x: .value("At", p.x), y: .value("Value", p.y)).foregroundStyle(by: .value("Which", name(i))).lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
        }
    }
    private var legend: some View {
        HStack(spacing: 16) {
            ForEach(series.indices, id: \.self) { i in
                HStack(spacing: 6) { Capsule().fill(Self.colours[i]).frame(width: 14, height: 5); Text(name(i)).font(.footnote).foregroundStyle(Palette.ink2) }
            }
        }
        .accessibilityHidden(true)
    }
}
