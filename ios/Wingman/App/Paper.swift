// A page, a letter, a contract: Apple's own scanner finds its edges and straightens it. The pages become one PDF that lies in
// your hand, so the next thing you say is what happens with it: "send it to my landlord", "what does this mean?"
import SwiftUI
import VisionKit

@MainActor
final class Paper: ObservableObject {
    static let shared = Paper()
    @Published var shown = false
    private var place = Place.wingman

    func open(for place: Place = .wingman) throws {
        guard !ScreenLink.covered else { throw Lens.Problem("Eyes closed. Open eyes before scanning.") }
        guard VNDocumentCameraViewController.isSupported else { throw Lens.Problem("There is no camera here that can scan a page.") }
        self.place = place
        shown = true
    }
    fileprivate func took(_ scan: VNDocumentCameraScan) {
        shown = false
        guard !ScreenLink.covered else { return }
        let pages = (0..<min(scan.pageCount, 40)).map { scan.imageOfPage(at: $0) }, to = place
        guard !pages.isEmpty else { return }
        Task {
            guard let data = await Task.detached(priority: .userInitiated, operation: { Self.pdf(pages) }).value else { Brain.shared.notice = "That scan didn’t work. Try it again."; return }
            let title = scan.title.isEmpty ? "Scan" : scan.title
            Hand.shared.add(Handed(name: title + ".pdf", what: .file(data), small: pages[0].preparingThumbnail(of: CGSize(width: 96, height: 96))), to: to)
            Stage.shared.go(to)
            Brain.shared.notice = pages.count == 1 ? "Got it. Now say what to do with it." : "Got all \(pages.count) pages. Now say what to do with them."
        }
    }
    /// Every page as wide as paper, at 200 dots or so: plenty to read and to print, and small enough to mail.
    private nonisolated static func pdf(_ pages: [UIImage]) -> Data? {
        let wide = 612.0, data = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: wide, height: 792)).pdfData { c in
            for p in pages where p.size.width > 0 {
                let dots = CGSize(width: p.size.width * p.scale, height: p.size.height * p.scale), k = min(1, 2200 / max(dots.width, dots.height)), size = CGSize(width: dots.width * k, height: dots.height * k)
                let format = UIGraphicsImageRendererFormat()
                format.scale = 1; format.opaque = true
                let small = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.7) { _ in p.draw(in: CGRect(origin: .zero, size: size)) }
                let spot = CGRect(x: 0, y: 0, width: wide, height: wide * size.height / size.width)
                c.beginPage(withBounds: spot, pageInfo: [:])
                UIImage(data: small)?.draw(in: spot)
            }
        }
        return data.count > 500 ? data : nil
    }
}

struct PaperScanner: UIViewControllerRepresentable {
    final class Helper: NSObject, VNDocumentCameraViewControllerDelegate {
        func documentCameraViewController(_ c: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) { MainActor.assumeIsolated { Paper.shared.took(scan) } }
        func documentCameraViewControllerDidCancel(_ c: VNDocumentCameraViewController) { MainActor.assumeIsolated { Paper.shared.shown = false } }
        func documentCameraViewController(_ c: VNDocumentCameraViewController, didFailWithError error: Error) { MainActor.assumeIsolated { Paper.shared.shown = false; Brain.shared.notice = error.localizedDescription } }
    }
    func makeCoordinator() -> Helper { Helper() }
    func makeUIViewController(context: Context) -> VNDocumentCameraViewController { let c = VNDocumentCameraViewController(); c.delegate = context.coordinator; return c }
    func updateUIViewController(_ c: VNDocumentCameraViewController, context: Context) {}
}
