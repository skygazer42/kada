// Deferred app-target source only; do not attach/build/execute until validation is requested.
import XCTest
@testable import Kada

final class NativeTemplateAppearanceContractTests:XCTestCase{
    func testOriginalBytesRequireTheCurrentDocumentGrant(){
        let png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7T0AAAAASUVORK5CYII="
        let avatar:[String:Any]=["mime":"image/png","data":png,"crop":"circle"]
        let metadata:[String:Any]=["key":"researcher","name":"Researcher","appearance":["color":"blue","hasAvatar":true,"crop":"circle"]]
        let document:[String:Any]=["package":["agents":[["key":"researcher","appearance":["color":"blue","avatar":avatar]]]]]
        var template:[String:Any]=["canRequestInstall":false,"agents":[metadata],"document":document]
        let hidden=NativeTemplateAppearanceData.look(template:template,kind:"agents",key:"researcher")
        XCTAssertNil(hidden?.avatar);XCTAssertEqual(hidden?.avatarState,"头像未共享");XCTAssertEqual(hidden?.color,"blue")
        template["canRequestInstall"]=true;XCTAssertNotNil(NativeTemplateAppearanceData.look(template:template,kind:"agents",key:"researcher")?.avatar)
        XCTAssertNil(NativeTemplateAppearanceData.avatarBytes(["mime":"image/png","data":"PHN2Zy8+","crop":"circle"]))
        XCTAssertNil(NativeTemplateAppearanceData.avatarBytes(["mime":"image/png","data":String(repeating:"a",count:87385),"crop":"circle"]))
        XCTAssertNil(NativeTemplateAppearanceData.look(template:template,kind:"agents",key:"different-key"))
    }
}
