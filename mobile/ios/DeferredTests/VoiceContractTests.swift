// Deferred source scenarios only; not attached or executed until native validation is requested.
import Foundation
import XCTest
@testable import Kada

final class VoiceContractTests: XCTestCase {
    func testProviderSessionRequiresOriginalHostInstructions() throws {
        XCTAssertThrowsError(try CallSession(json: Data(#"{"credential":"synthetic"}"#.utf8)))
        let session = try CallSession(json: Data(#"{"credential":"synthetic","instructions":"Keep original task approvals","googleSearch":false,"tools":[{"name":"bot_status","parameters":{"type":"object","properties":{}}}]}"#.utf8))
        XCTAssertEqual(session.instructions, "Keep original task approvals")
        XCTAssertFalse(session.googleSearch)
        let tools = try XCTUnwrap(JSONSerialization.jsonObject(with: session.tools) as? [[String: Any]])
        XCTAssertEqual(tools.first?["name"] as? String, "bot_status")
    }
    func testTranscriptSerializationRetainsExactUtteranceIdentity() throws {
        let line = CallLine(from: "user", text: "原请求，保留🙂与换行\n第二行", at: 1796080000123, id: "00000000-0000-4000-8000-000000000001")
        let restored = try JSONDecoder().decode(CallLine.self, from: JSONEncoder().encode(line))
        XCTAssertEqual(restored, line)
        XCTAssertEqual(restored.object["id"] as? String, line.id)
        XCTAssertEqual(restored.object["at"] as? Int64, line.at)
    }
}
