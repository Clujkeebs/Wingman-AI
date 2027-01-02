import Foundation
#if canImport(FoundationXML)
import FoundationXML
#endif

/// Parse a single approved RSS response. Never load articles, images, entities
/// or redirects. News requires a dated publisher, web needs an actual excerpt.
enum PublicNews {
    static func url(_ terms: String) -> URL? {
        var c = URLComponents()
        c.scheme = "https"; c.host = "www.bing.com"; c.path = "/news/search"
        c.queryItems = [URLQueryItem(name: "q", value: terms), URLQueryItem(name: "format", value: "rss")]
        c.percentEncodedQuery = c.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return c.url
    }

    static func read(_ data: Data, web: Bool = false) -> [[String: String]]? {
        guard data.count <= 256 * 1024, !data.contains(0), let xml = String(data: data, encoding: .utf8),
              !xml.contains("<!DOCTYPE"), !xml.contains("<!ENTITY") else { return nil }
        let feed = Feed()
        feed.web = web
        let parser = XMLParser(data: data)
        parser.shouldResolveExternalEntities = false
        parser.delegate = feed
        guard parser.parse(), parser.parserError == nil, feed.channel, feed.stack.isEmpty else { return nil }
        return feed.items
    }

    private final class Feed: NSObject, XMLParserDelegate {
        var stack: [String] = []
        var channel = false
        var items: [[String: String]] = []
        private var fields: [String: String] = [:]
        private var invalid = false
        var web = false
        private var wanted: [String] { web ? ["title", "description", "link"] : ["title", "pubDate", "News:Source", "link"] }
        private let date: DateFormatter = {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.timeZone = TimeZone(secondsFromGMT: 0)
            f.dateFormat = "EEE, dd MMM yyyy HH:mm:ss 'GMT'"
            f.isLenient = false
            return f
        }()

        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?,
                    qualifiedName: String?, attributes: [String: String] = [:]) {
            stack.append(name)
            if stack.count > 12 { parser.abortParsing(); return }
            if stack == ["rss", "channel"] {
                if channel { parser.abortParsing() }
                channel = true
            }
            guard stack.starts(with: ["rss", "channel", "item"]) else { return }
            if stack.count == 3 { fields = [:]; invalid = false }
            if stack.count == 4, wanted.contains(name) {
                if fields[name] != nil { invalid = true }
                fields[name] = ""
            }
            if stack.count > 4, wanted.contains(stack[3]) { invalid = true }
        }

        func parser(_ parser: XMLParser, foundCharacters string: String) {
            guard !invalid, stack.count == 4, let field = stack.last, fields[field] != nil,
                  stack[2] == "item" else { return }
            if fields[field]!.utf8.count + string.utf8.count > 4096 { invalid = true; return }
            fields[field]?.append(string)
        }

        func parser(_ parser: XMLParser, foundCDATA block: Data) {
            guard let text = String(data: block, encoding: .utf8) else { invalid = true; return }
            self.parser(parser, foundCharacters: text)
        }

        func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
            defer { stack.removeLast() }
            guard stack == ["rss", "channel", "item"], !invalid, items.count < 20,
                  let title = fields["title"], !title.isEmpty else { return }
            if web {
                guard let url = fields["link"], let excerpt = fields["description"], !excerpt.isEmpty else { return }
                // The bundled reference filter validates URLs and scans both fields before display.
                items.append(["title": title, "url": url, "excerpt": excerpt])
                return
            }
            guard let publisher = fields["News:Source"], !publisher.isEmpty,
                  let raw = fields["link"], let link = Self.publisherLink(raw),
                  let stamp = fields["pubDate"], stamp.utf8.count == 29, let day = date.date(from: stamp),
                  date.string(from: day) == stamp else { return }
            let published = String(ISO8601DateFormatter().string(from: day).prefix(10))
            items.append(["title": title, "url": link, "publisher": publisher, "published": published])
        }

        private static func publisherLink(_ raw: String) -> String? {
            // Read the encoded destination locally. Never navigate via the HTTP wrapper.
            guard let wrapper = URLComponents(string: raw), ["http", "https"].contains(wrapper.scheme),
                  wrapper.host == "www.bing.com", wrapper.path == "/news/apiclick.aspx",
                  wrapper.port == nil, wrapper.user == nil, wrapper.password == nil,
                  let fields = wrapper.queryItems?.filter({ $0.name == "url" }), fields.count == 1,
                  let link = fields[0].value, link.utf8.count <= 1500, link.hasPrefix("https://"),
                  !link.contains("\\"), !link.contains("%00"), !link.contains(where: { $0.isWhitespace || $0.isNewline }),
                  let parts = URLComponents(string: link), parts.user == nil, parts.password == nil, parts.port == nil,
                  let host = parts.host?.lowercased(), host != "bing.com", !host.hasSuffix(".bing.com"),
                  host.range(of: #"^(?:[a-z0-9-]+\.)+[a-z]{2,63}$"#, options: .regularExpression) != nil,
                  !["local","internal","localhost"].contains(String(host.split(separator: ".").last ?? "")) else { return nil }
            return link
        }
    }
}
