import SwiftUI

/// Reusable instructions. A preview is always editable and the owner sends it.
struct ChatSkill: Identifiable, Codable, Hashable {
    let title: String, category: String, icon: String, prompt: String
    var id: String { category + "/" + title }
    static let builtIns: [ChatSkill] = [
        .init(title: "Plan my day", category: "Everyday", icon: "sun.max", prompt: "Help me make a realistic plan for today. Leave breaks and start with the three most important things. My priorities are "),
        .init(title: "Walk me through it", category: "Everyday", icon: "hand.tap", prompt: "Walk me through this one step at a time. If I’m sharing a screen, explain the next tap and wait for me to try it. I need help with "),
        .init(title: "Explain simply", category: "Everyday", icon: "lightbulb", prompt: "Explain this in plain English using one concrete example. Then ask me what still feels unclear. Topic: "),
        .init(title: "Start an app", category: "Create", icon: "app.dashed", prompt: "Draft a one-page app brief, user flow, and smallest testable prototype. Separate assumptions from requirements. The idea is "),
        .init(title: "Review code", category: "Create", icon: "chevron.left.forwardslash.chevron.right", prompt: "Review this code for correctness. Show the smallest fix, a failing test case, and what remains unverified. Code: "),
        .init(title: "Draft a post", category: "Create", icon: "megaphone", prompt: "Draft three short versions of a post in my voice. Leave them unpublished. My audience and news are "),
        .init(title: "Prepare a meeting", category: "Work", icon: "person.2", prompt: "Prepare a short agenda, decisions to make and open questions. Use only the information I supply. Meeting details: "),
        .init(title: "Compare options", category: "Work", icon: "tablecells", prompt: "Make a comparison table, mark unknowns and recommend one option. My constraints and choices are "),
        .init(title: "From notes to tasks", category: "Work", icon: "checklist", prompt: "Turn these notes into a checklist. Include only owners and dates mentioned. Flag missing decisions. Notes: "),
        .init(title: "Write a reply", category: "Work", icon: "envelope", prompt: "Write a warm, direct reply. Keep it as an unsent draft and don’t make up details. Here’s the message: "),
        .init(title: "Debug a failure", category: "Work", icon: "ladybug", prompt: "Help me isolate a failure. Ask for missing evidence, then separate a reproduction, likely cause, smallest fix and verification. Here’s what happened: "),
        .init(title: "Develop an idea", category: "Create", icon: "pencil.and.outline", prompt: "Explore three different approaches, compare them against my constraints, and make a concrete first draft of the best one. Identify what still needs testing. My idea is "),
        .init(title: "Plan a mission", category: "Work", icon: "target", prompt: "Draft a mission brief only. Include the goal, dependencies, time limit, permission boundaries and evidence of completion. Do not start work. My objective is ")
    ]
    static func filtered(_ search: String, pins: [String], section: String? = nil) -> [Self] {
        let terms = search.split(whereSeparator: \.isWhitespace).map(String.init)
        return builtIns.filter { item in
            let index = item.title + " " + item.category + " " + item.prompt
            if let section {
                let location = pins.contains(item.id) ? "Saved" : item.category
                guard section == location else { return false }
            }
            return terms.allSatisfy { index.localizedCaseInsensitiveContains($0) }
        }
    }
}

