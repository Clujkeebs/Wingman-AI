import SwiftUI
import UIKit

/// One explicit call. Neither a launch, a notification nor leaving Wingman can start it.
@MainActor
final class SkyLive: ObservableObject {
    static let shared = SkyLive()
    @Published private(set) var started: Date?
    @Published private(set) var muted = false
    @Published var offered = false
    private var session = UUID()
    var active: Bool { started != nil }

    #if DEBUG
    func showExample() {
        guard Fixture.scene == "skylive" else { return }
        started = Date().addingTimeInterval(-25)
        muted = true
    }
    #endif

    func toggle() {
        if active { end() } else { offered = true }
    }

    func start() {
        let voice = Voice.shared
        guard !active, !Fixture.on else { return }
        guard !voice.noting, !voice.talkMode, !voice.choosing, voice.mode != .command else {
            Brain.shared.notice = "Finish the current recording or call before starting SkyLive."
            return
        }
        session = UUID()
        started = Date()
        Brain.shared.ownerSpeaking()
        Bubble.shared.prepareCall()
        unmute()
    }

    func unmute() {
        let id = session
        muted = false
        Task {
            let voice = Voice.shared
            if !voice.authorized { await voice.requestAuth() }
            guard id == session, active, !muted else { return }
            guard voice.authorized else {
                muted = true
                voice.problem = "Allow Microphone and Speech Recognition in Settings to talk. You can still type."
                return
            }
            voice.enterLive()
            if voice.mode == .off { mute() }
        }
    }

    func mute() {
        muted = true
        Voice.shared.leaveLive(muted: true)
    }

    func end() {
        guard active else { return }
        session = UUID()
        started = nil
        muted = false
        Voice.shared.leaveLive(muted: false)
        Brain.shared.endCall()
        Bubble.shared.stop()
        if ScreenShare.shared.available {
            ScreenShare.shared.disconnect()
            Brain.shared.notice = "SkyLive ended and screen access is off. Tap the red iPadOS indicator to stop the broadcast."
        }
        Haptics.tick()
    }

    /// A request for access only opens the system picker. Starting a broadcast is always a tap.
    static func wantsScreen(_ text: String) -> Bool {
        let clean = text.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
        return ["share my screen", "turn on screen sharing", "start screen sharing", "start sharing my screen", "share screen"].contains(clean)
    }

    static func endsCall(_ text: String) -> Bool {
        ["hang up", "end call", "end the call", "end this call", "end skylive", "stop skylive", "stop sky live", "end sky live"].contains(text.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters)))
    }
}

struct SkyLiveButton: View {
    @ObservedObject private var call = SkyLive.shared
    var body: some View {
        Button(action: call.toggle) {
            Label(call.active ? "End" : "SkyLive", systemImage: call.active ? "phone.down.fill" : "phone.fill")
                .font(.subheadline.weight(.semibold)).lineLimit(1)
                .foregroundStyle(call.active ? Color.red : Palette.accent)
                .padding(.horizontal, 9).frame(minHeight: 40).background(Palette.accent.opacity(0.09), in: Capsule())
        }
        .buttonStyle(Pressed()).hoverEffect(.highlight)
        .accessibilityLabel(call.active ? "End SkyLive call" : "Start SkyLive call")
    }
}

struct ShareStatus: View {
    @ObservedObject private var share = ScreenShare.shared
    @ObservedObject private var call = SkyLive.shared
    @AppStorage("alwaysListen") private var wake = false
    @State private var checking = false
    var body: some View {
        if !call.active && (share.on || wake) {
            HStack {
                if share.on {
                    Button {
                        checking = true
                        Task {
                            defer { checking = false }
                            do {
                                _ = try await share.frame()
                                Brain.shared.notice = "Screen received. Ask about what’s visible now."
                            } catch { Brain.shared.notice = error.localizedDescription }
                        }
                    } label: {
                        Label(checking ? "Checking…" : "Check screen", systemImage: "rectangle.on.rectangle")
                    }.disabled(checking)
                }
                Spacer()
                if wake {
                    Button("Turn off wake mic", systemImage: "mic.slash") {
                        wake = false
                        UserDefaults.standard.set(false, forKey: "followUp")
                        Voice.shared.applySettings()
                    }
                }
            }.font(.subheadline).foregroundStyle(Palette.accent).buttonStyle(.plain).frame(minHeight: 40)
        }
    }
}

/// The in-app corner stays with the session. Only iPadOS draws over another app.
struct SkyLiveCorner: View {
    @ObservedObject private var call = SkyLive.shared
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var right = true
    @State private var bottom = false
    @GestureState private var drag = CGSize.zero

