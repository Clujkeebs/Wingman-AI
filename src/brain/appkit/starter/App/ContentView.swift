import SwiftUI

struct ContentView: View {
    @EnvironmentObject private var store: Store
    @State private var words = ""

    var body: some View {
        NavigationStack {
            List {
                Section {
                    TextField("Add something", text: $words).submitLabel(.done).onSubmit { store.add(words); words = "" }
                }
                ForEach($store.items) { $item in
                    Toggle(isOn: $item.done) { Text(item.title).strikethrough(item.done).foregroundStyle(item.done ? .secondary : .primary) }
                }
                .onDelete { store.items.remove(atOffsets: $0) }
            }
            .overlay { if store.items.isEmpty { ContentUnavailableView("Nothing here yet", systemImage: "tray", description: Text("Type something above.")).allowsHitTesting(false) } }
            .navigationTitle("My app")
        }
    }
}

#Preview { ContentView().environmentObject(Store()) }
