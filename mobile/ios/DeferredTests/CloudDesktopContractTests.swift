// Deferred source only; do not build or execute until the user requests validation.
import Foundation
import XCTest
import KadaKit

final class CloudDesktopContractTests:XCTestCase{
    func testFrozenViewerAndSameOriginTicket()throws{
        let host=try JSONDecoder().decode(PortalHost.self,from:Data(#"{"computer":{"id":"AAAAAAAAAAAAAAAAAAAAAA","name":"Synthetic","signKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","boxKey":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","urls":["https://original.invalid"]},"origin":"https://original.invalid","token":"SYNTHETIC_PRIVATE_TOKEN","accountId":"member","deviceId":"phone"}"#.utf8)),scope=String(repeating:"a",count:64),pairing=String(repeating:"b",count:64)
        let command=try CloudDesktopCommand(host:host,pairingId:pairing,scopeId:scope,kind:"open",requestId:"original-view",body:["requestId":"original-view","machineId":"bx_23456789","revision":3])
        XCTAssertEqual(try command.path(),"/remote/api/cloud-desktops/"+scope+"/viewers")
        XCTAssertFalse(String(decoding:try JSONEncoder().encode(command),as:UTF8.self).contains(host.token))
        XCTAssertThrowsError(try CloudDesktopCommand.viewer(host:host,value:"https://another.invalid/remote/cloud-desktop/viewer#"+String(repeating:"c",count:43)))
        XCTAssertThrowsError(try CloudDesktopCommand.viewer(host:host,value:"https://original.invalid/remote/cloud-desktop/viewer?token=forbidden#"+String(repeating:"c",count:43)))
        XCTAssertEqual(try CloudDesktopCommand.viewer(host:host,value:"https://original.invalid/remote/cloud-desktop/viewer#"+String(repeating:"c",count:43)).host,"original.invalid")
    }
}