struct SkillMarket: View {
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    @State private var selected: ChatSkill?
    @AppStorage("pinnedChatSkills") private var saved = "[]"
    private var pins: [String] { (try? JSONDecoder().decode([String].self, from: Data(saved.utf8))) ?? [] }
    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("These templates add text to your Wingman draft. Review it before sending.")
                        .font(.subheadline).foregroundStyle(Palette.ink2)
                }
                let plans = DraftKind.allCases.filter { search.isEmpty || $0.title.localizedCaseInsensitiveContains(search) }
                if !plans.isEmpty {
                    Section("Local planners") {
                        ForEach(plans, id: \.self) { kind in
                            NavigationLink { DraftPlanner(kind: kind) } label: {
                                Label(kind.title, systemImage: kind.icon).frame(minHeight: 44)
                            }
                        }
                    }
                }
                ForEach(["Saved", "Everyday", "Create", "Work"], id: \.self) { group in
                    let list = ChatSkill.filtered(search, pins: pins, section: group)
                    if !list.isEmpty {
                        Section(group) {
                            ForEach(list) { skill in
                                Button { selected = skill } label: {
                                    Label(skill.title, systemImage: skill.icon)
                                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                }
                            }
                        }
                    }
                }
                if plans.isEmpty && ChatSkill.filtered(search, pins: pins).isEmpty { Text("No matching templates.") }
            }
            .searchable(text: $search, prompt: "Search planners and templates")
            .navigationTitle("Draft templates")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
            .navigationDestination(item: $selected) { skill in detail(skill) }
        }
    }

    private func detail(_ skill: ChatSkill) -> some View {
        List {
            Section("What goes into your message") { Text(skill.prompt) }
            Button("Add to Wingman draft") {
                let stage = Stage.shared
                let text = stage.draft ?? stage.drafts[.wingman] ?? ""
                stage.show(.day)
                stage.correcting = nil
                stage.draft = skill.prompt + text
                dismiss()
            }
            Button(pins.contains(skill.id) ? "Remove from Saved" : "Save template") {
                var ids = pins
                if ids.contains(skill.id) { ids.removeAll { $0 == skill.id } } else { ids.append(skill.id) }
                if let data = try? JSONEncoder().encode(ids) { saved = String(decoding: data, as: UTF8.self) }
            }
        }.navigationTitle(skill.title)
    }
}


enum DraftKind: String, CaseIterable {
    case shopping, trip, schedule
    var title: String {
        switch self {
        case .shopping: return "Compare shopping offers"
        case .trip: return "Plan a trip"
        case .schedule: return "Check a schedule"
        }
    }
    var icon: String {
        switch self {
        case .shopping: return "cart"
        case .trip: return "suitcase"
        case .schedule: return "calendar"
        }
    }
}

struct DraftPlan: Codable {
    enum SaveIssue: Error { case unsafeEntry }
    struct Entry: Codable, Identifiable {
        var id = UUID()
        var name = "", amount = "", fees = ""
        var start = Date.now
        var end = Date.now.addingTimeInterval(3600)
        var row: [String: Any] {
            ["name": name, "amount": amount, "fees": fees,
             "start": Int(start.timeIntervalSince1970 / 60) * 60000,
             "end": Int(end.timeIntervalSince1970 / 60) * 60000]
        }
    }
    var entries = [Entry()]
    var budget = ""
}

