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
                if ChatSkill.filtered(search, pins: pins).isEmpty { Text("No matching templates.") }
            }
            .searchable(text: $search, prompt: "Search templates")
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
