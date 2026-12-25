// "Print this", "sign this PDF", "AirDrop the flyer": what Wingman has goes to Apple's own sheet, and you tap the last button there.
import QuickLook
import UIKit

@MainActor
enum Handing {
    static func run(_ a: [String: Any]) async throws -> String {
        let ticket = a["ticket"] as? String ?? "", names = a["names"] as? [String] ?? []
        guard ticket.wholeMatch(of: /[0-9a-f-]{36}/) != nil, names.count <= 8 else { throw DeviceTools.Problem("This version of Wingman can’t do that yet.") }
        guard UIApplication.shared.applicationState == .active, let top = front else { throw DeviceTools.Problem("That opens in front of you, so open Wingman and say it again.") }
        var files: [URL] = []
        let dir = URL.cachesDirectory.appending(path: "out/\(ticket)")
        for (i, name) in names.enumerated() {
            let to = dir.appending(path: "\(i)").appending(path: safe(name))
            try FileManager.default.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
            try await SharedConfig.bytes("/v1/out/\(ticket)/\(i)", timeout: 50).write(to: to, options: [.atomic, .completeFileProtection])
            files.append(to)
        }
        switch a["how"] as? String ?? "" {
        case "print": return try printing(files, html: a["html"] as? String ?? "", title: a["title"] as? String ?? files.first?.lastPathComponent ?? "Wingman", over: top)
        case "sign":
            guard !files.isEmpty else { throw DeviceTools.Problem("There is nothing to sign.") }
            Signing.shared.open(files, ticket: ticket, over: top)
            return "shown"
        case "share":
            let things: [Any] = files.isEmpty ? [a["text"] as? String ?? ""] : files
            let sheet = UIActivityViewController(activityItems: things, applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = top.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 120, width: 1, height: 1)
            top.present(sheet, animated: true)
            return "shown"
        default: throw DeviceTools.Problem("This version of Wingman can’t do that yet.")
        }
    }
    /// Only the name itself: it must not lead out of its folder.
    nonisolated static func safe(_ name: String) -> String {
        let last = name.split(separator: "/").last.map(String.init) ?? "", plain = last.trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        return plain.isEmpty ? "file" : String(plain.prefix(100))
    }
    /// What is in front of you, to show something over it.
    static var front: UIViewController? {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        var top = window?.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
    private static func printing(_ files: [URL], html: String, title: String, over top: UIViewController) throws -> String {
        guard UIPrintInteractionController.isPrintingAvailable else { return "none" }
        let sheet = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.jobName = title
        info.outputType = .general
        sheet.printInfo = info
        sheet.printingItem = nil
        sheet.printingItems = nil
        sheet.printFormatter = nil
        if files.isEmpty {
            let words = UIMarkupTextPrintFormatter(markupText: html)
            words.perPageContentInsets = UIEdgeInsets(top: 54, left: 54, bottom: 54, right: 54)
            sheet.printFormatter = words
        } else {
            guard files.allSatisfy({ UIPrintInteractionController.canPrint($0) }) else { throw DeviceTools.Problem("iOS can only print PDFs and pictures from here. Tap the file to open it, and print it there.") }
            sheet.printingItems = files
        }
        if UIDevice.current.userInterfaceIdiom == .pad {
            sheet.present(from: CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 120, width: 1, height: 1), in: top.view, animated: true, completionHandler: nil)
        } else { sheet.present(animated: true, completionHandler: nil) }
        return "shown"
    }
}

/// Apple's own page with the pen. What you write goes into a copy, and the copy to your files.
@MainActor
private final class Signing: NSObject, @preconcurrency QLPreviewControllerDataSource, @preconcurrency QLPreviewControllerDelegate {
    static let shared = Signing()
    private var files: [URL] = []
    private var ticket = ""
    func open(_ files: [URL], ticket: String, over top: UIViewController) {
        self.files = files
        self.ticket = ticket
        let page = QLPreviewController()
        page.dataSource = self
        page.delegate = self
        top.present(page, animated: true)
    }
    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { files.count }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { files[index] as NSURL }
    func previewController(_ controller: QLPreviewController, editingModeFor previewItem: QLPreviewItem) -> QLPreviewItemEditingMode { .createCopy }
    func previewController(_ controller: QLPreviewController, didSaveEditedCopyOf previewItem: QLPreviewItem, at modifiedContentsURL: URL) {
        guard let was = previewItem.previewItemURL, let i = files.firstIndex(of: was), let data = try? Data(contentsOf: modifiedContentsURL) else { return }
        let to = "/v1/out/\(ticket)/\(i)"
        Task {
            do { _ = try await SharedConfig.upload(to, data, name: was.lastPathComponent); await Shelf.shared.load() }
            catch { Brain.shared.notice = "The signed copy didn’t get to your files. " + error.localizedDescription }
        }
    }
}
