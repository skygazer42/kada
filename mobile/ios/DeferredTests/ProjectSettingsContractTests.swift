// Deferred source only; do not build or execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class ProjectSettingsContractTests:XCTestCase{
    func testStrictOriginalScopeAndNoConnectionEnable()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://computer.invalid"]},"origin":"https://computer.invalid","token":"SYNTHETIC_PRIVATE_TOKEN","accountId":"member","deviceId":"phone"}"#.utf8)),project=String(repeating:"a",count:64),pairing=String(repeating:"b",count:64)
        let command=try ProjectSettingsCommand(host:host,pairingId:pairing,projectId:project,kind:"model",requestId:"original",body:["requestId":"original","version":String(repeating:"c",count:64),"model":NSNull()])
        XCTAssertEqual(try command.path(),"/remote/api/settings-projects/"+project+"/model")
        XCTAssertFalse(String(decoding:try JSONEncoder().encode(command),as:UTF8.self).contains(host.token))
        XCTAssertTrue(command.acceptsReceipt(["projectId":project,"kind":"model","requestId":"original","result":["version":String(repeating:"d",count:64),"recorded":true]]))
        XCTAssertThrowsError(try ProjectSettingsCommand(host:host,pairingId:pairing,projectId:project,kind:"mcp-tools",requestId:"bad",body:["requestId":"bad","version":String(repeating:"c",count:64),"tools":[],"enabled":true]))
    }
}