extension DraftBook {
    private func planURL(_ kind: DraftKind) -> URL {
        directory.appendingPathComponent("plan-" + kind.rawValue + ".plist")
    }
    func readPlan(_ kind: DraftKind) throws -> DraftPlan? {
        let url = planURL(kind)
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try PropertyListDecoder().decode(DraftPlan.self, from: Data(contentsOf: url))
    }
    func storePlan(_ value: DraftPlan?, kind: DraftKind) throws {
        let url = planURL(kind)
        if let value {
            // Validate the storage boundary too. A hardware keyboard can paste
            // arbitrary text into a decimal field. Allow partially typed prices.
            let amounts = [value.budget] + value.entries.flatMap { [$0.amount, $0.fees] }
            guard (1...12).contains(value.entries.count),
                  amounts.allSatisfy({ $0.isEmpty || ($0.utf16.count <= 10 && $0.range(of: #"^[0-9]{1,7}([.,][0-9]{0,2})?\z"#, options: .regularExpression) != nil) }),
                  value.entries.allSatisfy({ $0.name.utf16.count <= 90 && !MiniRules.shared.privateTerms($0.name) })
            else { throw DraftPlan.SaveIssue.unsafeEntry }
            try save(value, url)
        }
        else if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
    }
}

/// Separate from the message editor and provider. Only the reviewed search box can leave this view.
private struct DraftPlanner: View {
    let kind: DraftKind
    @Environment(\.openURL) private var openURL
    @State private var book: DraftBook?
    @State private var plan = DraftPlan()
    @State private var query = ""
    @State private var note = ""
    @State private var deleting = false
    @State private var loaded = false

    var body: some View {
        Form {
            Section {
                Text("Stays on this device. Only saved drafts resume. Don’t enter credentials or payment details.")
                if kind != .schedule {
                    TextField("Budget in USD (optional)", text: $plan.budget).keyboardType(.decimalPad)
                }
                if kind != .shopping { Text("All times in " + TimeZone.current.identifier) }
            }
            ForEach($plan.entries) { $entry in
                Section {
                    TextField(kind == .shopping ? "Offer or store" : "Activity", text: $entry.name)
                    if kind != .schedule {
                        TextField("Price in USD", text: $entry.amount).keyboardType(.decimalPad)
                        TextField("Fees, shipping and taxes", text: $entry.fees).keyboardType(.decimalPad)
                    }
                    if kind != .shopping {
                        DatePicker("Starts", selection: $entry.start)
                        DatePicker("Ends", selection: $entry.end)
                    }
                    if plan.entries.count > 1 {
                        Button("Remove entry", role: .destructive) {
                            let id = entry.id
                            plan.entries.removeAll { $0.id == id }
                        }
                    }
                }
            }
            Section {
                Button("Add entry") { plan.entries.append(.init()) }.disabled(plan.entries.count >= 12)
                Text(MiniRules.shared.compare(kind.rawValue, rows: plan.entries.map(\.row), budget: plan.budget))
                    .textSelection(.enabled).monospacedDigit()
                Button("Save draft on this device") { save(plan) }
                Button("Delete draft", role: .destructive) { deleting = true }
                if !note.isEmpty { Text(note) }
            }
            if kind != .schedule {
                Section {
                    TextField("Public search terms", text: $query)
                    Button("Open DuckDuckGo in browser") {
                        guard let book, book === DraftBook.shared, !Fixture.on,
                              !MiniRules.shared.privateTerms(query), !MiniRules.shared.declinedSearch(query),
                              let url = Research.destination(nil, query: query) else {
                            note = "Use short public terms without private details or links."
                            return
                        }
                        openURL(url) { ok in if !ok { note = "Couldn’t open the browser." } }
                    }.disabled(query.isEmpty || Fixture.on)
                } footer: {
                    Text("Only the terms you enter here go to DuckDuckGo when you tap. Check the source and enter prices yourself.")
                }
            }
        }
        .navigationTitle(kind.title)
        .disabled(!loaded || book !== DraftBook.shared)
        .task {
            guard book == nil else { return }
            let scope = DraftBook.shared
            book = scope
            do { plan = try scope.readPlan(kind) ?? DraftPlan(); loaded = true }
            catch { note = "Couldn’t restore this draft. It has been left unchanged." }
        }
        .confirmationDialog("Delete this plan from the device?", isPresented: $deleting) {
            Button("Delete draft", role: .destructive) { save(nil) }
        }
    }
    private func save(_ value: DraftPlan?) {
        guard let book, book === DraftBook.shared, loaded else { return }
        do {
            try book.storePlan(value, kind: kind)
            if value == nil { plan = DraftPlan() }
            note = value == nil ? "Draft deleted." : "Draft saved."
        } catch DraftPlan.SaveIssue.unsafeEntry {
            note = "Use short public labels and only USD amounts in cost fields. The saved copy is unchanged."
        } catch { note = "Couldn’t update this draft. The previous copy is unchanged." }
    }
}
