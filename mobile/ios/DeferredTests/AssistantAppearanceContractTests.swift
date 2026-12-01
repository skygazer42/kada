// Deferred source only; do not build or execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class AssistantAppearanceContractTests:XCTestCase{
    func testOriginalBoundedAvatarAndExplicitClear()throws{
        let bytes=Data([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),avatar=try AssistantAppearance.avatar(bytes:bytes,crop:"rounded")
        XCTAssertEqual(avatar["mime"] as? String,"image/png");XCTAssertEqual(avatar["data"] as? String,bytes.base64EncodedString())
        try AssistantAppearance.validate(["color":"green","avatar":avatar]);try AssistantAppearance.validate(NSNull())
        XCTAssertThrowsError(try AssistantAppearance.validate(["color":"green","avatar":["mime":"image/jpeg","data":bytes.base64EncodedString(),"crop":"rounded"]]))
        XCTAssertThrowsError(try AssistantAppearance.avatar(bytes:Data(repeating:0,count:65537)))
        XCTAssertThrowsError(try AssistantAppearance.avatar(bytes:Data("<svg/>".utf8)))
        XCTAssertThrowsError(try AssistantAppearance.validate(["color":"green","imageURL":"https://image.invalid/avatar.png"]))
    }
}