    var body: some View {
        GeometryReader { box in
            if let start = call.started {
                SkyLivePanel(start: start)
                    .padding(12)
                    .offset(drag)
                    .simultaneousGesture(DragGesture(minimumDistance: 12, coordinateSpace: .named("callSpace"))
                        .updating($drag) { gesture, offset, _ in offset = gesture.translation }
                        .onEnded { gesture in
                            withAnimation(reduced ? nil : Spring.room) {
                                right = gesture.location.x > box.size.width / 2
                                bottom = gesture.location.y > box.size.height / 2
                            }
                        })
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: bottom ? (right ? .bottomTrailing : .bottomLeading) : (right ? .topTrailing : .topLeading))
                    .transition(reduced ? .opacity : .scale(scale: 0.86, anchor: .topTrailing).combined(with: .opacity))
            }
        }
        .allowsHitTesting(call.active)
        .coordinateSpace(name: "callSpace")
        .animation(reduced ? nil : Spring.room, value: call.active)
        .confirmationDialog("Start SkyLive?", isPresented: $call.offered, titleVisibility: .visible) {
            Button("Start call") { call.start() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The microphone stays on during your call, even over other apps. Mute or end anytime. Screen sharing has its own button.")
        }
    }
}

private struct SkyLivePanel: View {
    let start: Date
    @ObservedObject private var call = SkyLive.shared
    @ObservedObject private var voice = Voice.shared
    @ObservedObject private var share = ScreenShare.shared
    @ObservedObject private var bubble = Bubble.shared
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var checked = ""
    @State private var compact = false
    private var status: String {
        if voice.speaking { return "Speaking" }
        if call.muted { return "Muted" }
        if voice.mode == .off { return "Mic off" }
        return voice.mode == .command ? "Hearing you" : "Listening"
    }

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 4) {
                Button { compact.toggle() } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Circle().fill(call.muted || voice.mode == .off ? Color.orange : Color.mint).frame(width: 8, height: 8)
                            Text("SkyLive").font(.subheadline.weight(.semibold))
                        }
                        HStack(spacing: 5) {
                            Text(status)
                            if !compact { Text(start, style: .timer).monospacedDigit().fixedSize() }
                        }.font(.caption).foregroundStyle(.white.opacity(0.82)).lineLimit(1)
                    }.frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }.accessibilityHint("Expand or collapse call controls")
                if voice.speaking {
                    Button { Brain.shared.ownerSpeaking() } label: { Image(systemName: "stop.fill").frame(width: 40, height: 44) }.accessibilityLabel("Stop speaking")
                }
                Button { if call.muted || voice.mode == .off { call.unmute() } else { call.mute() } } label: {
                    Group {
                        if voice.mode == .command && !call.muted && !reduced {
                            Bars(level: voice.level, live: true, color: .mint).scaleEffect(0.75)
                        } else {
                            Image(systemName: call.muted || voice.mode == .off ? "mic.slash.fill" : "mic.fill")
                        }
                    }.frame(width: 44, height: 44).contentShape(Circle())
                }.accessibilityLabel(call.muted || voice.mode == .off ? "Unmute" : "Mute")
                Button(action: call.end) {
                    Image(systemName: "phone.down.fill").frame(width: 44, height: 44).background(Color.red, in: Circle())
                }.accessibilityLabel("End call")
            }
            if !compact {
                Button {
                    Task {
                        do {
                            if share.on {
                                checked = "Checking…"
                                _ = try await share.frame()
                                checked = "Frame received"
                            } else { _ = try await share.ask() }
                        } catch { checked = error.localizedDescription }
                    }
                } label: {
                    Label(share.on ? "Sharing · check screen" : "Share screen", systemImage: share.on ? "checkmark.rectangle" : "rectangle.on.rectangle")
                        .font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, minHeight: 42).background(.white.opacity(0.13), in: Capsule())
                }
                if !checked.isEmpty { Text(checked).font(.caption) }
                else if share.on {
                    Text(share.lastFrame == nil ? "Waiting for a frame" : "Frame received").font(.caption)
                }
                if share.on {
                    Button("Stop sharing") {
                        share.disconnect()
                        Brain.shared.notice = "Screen access is off. Tap the red indicator to stop the iPadOS broadcast."
                    }.font(.subheadline.weight(.medium)).frame(minHeight: 40)
                }
                if !bubble.problem.isEmpty { Text(bubble.problem).font(.caption) }
            }
        }
        .padding(12).frame(width: compact ? 248 : 278).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .foregroundStyle(.white).buttonStyle(.plain)
        .background(LinearGradient(colors: [Color(hex: 0x273D72), Color(hex: 0x101831)], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 26))
        .overlay { RoundedRectangle(cornerRadius: 26).strokeBorder(.white.opacity(0.2)) }
        .shadow(color: .black.opacity(0.23), radius: 16, y: 8)
        .animation(reduced ? nil : Spring.snappy, value: compact)
        .animation(reduced ? nil : Spring.snappy, value: voice.speaking)
        .animation(reduced ? nil : Spring.snappy, value: share.on)
        .animation(reduced ? nil : Spring.snappy, value: call.muted)
        .onChange(of: share.on) { _, _ in checked = "" }
        .onChange(of: share.lastFrame) { _, date in if date != nil { checked = "" } }
    }
}
